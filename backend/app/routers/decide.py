"""M3 — Decision engine: feature proposals + roadmap + RICE updates."""
from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Any, AsyncGenerator

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import engine, get_session
from app.models.feature import FeatureUpdate
from app.routers.auth import get_current_user
from app.routers.product import auto_append_feature_to_project
from app.services import demo_cache, job_tracker
from app.services import llm as llm_service
from app.services.parallel import stream_as_completed
from app.services.rice import compute_rice, load_weights, recalculate_rice

router = APIRouter(tags=["decide"])

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "m3_rice.txt"

FEATURE_TOOL = {
    "name": "propose_feature",
    "description": "Propose exactly ONE feature for the supplied theme.",
    "input_schema": {
        "type": "object",
        "properties": {
            "name": {"type": "string"},
            "description": {"type": "string"},
            "rice_impact": {"type": "number", "minimum": 1, "maximum": 3},
            "rice_effort": {"type": "number", "minimum": 1, "maximum": 5},
            "okr_alignment": {
                "type": "string",
                "enum": ["direct", "indirect", "none"],
            },
            "okr_target_index": {
                "type": ["integer", "null"],
                "description": (
                    "0-based index of the specific OKR this feature moves. "
                    "Null when okr_alignment == 'none'."
                ),
            },
            "okr_explanation": {"type": "string"},
            "moscow": {
                "type": "string",
                "enum": ["must", "should", "could", "wont"],
            },
            "roadmap_slot": {"type": "string", "enum": ["now", "next", "later"]},
        },
        "required": [
            "name", "description", "rice_impact", "rice_effort",
            "okr_alignment", "okr_target_index", "okr_explanation",
            "moscow", "roadmap_slot",
        ],
    },
}

# Words too generic to count as an OKR-language match. If the model only
# echoes these we treat the "direct" claim as unsubstantiated.
_OKR_STOPWORDS = {
    "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with",
    "by", "at", "from", "as", "is", "are", "be", "user", "users", "product",
    "feature", "features", "improve", "improvement", "increase", "decrease",
    "reduce", "boost", "drive", "support", "help", "ensure", "better",
    "more", "less", "engagement", "experience", "metric", "metrics", "okr",
    "north", "star",
}

_TOKEN_RE = re.compile(r"[a-z0-9][a-z0-9\-]+")


def _tokens(text_in: str | None) -> set[str]:
    if not text_in:
        return set()
    toks = {t for t in _TOKEN_RE.findall(text_in.lower()) if len(t) >= 4}
    return toks - _OKR_STOPWORDS


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str)}\n\n"


def _load_prompt() -> str:
    return PROMPT_PATH.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# OKR helpers — relevance scoring + post-hoc validation
# ---------------------------------------------------------------------------
def _okr_text(okr: Any) -> str:
    """Flatten an OKR (dict or string) to a single text blob for matching."""
    if isinstance(okr, str):
        return okr
    if not isinstance(okr, dict):
        return str(okr)
    parts = [str(okr.get("objective") or "")]
    krs = okr.get("key_results") or okr.get("keyResults") or []
    if isinstance(krs, list):
        for kr in krs:
            if isinstance(kr, str):
                parts.append(kr)
            elif isinstance(kr, dict):
                parts.append(str(kr.get("text") or kr.get("metric") or ""))
    return " ".join(p for p in parts if p)


def _build_focus_terms(north_star: str, okrs: list[Any]) -> set[str]:
    """Token bag for the sprint focus area."""
    terms = _tokens(north_star)
    for o in okrs:
        terms |= _tokens(_okr_text(o))
    return terms


def _theme_text(theme: dict, signal_texts: list[str]) -> str:
    return " ".join(
        [
            theme.get("name") or "",
            theme.get("description") or "",
            *signal_texts,
        ]
    )


def _okr_relevance(theme: dict, signal_texts: list[str], focus_terms: set[str]) -> float:
    """Jaccard-ish overlap between theme tokens and OKR/north-star tokens."""
    if not focus_terms:
        return 0.0
    theme_terms = _tokens(_theme_text(theme, signal_texts))
    if not theme_terms:
        return 0.0
    overlap = theme_terms & focus_terms
    return round(len(overlap) / max(len(focus_terms), 1), 3)


