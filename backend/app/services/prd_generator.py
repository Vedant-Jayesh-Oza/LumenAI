"""M4 — PRD generator.

Streams a 14-section PRD as the LLM emits each section via tool_use. We
collect each section, persist the running markdown to the artifact row, and
yield SSE events so the editor can render incrementally.
"""
from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any, AsyncGenerator

from sqlalchemy import text

from app.database import engine
from app.services import llm as llm_service
from app.services.parallel import stream_in_order

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "m4_prd.txt"

# Order matters — we render sections in this sequence regardless of LLM order.
PRD_SECTIONS: tuple[str, ...] = (
    "title",
    "change_history",
    "overview",
    "success_metrics",
    "messaging",
    "timeline",
    "personas",
    "user_scenarios",
    "user_stories",
    "features_out",
    "designs",
    "open_issues",
    "qa",
    "other_considerations",
)

PRD_TOOL = {
    "name": "emit_prd_section",
    "description": (
        "Emit ONE PRD section. Call this tool 14 times in order, once per "
        "section listed in the system prompt."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "section": {"type": "string", "enum": list(PRD_SECTIONS)},
            "content": {
                "type": "string",
                "description": "Markdown body for this section. Use [signal:<uuid>] inline citations.",
            },
        },
        "required": ["section", "content"],
    },
}


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str)}\n\n"


def _load_prompt() -> str:
    return PROMPT_PATH.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# Context fetch
# ---------------------------------------------------------------------------
async def _fetch_feature_context(feature_id: str) -> dict:
    async with engine.connect() as conn:
        feat = await conn.execute(
            text(
                "SELECT f.id::text AS id, f.sprint_id::text AS sprint_id, "
                "f.theme_id::text AS theme_id, f.name, f.description, "
                "f.rice_reach, f.rice_impact, f.rice_confidence, f.rice_effort, "
                "f.rice_score, f.okr_alignment, f.okr_explanation, "
                "f.roadmap_slot, f.moscow, "
                "s.north_star, s.okrs, s.project_id::text AS project_id "
                "FROM features f JOIN sprints s ON s.id = f.sprint_id "
                "WHERE f.id = :fid"
            ),
            {"fid": feature_id},
        )
        feature = feat.mappings().first()
        if not feature:
            raise ValueError(f"Feature {feature_id} not found")
        feature = dict(feature)

        theme = None
        signal_ids: list[str] = []
        if feature.get("theme_id"):
            trow = await conn.execute(
                text(
                    "SELECT id::text AS id, name, description, signal_ids, "
                    "frequency, severity_score "
                    "FROM themes WHERE id = :tid"
                ),
                {"tid": feature["theme_id"]},
            )
            t = trow.mappings().first()
            if t:
                theme = dict(t)
                signal_ids = [str(s) for s in (t["signal_ids"] or [])]

        signals: list[dict] = []
        if signal_ids:
            srows = await conn.execute(
                text(
                    "SELECT id::text AS id, raw_text, source_type, severity, sentiment "
                    "FROM signals WHERE id = ANY(CAST(:ids AS uuid[])) "
                    "ORDER BY CASE severity WHEN 'high' THEN 3 WHEN 'medium' THEN 2 "
                    "WHEN 'low' THEN 1 ELSE 0 END DESC LIMIT 10"
                ),
                {"ids": signal_ids},
            )
            signals = [dict(r) for r in srows.mappings().all()]

        prows = await conn.execute(
            text(
                "SELECT id::text AS id, name, goals, frustrations, behaviors "
                "FROM personas WHERE sprint_id = :sid"
            ),
            {"sid": feature["sprint_id"]},
        )
        personas = [dict(r) for r in prows.mappings().all()]

    okrs = feature.get("okrs") or []
    if isinstance(okrs, str):
        try:
            okrs = json.loads(okrs)
        except json.JSONDecodeError:
            okrs = []
    feature["okrs"] = okrs
    return {"feature": feature, "theme": theme, "signals": signals, "personas": personas}


async def _create_artifact_row(feature_id: str) -> str:
    aid = str(uuid.uuid4())
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO artifacts (id, feature_id, type, content_md, content_json) "
                "VALUES (:id, :fid, 'prd', '', CAST(:json AS jsonb))"
            ),
            {"id": aid, "fid": feature_id, "json": json.dumps({"sections": {}})},
        )
    return aid


