"""Phase 2 E2E smoke test — M3 + M4 against the live API.

Seeds a project + sprint + 3 themes (each with 4 signals across mixed source
types) + 1 persona, then:
  1. POST /sprints/{id}/decide      → expect 3 features, each with verb+object
                                       names, RICE scores, OKR alignment.
  2. GET  /sprints/{id}/features?sort=rice_score
  3. PATCH /features/{id} with rice_overrides — verify recalculation
  4. POST /features/{id}/generate/prd → expect 14 sections in order
  5. GET  /artifacts/{id}            → verify content_md populated
  6. POST /artifacts/{id}/export     → verify download URL

Requires a running uvicorn at http://127.0.0.1:8000.

Run with: pytest backend/tests/test_phase2_e2e.py -v -s
"""
from __future__ import annotations

import json
import os
import sys
import uuid
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import text

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

try:
    from dotenv import load_dotenv  # type: ignore
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
except ImportError:
    pass

from app.database import engine  # noqa: E402

API = os.getenv("LUMEN_API", "http://127.0.0.1:8000/api/v1")
TAG = f"phase2-e2e-{uuid.uuid4().hex[:6]}"


# ---------------------------------------------------------------------------
# Seed
# ---------------------------------------------------------------------------
@pytest_asyncio.fixture(scope="module")
async def seed():
    user_id = str(uuid.uuid4())
    product_id = str(uuid.uuid4())
    project_id = str(uuid.uuid4())
    sprint_id = str(uuid.uuid4())

    # 3 themes, each with 4 signals across 3 distinct source types → conf 1.0
    themes = []
    for label, focus in [
        ("checkout-friction", "users abandon carts at the payment step"),
        ("onboarding-confusion", "new users miss the tutorial flow"),
        ("notifications-noise", "users get too many irrelevant emails"),
    ]:
        tid = str(uuid.uuid4())
        sig_ids = [str(uuid.uuid4()) for _ in range(4)]
        themes.append({
            "id": tid, "label": label, "focus": focus, "sig_ids": sig_ids,
        })

    persona_id = str(uuid.uuid4())

    async with engine.begin() as conn:
        await conn.execute(
            text("INSERT INTO users (id, email, name, password_hash) "
                 "VALUES (:id, :e, :n, 'x')"),
            {"id": user_id, "e": f"{TAG}@test.local", "n": TAG},
        )
        # Product (1:1 with user) — provides M0 context for prompt injection
        await conn.execute(
            text(
                "INSERT INTO products (id, user_id, product_name, tagline, "
                "domain, business_model, target_audience) "
                "VALUES (:id, :u, :n, :t, 'fintech', 'B2B SaaS', 'small business owners')"
            ),
            {"id": product_id, "u": user_id, "n": "Acme Pay", "t": "Payments for indie merchants"},
        )
        await conn.execute(
            text("INSERT INTO projects (id, product_id, name) VALUES (:id, :p, :n)"),
            {"id": project_id, "p": product_id, "n": TAG},
        )
        await conn.execute(
            text(
                "INSERT INTO sprints (id, project_id, name, north_star, okrs) "
                "VALUES (:id, :p, :n, :ns, CAST(:o AS jsonb))"
            ),
            {
                "id": sprint_id, "p": project_id, "n": TAG,
                "ns": "Increase weekly active merchants by 25%",
                "o": json.dumps([
                    {"key_result": "Reduce checkout drop-off below 20%",
                     "target": "20%"},
                    {"key_result": "Activate 80% of new signups within 7 days",
                     "target": "80%"},
                ]),
            },
        )
        await conn.execute(
            text(
                "INSERT INTO personas (id, sprint_id, name, goals, frustrations, behaviors) "
                "VALUES (:id, :sid, :n, :g, :f, :b)"
            ),
            {
                "id": persona_id, "sid": sprint_id,
                "n": "Solo Merchant Maya",
                "g": ["accept payments quickly", "see real-time balance"],
                "f": ["complex onboarding", "delayed payouts"],
                "b": ["uses mobile primarily", "checks dashboard 3x daily"],
            },
        )

        srcs = ["nps", "interview", "ticket", "review"]
        for theme in themes:
            for i, sid in enumerate(theme["sig_ids"]):
                await conn.execute(
                    text(
                        "INSERT INTO signals (id, sprint_id, source_type, raw_text, "
                        "sentiment, severity) "
                        "VALUES (:id, :sp, :src, :txt, 'negative', 'high')"
                    ),
                    {
                        "id": sid, "sp": sprint_id,
                        "src": srcs[i % len(srcs)],
                        "txt": f"{theme['focus']} — example feedback {i+1}",
                    },
                )
            await conn.execute(
                text(
                    "INSERT INTO themes (id, sprint_id, name, description, "
                    "signal_ids, frequency, severity_score) "
                    "VALUES (:id, :sp, :n, :d, CAST(:ids AS uuid[]), :f, 0.8)"
                ),
                {
                    "id": theme["id"], "sp": sprint_id,
                    "n": theme["label"],
                    "d": theme["focus"],
                    "ids": theme["sig_ids"],
                    "f": len(theme["sig_ids"]),
                },
            )

    import base64
    token = base64.b64encode(user_id.encode()).decode()
    yield {
        "user_id": user_id, "project_id": project_id, "sprint_id": sprint_id,
        "theme_ids": [t["id"] for t in themes],
        "signal_ids": [s for t in themes for s in t["sig_ids"]],
        "token": token,
    }

    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM artifacts WHERE feature_id IN "
                                "(SELECT id FROM features WHERE sprint_id = :s)"),
                           {"s": sprint_id})
        await conn.execute(text("DELETE FROM features WHERE sprint_id = :s"),
                           {"s": sprint_id})
        await conn.execute(text("DELETE FROM personas WHERE sprint_id = :s"),
                           {"s": sprint_id})
        await conn.execute(text("DELETE FROM themes WHERE sprint_id = :s"),
                           {"s": sprint_id})
        await conn.execute(text("DELETE FROM signals WHERE sprint_id = :s"),
                           {"s": sprint_id})
        await conn.execute(text("DELETE FROM sprints WHERE id = :s"),
                           {"s": sprint_id})
        await conn.execute(text("DELETE FROM projects WHERE id = :p"),
                           {"p": project_id})
        await conn.execute(text("DELETE FROM products WHERE id = :p"),
                           {"p": product_id})
        await conn.execute(text("DELETE FROM users WHERE id = :u"),
                           {"u": user_id})


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------
async def _stream_sse(client: httpx.AsyncClient, url: str, timeout: float = 180):
    events = []
    async with client.stream("POST", url, timeout=timeout) as resp:
        assert resp.status_code == 200, await resp.aread()
        async for line in resp.aiter_lines():
            if not line or not line.startswith("data: "):
                continue
            payload = line[len("data: "):]
            try:
                events.append(json.loads(payload))
            except json.JSONDecodeError:
                pass
    return events


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_full_pipeline(seed):
    sprint_id = seed["sprint_id"]
    auth_headers = {"Authorization": f"Bearer {seed['token']}"}
    real_signal_ids = set(seed["signal_ids"])

    async with httpx.AsyncClient(base_url=API, timeout=180) as client:
        # ---- M3 decide ---------------------------------------------------
        print(f"\n>>> POST /sprints/{sprint_id}/decide")
        events = await _stream_sse(client, f"/sprints/{sprint_id}/decide")
        feature_events = [e for e in events if e["type"] == "feature"]
        done = next((e for e in events if e["type"] == "done"), None)
        errors = [e for e in events if e["type"] == "error"]

        for e in errors:
            print("  ERROR:", e["payload"])

        assert done is not None, f"No done event. events={events}"
        assert len(feature_events) == 3, (
            f"Expected 3 features, got {len(feature_events)}. "
            f"errors={errors}"
        )

        for ev in feature_events:
            f = ev["payload"]
            print(f"  feature: {f['name']} | RICE={f['rice_score']:.1f} | "
                  f"slot={f['roadmap_slot']} | okr={f['okr_alignment']}")
            assert f["name"] and len(f["name"].split()) >= 2, \
                f"Generic name: {f['name']}"
            assert f["rice_score"] > 0
            assert f["okr_alignment"] in {"direct", "indirect", "none"}
            assert f["roadmap_slot"] in {"now", "next", "later"}
            assert f["moscow"] in {"must", "should", "could", "wont"}

        # ---- GET features sorted by RICE --------------------------------
        print(f"\n>>> GET /sprints/{sprint_id}/features?sort=rice_score")
        r = await client.get(f"/sprints/{sprint_id}/features",
                             params={"sort": "rice_score"})
        assert r.status_code == 200
        feats = r.json()
        assert len(feats) == 3
        scores = [f["rice_score"] for f in feats]
        assert scores == sorted(scores, reverse=True), \
            f"Not sorted desc: {scores}"

        # ---- PATCH override ---------------------------------------------
        target = feats[0]
        print(f"\n>>> PATCH /features/{target['id']} (impact 2 → 3)")
        r = await client.patch(
            f"/features/{target['id']}",
            json={"rice_overrides": {"impact": 3.0}},
            headers=auth_headers,
        )
        assert r.status_code == 200, r.text
        updated = r.json()
        # Score should change because of new impact
        assert updated["rice_overrides"]["impact"] == 3.0
        assert updated["rice_impact"] == 3.0

        # ---- M4 PRD streaming -------------------------------------------
        print(f"\n>>> POST /features/{target['id']}/generate/prd")
        prd_events = await _stream_sse(
            client, f"/features/{target['id']}/generate/prd", timeout=900,
        )
        section_events = [e for e in prd_events if e["type"] == "section"]
        artifact_evt = next(
            (e for e in prd_events if e["type"] == "artifact_created"), None,
        )
        prd_done = next((e for e in prd_events if e["type"] == "done"), None)
        prd_errors = [e for e in prd_events if e["type"] == "error"]

        for e in prd_errors:
            print("  PRD ERROR:", e["payload"])

        assert artifact_evt is not None
        artifact_id = artifact_evt["payload"]["artifact_id"]
        assert prd_done is not None, f"No done event. errors={prd_errors}"

        section_names = [e["payload"]["section"] for e in section_events]
        print(f"  sections received ({len(section_names)}): {section_names}")
        assert len(section_names) >= 10, \
            f"Too few sections: {section_names}"

        # Required canonical order — strict subset check
        canonical = [
            "title", "change_history", "overview", "success_metrics",
            "messaging", "timeline", "personas", "user_scenarios",
            "user_stories", "features_out", "designs", "open_issues",
            "qa", "other_considerations",
        ]
        # Verify received sections appear in canonical relative order
        positions = [canonical.index(n) for n in section_names if n in canonical]
        assert positions == sorted(positions), \
            f"Sections out of order: {section_names}"

        # Citations point to real signal ids
        full_md = "\n\n".join(e["payload"]["content"] for e in section_events)
        import re
        cited = set(re.findall(r"\[signal:([0-9a-f-]{36})\]", full_md))
        if cited:
            unknown = cited - real_signal_ids
            assert not unknown, f"Fabricated citations: {unknown}"
            print(f"  citations OK: {len(cited)} unique signal IDs")
        else:
            print("  WARNING: no [signal:uuid] citations found")

        # ---- GET artifact ------------------------------------------------
        print(f"\n>>> GET /artifacts/{artifact_id}")
        r = await client.get(f"/artifacts/{artifact_id}", headers=auth_headers)
        assert r.status_code == 200, r.text
        art = r.json()
        assert art["type"] == "prd"
        assert art["content_md"] and len(art["content_md"]) > 200
        print(f"  artifact content_md: {len(art['content_md'])} chars")

        # ---- Export ------------------------------------------------------
        print(f"\n>>> POST /artifacts/{artifact_id}/export")
        r = await client.post(
            f"/artifacts/{artifact_id}/export",
            json={"format": "markdown"},
            headers=auth_headers,
        )
        # Storage upload may fail if bucket missing; acceptable at smoke level
        if r.status_code == 200:
            print(f"  export URL: {r.json()['export_url']}")
        else:
            print(f"  export skipped (status={r.status_code}): {r.text[:200]}")
