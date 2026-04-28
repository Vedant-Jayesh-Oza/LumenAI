"""Phase 2 unit tests — RICE engine.

Seeds throwaway projects/sprints/themes/signals into the real Supabase DB
inside an isolated namespace, runs the RICE math/SQL functions, then deletes
its own rows. No LLM calls.

Run with: pytest backend/tests/test_rice.py -v
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import uuid
from pathlib import Path

import pytest
import pytest_asyncio
from sqlalchemy import text

# Make `app` importable when running from repo root
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

# Load backend/.env so DATABASE_URL etc. are available
try:
    from dotenv import load_dotenv  # type: ignore
    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
except ImportError:
    pass

from app.database import engine  # noqa: E402
from app.services.rice import (  # noqa: E402
    DEFAULT_WEIGHTS,
    _rice_score,
    compute_confidence,
    compute_reach,
    compute_rice,
    load_weights,
    recalculate_rice,
)

TEST_TAG = f"phase2-rice-{uuid.uuid4().hex[:8]}"


@pytest_asyncio.fixture(scope="module")
async def seeded_ids():
    """Insert a fixed dataset and return ids for the tests."""
    project_id = str(uuid.uuid4())
    sprint_id = str(uuid.uuid4())
    user_id = str(uuid.uuid4())
    theme_3src = str(uuid.uuid4())   # 3 distinct source types → conf 1.0
    theme_2src = str(uuid.uuid4())   # 2 distinct source types → conf 0.8
    theme_1src = str(uuid.uuid4())   # 1 source type        → conf 0.5
    theme_empty = str(uuid.uuid4())  # 0 signals             → conf 0.5

    # 6 + 4 + 2 = 12 signals total in the sprint.
    sig = lambda src: (str(uuid.uuid4()), src)
    signals_3src = [sig("nps"), sig("nps"), sig("interview"),
                    sig("interview"), sig("ticket"), sig("ticket")]
    signals_2src = [sig("nps"), sig("nps"), sig("ticket"), sig("ticket")]
    signals_1src = [sig("nps"), sig("nps")]

    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO users (id, email, name, password_hash) "
                "VALUES (:id, :email, :name, :pw)"
            ),
            {"id": user_id, "email": f"{TEST_TAG}@test.local",
             "name": TEST_TAG, "pw": "x"},
        )
        await conn.execute(
            text(
                "INSERT INTO projects (id, user_id, name) "
                "VALUES (:id, :uid, :name)"
            ),
            {"id": project_id, "uid": user_id, "name": TEST_TAG},
        )
        await conn.execute(
            text(
                "INSERT INTO sprints (id, project_id, name) "
                "VALUES (:id, :pid, :name)"
            ),
            {"id": sprint_id, "pid": project_id, "name": TEST_TAG},
        )

        all_signals = signals_3src + signals_2src + signals_1src
        for sid, src in all_signals:
            await conn.execute(
                text(
                    "INSERT INTO signals (id, sprint_id, raw_text, source_type) "
                    "VALUES (:id, :sid, :txt, :src)"
                ),
                {"id": sid, "sid": sprint_id, "txt": f"{TEST_TAG} {src}", "src": src},
            )

        async def _insert_theme(tid: str, sigs: list[tuple[str, str]], freq: int):
            await conn.execute(
                text(
                    "INSERT INTO themes (id, sprint_id, name, signal_ids, "
                    "frequency, severity_score) "
                    "VALUES (:id, :sid, :n, CAST(:ids AS uuid[]), :f, :sev)"
                ),
                {
                    "id": tid,
                    "sid": sprint_id,
                    "n": f"{TEST_TAG}-{tid[:6]}",
                    "ids": [s[0] for s in sigs],
                    "f": freq,
                    "sev": 0.5,
                },
            )

        await _insert_theme(theme_3src, signals_3src, len(signals_3src))
        await _insert_theme(theme_2src, signals_2src, len(signals_2src))
        await _insert_theme(theme_1src, signals_1src, len(signals_1src))
        await _insert_theme(theme_empty, [], 0)

    ids = {
        "user_id": user_id,
        "project_id": project_id,
        "sprint_id": sprint_id,
        "theme_3src": theme_3src,
        "theme_2src": theme_2src,
        "theme_1src": theme_1src,
        "theme_empty": theme_empty,
        "total_signals": len(signals_3src) + len(signals_2src) + len(signals_1src),
    }
    yield ids

    # Teardown — cascade should clean signals/themes via FK, but be explicit.
    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM features WHERE sprint_id = :sid"),
                           {"sid": sprint_id})
        await conn.execute(text("DELETE FROM themes WHERE sprint_id = :sid"),
                           {"sid": sprint_id})
        await conn.execute(text("DELETE FROM signals WHERE sprint_id = :sid"),
                           {"sid": sprint_id})
        await conn.execute(text("DELETE FROM sprints WHERE id = :sid"),
                           {"sid": sprint_id})
        await conn.execute(text("DELETE FROM projects WHERE id = :pid"),
                           {"pid": project_id})
        await conn.execute(text("DELETE FROM users WHERE id = :uid"),
                           {"uid": user_id})


# ---------------------------------------------------------------------------
# Pure math — no DB
# ---------------------------------------------------------------------------
def test_rice_score_formula_default_weights():
    # reach=100, impact=2, confidence=1, effort=2 → 100*2*1 / 2 = 100
    score = _rice_score(100, 2, 1, 2, DEFAULT_WEIGHTS)
    assert score == pytest.approx(100.0)


def test_rice_score_handles_zero_effort():
    # eff=0 should clamp, not divide by zero
    score = _rice_score(100, 2, 1, 0, DEFAULT_WEIGHTS)
    assert score > 0


def test_rice_score_weight_overrides():
    base = _rice_score(100, 2, 1, 2, DEFAULT_WEIGHTS)
    boosted = _rice_score(100, 2, 1, 2, {**DEFAULT_WEIGHTS, "weight_impact": 2.0})
    assert boosted == pytest.approx(base * 2)


# ---------------------------------------------------------------------------
# Confidence — source diversity
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_confidence_three_sources(seeded_ids):
    assert await compute_confidence(seeded_ids["theme_3src"]) == 1.0


@pytest.mark.asyncio
async def test_confidence_two_sources(seeded_ids):
    assert await compute_confidence(seeded_ids["theme_2src"]) == 0.8


@pytest.mark.asyncio
async def test_confidence_one_source(seeded_ids):
    assert await compute_confidence(seeded_ids["theme_1src"]) == 0.5


@pytest.mark.asyncio
async def test_confidence_empty_theme(seeded_ids):
    assert await compute_confidence(seeded_ids["theme_empty"]) == 0.5


# ---------------------------------------------------------------------------
# Reach
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_reach_proportional_to_frequency(seeded_ids):
    reach, freq = await compute_reach(
        seeded_ids["theme_3src"], seeded_ids["sprint_id"]
    )
    expected = (6 / seeded_ids["total_signals"]) * 1000
    assert freq == 6
    assert reach == pytest.approx(expected)


# ---------------------------------------------------------------------------
# compute_rice + recalculate_rice
# ---------------------------------------------------------------------------
@pytest.mark.asyncio
async def test_compute_rice_returns_positive(seeded_ids):
    out = await compute_rice(
        theme_id=seeded_ids["theme_3src"],
        sprint_id=seeded_ids["sprint_id"],
        impact=2.0,
        effort=3.0,
    )
    assert out["rice_score"] > 0
    assert out["rice_confidence"] == 1.0
    assert out["frequency"] == 6


@pytest.mark.asyncio
async def test_recalculate_rice_with_overrides(seeded_ids):
    """Insert a feature, then override impact 2→3 and verify score grows by ~1.5x."""
    fid = str(uuid.uuid4())
    base_rice = await compute_rice(
        theme_id=seeded_ids["theme_2src"],
        sprint_id=seeded_ids["sprint_id"],
        impact=2.0,
        effort=3.0,
    )
    async with engine.begin() as conn:
        await conn.execute(
            text(
                """
                INSERT INTO features (
                    id, sprint_id, theme_id, name,
                    rice_reach, rice_impact, rice_confidence, rice_effort, rice_score,
                    rice_overrides
                ) VALUES (
                    :id, :sid, :tid, :n,
                    :r, :i, :c, :e, :s, CAST(:o AS jsonb)
                )
                """
            ),
            {
                "id": fid,
                "sid": seeded_ids["sprint_id"],
                "tid": seeded_ids["theme_2src"],
                "n": f"{TEST_TAG}-recalc",
                "r": base_rice["rice_reach"],
                "i": base_rice["rice_impact"],
                "c": base_rice["rice_confidence"],
                "e": base_rice["rice_effort"],
                "s": base_rice["rice_score"],
                "o": json.dumps({}),
            },
        )

    new_score = await recalculate_rice(fid, overrides={"impact": 3.0})
    assert new_score == pytest.approx(base_rice["rice_score"] * 1.5, rel=1e-3)

    # Verify it persisted
    async with engine.connect() as conn:
        row = await conn.execute(
            text("SELECT rice_impact, rice_score, rice_overrides FROM features WHERE id = :id"),
            {"id": fid},
        )
        rec = row.mappings().first()
    assert rec is not None
    assert float(rec["rice_impact"]) == pytest.approx(3.0)
    assert rec["rice_overrides"]["impact"] == 3.0


@pytest.mark.asyncio
async def test_load_weights_defaults_when_missing(seeded_ids):
    weights = await load_weights(seeded_ids["user_id"])
    assert weights["weight_reach"] == 1.0
    assert weights["weight_impact"] == 1.0
    assert weights["weight_confidence"] == 1.0
    assert weights["weight_effort"] == 1.0
