"""M3 — RICE scoring engine.

Confidence is derived from source diversity (computed in SQL, not the LLM).
Reach, impact, effort come from theme stats + LLM estimates merged with PM
overrides stored on the feature row.
"""
from __future__ import annotations

import json
from typing import Any

from sqlalchemy import text

from app.database import engine

DEFAULT_WEIGHTS: dict[str, float] = {
    "weight_reach": 1.0,
    "weight_impact": 1.0,
    "weight_confidence": 1.0,
    "weight_effort": 1.0,
}


# ---------------------------------------------------------------------------
# Confidence — source diversity
# ---------------------------------------------------------------------------
async def compute_confidence(theme_id: str) -> float:
    """3+ distinct source_types = 1.0, 2 = 0.8, 1 = 0.5."""
    async with engine.connect() as conn:
        result = await conn.execute(
            text(
                """
                SELECT COUNT(DISTINCT s.source_type)::int AS n
                FROM signals s
                JOIN themes t ON s.id = ANY(t.signal_ids)
                WHERE t.id = :tid
                """
            ),
            {"tid": theme_id},
        )
        n = result.scalar_one_or_none() or 0
    if n >= 3:
        return 1.0
    if n == 2:
        return 0.8
    return 0.5


async def compute_reach(theme_id: str, sprint_id: str) -> tuple[float, int]:
    """reach = (theme.frequency / total_sprint_signals) * 1000"""
    async with engine.connect() as conn:
        freq_row = await conn.execute(
            text("SELECT frequency FROM themes WHERE id = :tid"),
            {"tid": theme_id},
        )
        freq = freq_row.scalar_one_or_none() or 0
        total_row = await conn.execute(
            text("SELECT COUNT(*)::int FROM signals WHERE sprint_id = :sid"),
            {"sid": sprint_id},
        )
        total = total_row.scalar_one_or_none() or 0
    reach = (freq / total) * 1000 if total else 0.0
    return reach, freq


# ---------------------------------------------------------------------------
# RICE math
# ---------------------------------------------------------------------------
def _rice_score(
    reach: float,
    impact: float,
    confidence: float,
    effort: float,
    weights: dict[str, float],
) -> float:
    w = {**DEFAULT_WEIGHTS, **(weights or {})}
    eff = max(effort * w["weight_effort"], 0.01)
    return (
        reach
        * impact
        * confidence
        * w["weight_reach"]
        * w["weight_impact"]
        * w["weight_confidence"]
    ) / eff


async def compute_rice(
    theme_id: str,
    sprint_id: str,
    weights: dict[str, float] | None = None,
    impact: float = 2.0,
    effort: float = 3.0,
) -> dict[str, Any]:
    """Compute full RICE for a theme. impact/effort default to mid values when
    the LLM hasn't supplied them yet — caller passes M3 estimates in."""
    reach, frequency = await compute_reach(theme_id, sprint_id)
    confidence = await compute_confidence(theme_id)
    score = _rice_score(reach, impact, confidence, effort, weights or {})
    return {
        "rice_reach": reach,
        "rice_impact": float(impact),
        "rice_confidence": confidence,
        "rice_effort": float(effort),
        "rice_score": score,
        "frequency": frequency,
    }


async def recalculate_rice(
    feature_id: str,
    overrides: dict[str, float] | None = None,
    weights: dict[str, float] | None = None,
) -> float:
    """Recompute RICE for a feature, merging PM overrides on top of stored
    base values. Returns the new rice_score (and persists it)."""
    async with engine.begin() as conn:
        row = await conn.execute(
            text(
                """
                SELECT rice_reach, rice_impact, rice_confidence, rice_effort,
                       rice_overrides
                FROM features WHERE id = :fid
                """
            ),
            {"fid": feature_id},
        )
        rec = row.mappings().first()
        if not rec:
            raise ValueError(f"Feature {feature_id} not found")

        merged = dict(rec["rice_overrides"] or {})
        if overrides:
            merged.update({k: v for k, v in overrides.items() if v is not None})

        reach = float(merged.get("reach", rec["rice_reach"]))
        impact = float(merged.get("impact", rec["rice_impact"]))
        confidence = float(merged.get("confidence", rec["rice_confidence"]))
        effort = float(merged.get("effort", rec["rice_effort"]))
        score = _rice_score(reach, impact, confidence, effort, weights or {})

        await conn.execute(
            text(
                """
                UPDATE features
                SET rice_reach = :reach,
                    rice_impact = :impact,
                    rice_confidence = :confidence,
                    rice_effort = :effort,
                    rice_overrides = CAST(:overrides AS jsonb),
                    rice_score = :score
                WHERE id = :fid
                """
            ),
            {
                "reach": reach,
                "impact": impact,
                "confidence": confidence,
                "effort": effort,
                "overrides": json.dumps(merged),
                "score": score,
                "fid": feature_id,
            },
        )
    return score


# ---------------------------------------------------------------------------
# Weight loading from settings.rice_config (defaults if user/row missing)
# ---------------------------------------------------------------------------
async def load_weights(user_id: str | None) -> dict[str, float]:
    if not user_id:
        return dict(DEFAULT_WEIGHTS)
    try:
        async with engine.connect() as conn:
            row = await conn.execute(
                text(
                    "SELECT weight_reach, weight_impact, weight_confidence, weight_effort "
                    "FROM rice_config WHERE user_id = :uid"
                ),
                {"uid": user_id},
            )
            rec = row.mappings().first()
    except Exception:
        return dict(DEFAULT_WEIGHTS)
    if not rec:
        return dict(DEFAULT_WEIGHTS)
    return {k: float(v) for k, v in dict(rec).items()}