async def _persist_section(artifact_id: str, sections: dict[str, str]) -> None:
    ordered_md = "\n\n".join(
        sections[name] for name in PRD_SECTIONS if name in sections
    )
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "UPDATE artifacts SET content_md = :md, "
                "content_json = CAST(:json AS jsonb) WHERE id = :id"
            ),
            {
                "md": ordered_md,
                "json": json.dumps({"sections": sections}),
                "id": artifact_id,
            },
        )


# ---------------------------------------------------------------------------
# Streaming entrypoint
# ---------------------------------------------------------------------------
async def generate_prd(feature_id: str) -> AsyncGenerator[str, None]:
    try:
        ctx = await _fetch_feature_context(feature_id)
    except ValueError as exc:
        yield _sse({"type": "error", "payload": {"message": str(exc)}})
        return
    except Exception as exc:  # noqa: BLE001
        yield _sse({"type": "error", "payload": {"message": str(exc)}})
        return

    feature = ctx["feature"]
    project_id = feature.get("project_id")
    artifact_id = await _create_artifact_row(feature_id)
    yield _sse({"type": "artifact_created", "payload": {"artifact_id": artifact_id}})

    user_msg = json.dumps(
        {
            "feature": {
                "id": feature["id"],
                "name": feature["name"],
                "description": feature["description"],
                "rice_score": feature["rice_score"],
                "okr_alignment": feature["okr_alignment"],
                "okr_explanation": feature["okr_explanation"],
                "roadmap_slot": feature["roadmap_slot"],
                "moscow": feature["moscow"],
            },
            "sprint": {
                "north_star": feature.get("north_star"),
                "okrs": feature.get("okrs"),
            },
            "theme": ctx["theme"],
            "supporting_signals": [
                {"id": s["id"], "text": s["raw_text"], "source": s["source_type"]}
                for s in ctx["signals"]
            ],
            "personas": ctx["personas"],
            "section_order": list(PRD_SECTIONS),
        },
        default=str,
        indent=2,
    )

    try:
        sections: dict[str, str] = {}
        prompt = _load_prompt()
        base_context = json.loads(user_msg)

        async def _process_section(section_name: str) -> list[dict]:
            section_user_msg = json.dumps(
                {
                    "task": (
                        f"Emit ONLY the '{section_name}' section by calling "
                        f"the emit_prd_section tool exactly once with "
                        f"section='{section_name}'."
                    ),
                    # NOTE: under parallel execution every worker sees the
                    # same `completed_sections` snapshot (empty). The prompt
                    # uses this only for soft cross-referencing; sections
                    # remain self-contained.
                    "completed_sections": [],
                    "context": base_context,
                },
                default=str,
            )
            try:
                resp = await llm_service.call_llm(
                    system_prompt=prompt,
                    user_message=section_user_msg,
                    model="smart",
                    tools=[PRD_TOOL],
                    use_cache=True,
                    max_tokens=8192,
                    project_id=project_id,
                )
            except Exception as exc:  # noqa: BLE001
                return [{"type": "error",
                         "payload": {"section": section_name,
                                     "message": str(exc)}}]

            tool_calls = resp.get("tool_calls") or []
            data: dict[str, Any] = (tool_calls[0].get("input") if tool_calls
                                    else {}) or {}
            content = data.get("content", "")
            if not content:
                return [{"type": "error",
                         "payload": {"section": section_name,
                                     "message": "empty section"}}]
            return [{"type": "section",
                     "payload": {"section": section_name,
                                 "content": content}}]

        # Fan out across sections with bounded concurrency, but emit in
        # document order so the editor renders top-to-bottom even though
        # generation runs in parallel.
        async for ev in stream_in_order(PRD_SECTIONS, _process_section, limit=3):
            if ev.get("type") == "section":
                payload = ev["payload"]
                sections[payload["section"]] = payload["content"]
                await _persist_section(artifact_id, sections)
            yield _sse(ev)
    except Exception as exc:  # noqa: BLE001
        yield _sse({"type": "error", "payload": {"message": str(exc)}})
        return

    if not sections:
        yield _sse({"type": "error",
                    "payload": {"message": "LLM returned no PRD sections"}})
        return

    yield _sse({"type": "done",
                "payload": {"artifact_id": artifact_id,
                            "section_count": len(sections)}})