def _validate_okr_claim(
    proposal: dict[str, Any],
    okrs: list[Any],
) -> dict[str, Any]:
    """Verify the LLM's `direct`/`indirect` claim is grounded in a real OKR.

    Downgrades unsubstantiated `direct` claims to `indirect`, and
    unsubstantiated `indirect` claims to `none`. Mutates a copy of the
    proposal — caller swaps it in.
    """
    out = dict(proposal)
    alignment = (out.get("okr_alignment") or "none").lower()
    target_idx = out.get("okr_target_index")
    explanation = out.get("okr_explanation") or ""

    # `none` always validates — just normalise.
    if alignment == "none":
        out["okr_alignment"] = "none"
        out["okr_target_index"] = None
        return out

    # Index must point to a real OKR.
    valid_index = (
        isinstance(target_idx, int) and 0 <= target_idx < len(okrs)
    )
    if not valid_index:
        out["okr_alignment"] = "none"
        out["okr_target_index"] = None
        out["okr_explanation"] = (
            "[auto-downgraded: no valid OKR index supplied] " + explanation
        ).strip()
        return out

    # Explanation must share non-trivial language with the claimed OKR.
    okr_terms = _tokens(_okr_text(okrs[target_idx]))
    expl_terms = _tokens(explanation)
    shared = okr_terms & expl_terms
    if alignment == "direct" and len(shared) < 2:
        out["okr_alignment"] = "indirect"
        out["okr_explanation"] = (
            f"[auto-downgraded from direct: explanation did not cite OKR #{target_idx} "
            f"language] " + explanation
        ).strip()
    return out


def _stub_proposal(theme: dict) -> dict[str, Any]:
    """Last-resort placeholder so every theme yields one feature card."""
    name = (theme.get("name") or "Untitled theme").strip()
    return {
        "name": f"[Needs review] {name}",
        "description": (
            "Automatic placeholder — the model failed to return a proposal "
            "for this theme. Review the theme signals and write a feature "
            "by hand, or re-run decide."
        ),
        "rice_impact": 2,
        "rice_effort": 3,
        "okr_alignment": "none",
        "okr_target_index": None,
        "okr_explanation": "Stub placeholder; no OKR mapping attempted.",
        "moscow": "could",
        "roadmap_slot": "later",
    }


# ---------------------------------------------------------------------------
# DB helpers
# ---------------------------------------------------------------------------
async def _fetch_sprint_context(sprint_id: str) -> dict:
    async with engine.connect() as conn:
        sprint_row = await conn.execute(
            text(
                "SELECT s.id::text AS sid, s.project_id::text AS pid, "
                "s.north_star, s.okrs, pr.user_id::text AS uid "
                "FROM sprints s "
                "JOIN projects p ON p.id = s.project_id "
                "JOIN products pr ON pr.id = p.product_id "
                "WHERE s.id = :sid"
            ),
            {"sid": sprint_id},
        )
        s = sprint_row.mappings().first()
        if not s:
            raise HTTPException(status_code=404, detail="Sprint not found")

        theme_rows = await conn.execute(
            text(
                "SELECT id::text AS id, name, description, signal_ids, "
                "frequency, severity_score "
                "FROM themes WHERE sprint_id = :sid "
                "ORDER BY (COALESCE(severity_score,0) * frequency) DESC"
            ),
            {"sid": sprint_id},
        )
        themes = [dict(r) for r in theme_rows.mappings().all()]
    return {"sprint": dict(s), "themes": themes}


async def _fetch_top_signals(signal_ids: list[Any], limit: int = 8) -> list[dict]:
    if not signal_ids:
        return []
    sids = [str(s) for s in signal_ids][:limit]
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT id::text AS id, raw_text, source_type, severity, sentiment "
                "FROM signals WHERE id = ANY(CAST(:ids AS uuid[]))"
            ),
            {"ids": sids},
        )
        return [dict(r) for r in rows.mappings().all()]


