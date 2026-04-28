"""T-46 — Dump current DB state for the demo sprint into cached_responses/.

Run once after the pipeline has produced themes/features/PRD/tickets for the
demo sprint+feature. Writes 4 JSON files used by the cache recovery path
(see app.services.demo_cache).

Usage:
    cd backend && python seed/dump_demo_cache.py
"""
from __future__ import annotations

import asyncio
import json
from pathlib import Path

from sqlalchemy import text

from app.database import engine

DEMO_SPRINT_ID = "f153de31-167b-496c-bb15-3742fe1d337b"  # Q2 onboarding
DEMO_FEATURE_ID = "00000000-0000-0000-0000-000000000004"  # Smart Meal Planner

OUT = Path(__file__).parent / "demo_dataset" / "cached_responses"


def _w(name: str, payload):
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / name
    p.write_text(json.dumps(payload, indent=2, default=str))
    print(f"  wrote {p.name}: {len(json.dumps(payload, default=str))} bytes")


async def main():
    print(f"Dumping demo cache (sprint={DEMO_SPRINT_ID}, feature={DEMO_FEATURE_ID})")
    async with engine.connect() as c:
        themes = await c.execute(
            text(
                "SELECT id::text, sprint_id::text, name, description, "
                "ARRAY(SELECT s::text FROM unnest(signal_ids) s) AS signal_ids, "
                "frequency, severity_score "
                "FROM themes WHERE sprint_id = :s ORDER BY frequency DESC"
            ),
            {"s": DEMO_SPRINT_ID},
        )
        themes = [dict(r) for r in themes.mappings().all()]

        personas = await c.execute(
            text(
                "SELECT id::text, sprint_id::text, name, goals, frustrations, behaviors "
                "FROM personas WHERE sprint_id = :s"
            ),
            {"s": DEMO_SPRINT_ID},
        )
        personas = [dict(r) for r in personas.mappings().all()]

        features = await c.execute(
            text(
                "SELECT id::text, sprint_id::text, theme_id::text, name, description, "
                "rice_reach, rice_impact, rice_confidence, rice_effort, rice_score, "
                "rice_overrides, okr_alignment, okr_explanation, roadmap_slot, "
                "pipeline_status, moscow "
                "FROM features WHERE sprint_id = :s ORDER BY rice_score DESC"
            ),
            {"s": DEMO_SPRINT_ID},
        )
        features = [dict(r) for r in features.mappings().all()]

        prd = await c.execute(
            text(
                "SELECT id::text, feature_id::text, type, content_md, content_json "
                "FROM artifacts WHERE feature_id = :f AND type = 'prd' "
                "ORDER BY created_at DESC LIMIT 1"
            ),
            {"f": DEMO_FEATURE_ID},
        )
        prd_row = prd.mappings().first()
        prd_dict = dict(prd_row) if prd_row else None

        tickets = await c.execute(
            text(
                "SELECT id::text, feature_id::text, title, description, "
                "acceptance_criteria, size, size_reasoning, "
                "ARRAY(SELECT d::text FROM unnest(dependencies) d) AS dependencies, "
                "risk_flag, sprint_group, order_index "
                "FROM tickets WHERE feature_id = :f "
                "ORDER BY sprint_group, order_index"
            ),
            {"f": DEMO_FEATURE_ID},
        )
        tickets = [dict(r) for r in tickets.mappings().all()]

    _w("synthesis.json", {"themes": themes, "personas": personas})
    _w("features.json", features)
    _w("prd.json", prd_dict or {})
    _w("tickets.json", tickets)
    print(f"Done. themes={len(themes)} personas={len(personas)} "
          f"features={len(features)} prd_chars={len((prd_dict or {}).get('content_md') or '')} "
          f"tickets={len(tickets)}")


if __name__ == "__main__":
    asyncio.run(main())