async def _persist_feature(
    sprint_id: str,
    theme_id: str | None,
    proposal: dict,
    rice: dict,
) -> dict:
    fid = str(uuid.uuid4())
    payload = {
        "id": fid,
        "sprint_id": sprint_id,
        "theme_id": theme_id,
        "name": proposal.get("name", ""),
        "description": proposal.get("description"),
        "rice_reach": rice["rice_reach"],
        "rice_impact": rice["rice_impact"],
        "rice_confidence": rice["rice_confidence"],
        "rice_effort": rice["rice_effort"],
        "rice_score": rice["rice_score"],
        "okr_alignment": proposal.get("okr_alignment"),
        "okr_explanation": proposal.get("okr_explanation"),
        "roadmap_slot": proposal.get("roadmap_slot") or "next",
        "pipeline_status": "prioritized",
        "moscow": proposal.get("moscow"),
    }
    async with engine.begin() as conn:
        await conn.execute(
            text(
                """
                INSERT INTO features (
                    id, sprint_id, theme_id, name, description,
                    rice_reach, rice_impact, rice_confidence, rice_effort, rice_score,
                    okr_alignment, okr_explanation, roadmap_slot, pipeline_status, moscow
                ) VALUES (
                    :id, :sprint_id, :theme_id, :name, :description,
                    :rice_reach, :rice_impact, :rice_confidence, :rice_effort, :rice_score,
                    :okr_alignment, :okr_explanation, :roadmap_slot, :pipeline_status, :moscow
                )
                """
            ),
            payload,
        )
    return payload


# ---------------------------------------------------------------------------
# SSE pipeline
# ---------------------------------------------------------------------------
async def _decide_stream(sprint_id: str, job_id: str) -> AsyncGenerator[str, None]:
    events_emitted = 0
    await job_tracker.track_job(job_id, "running")
    try:
        # T-46: demo cache recovery path
        if demo_cache.is_demo_sprint(sprint_id):
            cached = demo_cache.load_features()
            if cached:
                import asyncio as _aio
                yield _sse({"type": "job_id", "payload": {"job_id": job_id}})
                yield _sse({"type": "progress",
                            "payload": {"step": "cache", "total": len(cached)}})
                for feat in cached:
                    events_emitted += 1
                    yield _sse({"type": "feature", "payload": feat})
                    await _aio.sleep(0.05)
                events_emitted += 1
                yield _sse({"type": "done",
                            "payload": {"feature_count": len(cached),
                                        "from_cache": True}})
                await job_tracker.track_job(job_id, "done", events=events_emitted)
                return

        ctx = await _fetch_sprint_context(sprint_id)
        sprint = ctx["sprint"]
        themes = ctx["themes"]
        project_id = sprint.get("pid")
        weights = await load_weights(sprint.get("uid"))

        if not themes:
            yield _sse({"type": "done",
                        "payload": {"feature_count": 0,
                                    "note": "No themes — run synthesize first."}})
            await job_tracker.track_job(job_id, "done", events=1)
            return

        yield _sse({"type": "job_id", "payload": {"job_id": job_id}})
        yield _sse({"type": "progress",
                    "payload": {"step": "proposing", "total": len(themes)}})

        # Regenerating features replaces the existing set for this sprint —
        # otherwise repeated clicks pile duplicates into the table and the
        # UI ends up showing two of every proposal. Done in a single
        # transaction so a partial regen can't leave the table empty.
        async with engine.begin() as conn:
            await conn.execute(
                text("DELETE FROM features WHERE sprint_id = :sid"),
                {"sid": sprint_id},
            )

        prompt = _load_prompt()
        feature_count = 0

        okrs = sprint.get("okrs") or []
        if isinstance(okrs, str):
            try:
                okrs = json.loads(okrs)
            except json.JSONDecodeError:
                okrs = []
        if not isinstance(okrs, list):
            okrs = []
        north_star = sprint.get("north_star") or "(not set)"
        focus_terms = _build_focus_terms(north_star, okrs)

        # Indexed OKR payload the model can reference by integer index.
        indexed_okrs = [
            {"index": i, **(o if isinstance(o, dict) else {"objective": str(o)})}
            for i, o in enumerate(okrs)
        ]

        # Pre-fetch top signals once per theme so we can both score relevance
        # and feed them into the prompt without a second DB hit.
        theme_signals: dict[str, list[dict]] = {}
        for t in themes:
            theme_signals[t["id"]] = await _fetch_top_signals(
                t.get("signal_ids") or []
            )

        # Rank themes by OKR relevance first, severity*frequency second.
        # The most sprint-aligned theme generates first so the user sees
        # OKR-anchored proposals at the top of the stream.
        def _rank_key(t: dict) -> tuple[float, float]:
            sigs = [s["raw_text"] for s in theme_signals.get(t["id"], [])]
            rel = _okr_relevance(t, sigs, focus_terms)
            sev_freq = float(t.get("severity_score") or 0) * float(
                t.get("frequency") or 0
            )
            return (-rel, -sev_freq)

        ranked_themes = sorted(themes, key=_rank_key)

        async def _process_theme(theme: dict) -> list[dict]:
            """Generate one feature proposal per theme. Designed to run
            concurrently behind a Semaphore — every branch opens its own
            DB connection inside `_persist_feature` / `compute_rice`."""
            tid = theme["id"]
            top_signals = theme_signals.get(tid, [])
            signal_texts = [s["raw_text"] for s in top_signals]
            relevance = _okr_relevance(theme, signal_texts, focus_terms)
            user_msg = json.dumps(
                {
                    "theme": {
                        "name": theme.get("name"),
                        "description": theme.get("description"),
                        "frequency": theme.get("frequency"),
                        "severity_score": theme.get("severity_score"),
                    },
                    "north_star": north_star,
                    "okrs": indexed_okrs,
                    "okr_relevance_score": relevance,
                    "rice_weights": weights,
                    "supporting_signals": [
                        {"text": s["raw_text"], "source": s["source_type"],
                         "severity": s.get("severity")}
                        for s in top_signals
                    ],
                },
                default=str,
                indent=2,
            )

            proposal: dict[str, Any] | None = None
            last_error: str | None = None
            events: list[dict] = []
            # Retry once on failure / empty proposal so a transient model
            # blip doesn't drop a theme. Falls through to a stub on the
            # second failure so every theme produces exactly one card.
            for attempt in range(2):
                try:
                    resp = await llm_service.call_llm(
                        system_prompt=prompt,
                        user_message=user_msg,
                        model="smart",
                        tools=[FEATURE_TOOL],
                        use_cache=(attempt == 0),
                        max_tokens=8192,
                        project_id=project_id,
                    )
                except Exception as exc:  # noqa: BLE001
                    last_error = str(exc)
                    continue
                if resp.get("tool_calls"):
                    candidate = resp["tool_calls"][0].get("input")
                    if isinstance(candidate, dict) and candidate.get("name"):
                        proposal = candidate
                        break
                last_error = (
                    f"empty tool_use (stop_reason={resp.get('stop_reason')!r})"
                )

            if not proposal:
                events.append(
                    {
                        "type": "warning",
                        "payload": {
                            "theme_id": tid,
                            "message": (
                                f"Model failed to propose for '{theme.get('name')}' "
                                f"after retry ({last_error}); inserting placeholder."
                            ),
                        },
                    }
                )
                proposal = _stub_proposal(theme)

            # Post-hoc validation of the OKR claim. Prevents bogus
            # "Direct OKR" tags (e.g. an audio bug-fix in a streak sprint).
            proposal = _validate_okr_claim(proposal, okrs)

            # Out-of-scope work always lands in `later` regardless of what
            # the model picked — it should not surface above sprint-aligned
            # features in the roadmap.
            if proposal.get("okr_alignment") == "none":
                proposal["roadmap_slot"] = "later"

            rice = await compute_rice(
                theme_id=tid,
                sprint_id=sprint_id,
                weights=weights,
                impact=float(proposal.get("rice_impact", 2)),
                effort=float(proposal.get("rice_effort", 3)),
            )
            feature = await _persist_feature(sprint_id, tid, proposal, rice)
            events.append({"type": "feature", "payload": feature})
            return events

        # Fan out across themes with bounded concurrency. Themes still get
        # picked up in ranked order, but slow LLM calls no longer block
        # faster ones — events stream as each worker finishes.
        async for ev in stream_as_completed(ranked_themes, _process_theme, limit=3):
            if ev.get("type") == "feature":
                feature_count += 1
            events_emitted += 1
            yield _sse(ev)

        events_emitted += 1
        yield _sse({"type": "done", "payload": {"feature_count": feature_count}})
        await job_tracker.track_job(job_id, "done", events=events_emitted)
    except HTTPException as exc:
        await job_tracker.track_job(job_id, "error", error=exc.detail)
        yield _sse({"type": "error", "payload": {"message": exc.detail}})
    except Exception as exc:  # noqa: BLE001
        await job_tracker.track_job(job_id, "error", error=str(exc))
        yield _sse({"type": "error", "payload": {"message": str(exc)}})


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@router.post("/sprints/{sprint_id}/decide")
async def decide(sprint_id: str):
    job_id = str(uuid.uuid4())
    return StreamingResponse(_decide_stream(sprint_id, job_id), media_type="text/event-stream")


@router.get("/sprints/{sprint_id}/features")
async def list_features(
    sprint_id: str,
    sort: str | None = None,
    roadmap_slot: str | None = None,
):
    # Default sort surfaces sprint-aligned work first: direct OKR > indirect
    # > none, then by RICE within each band. Out-of-scope ("none") features
    # remain visible but never bubble above an OKR-aligned proposal.
    sort_clause = (
        "CASE okr_alignment "
        "WHEN 'direct' THEN 0 "
        "WHEN 'indirect' THEN 1 "
        "ELSE 2 END, rice_score DESC"
    )
    if sort == "created_at":
        sort_clause = "created_at DESC"
    elif sort == "name":
        sort_clause = "name ASC"
    elif sort == "rice_score":
        sort_clause = "rice_score DESC"

    where = ["sprint_id = :sid"]
    params: dict[str, Any] = {"sid": sprint_id}
    if roadmap_slot:
        where.append("roadmap_slot = :slot")
        params["slot"] = roadmap_slot

    query = (
        "SELECT id::text AS id, sprint_id::text AS sprint_id, "
        "theme_id::text AS theme_id, name, description, "
        "rice_reach, rice_impact, rice_confidence, rice_effort, rice_score, "
        "rice_overrides, okr_alignment, okr_explanation, roadmap_slot, "
        "pipeline_status, moscow, created_at "
        "FROM features WHERE " + " AND ".join(where) +
        f" ORDER BY {sort_clause}"
    )
    async with engine.connect() as conn:
        rows = await conn.execute(text(query), params)
        return [dict(r) for r in rows.mappings().all()]


@router.patch("/features/{feature_id}")
async def update_feature(
    feature_id: str,
    body: FeatureUpdate,
    session: AsyncSession = Depends(get_session),
    _user: dict = Depends(get_current_user),
):
    result = await session.execute(
        text(
            "SELECT f.sprint_id::text AS sprint_id, f.name, f.description, "
            "p.id::text AS project_id, pr.user_id::text AS user_id "
            "FROM features f "
            "JOIN sprints s ON s.id = f.sprint_id "
            "JOIN projects p ON p.id = s.project_id "
            "JOIN products pr ON pr.id = p.product_id "
            "WHERE f.id = :fid"
        ),
        {"fid": feature_id},
    )
    row = result.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Feature not found")

    updates = body.model_dump(exclude_none=True)

    simple_fields = {k: v for k, v in updates.items()
                     if k in {"roadmap_slot", "pipeline_status", "moscow"}}
    if simple_fields:
        set_clause = ", ".join(f"{k} = :{k}" for k in simple_fields)
        params = dict(simple_fields)
        params["fid"] = feature_id
        await session.execute(
            text(f"UPDATE features SET {set_clause} WHERE id = :fid"),
            params,
        )
        await session.commit()

    if "rice_overrides" in updates and updates["rice_overrides"]:
        weights = await load_weights(row.user_id)
        overrides_dict = updates["rice_overrides"]
        if hasattr(overrides_dict, "model_dump"):
            overrides_dict = overrides_dict.model_dump(exclude_none=True)
        await recalculate_rice(feature_id, overrides=overrides_dict, weights=weights)

    if updates.get("pipeline_status") == "done":
        await auto_append_feature_to_project(
            project_id=row.project_id,
            feature_name=row.name,
            feature_description=row.description or "",
            session=session,
        )

    refreshed = await session.execute(
        text(
            "SELECT id::text AS id, sprint_id::text AS sprint_id, "
            "theme_id::text AS theme_id, name, description, "
            "rice_reach, rice_impact, rice_confidence, rice_effort, rice_score, "
            "rice_overrides, okr_alignment, okr_explanation, roadmap_slot, "
            "pipeline_status, moscow, created_at "
            "FROM features WHERE id = :fid"
        ),
        {"fid": feature_id},
    )
    return dict(refreshed.mappings().first())
