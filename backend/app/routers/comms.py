"""M6 — Comms generator (handoff doc / one-pager / slack draft, SSE-streamed)."""
from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import AsyncGenerator

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import text

from app.database import engine
from app.services import job_tracker
from app.services import llm as llm_service
from app.services.parallel import stream_as_completed

router = APIRouter(tags=["comms"])

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "m6_comms.txt"

VALID_TYPES = {"handoff_doc", "stakeholder_onepager", "slack_draft"}

DEFAULT_TONE = {
    "style": "professional",
    "engineer_voice": "direct, technical, no fluff",
    "exec_voice": "confident, concise, outcome-focused",
}


class CommsRequest(BaseModel):
    types: list[str]


COMMS_TOOL = {
    "name": "emit_comms",
    "description": (
        "Emit ONE comms document. Call exactly once with the requested type and "
        "the document body in markdown."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "type": {
                "type": "string",
                "enum": ["handoff_doc", "stakeholder_onepager", "slack_draft"],
            },
            "content": {
                "type": "string",
                "description": "Markdown body for this document.",
            },
        },
        "required": ["type", "content"],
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
                "SELECT f.id::text AS id, f.name, f.description, f.rice_score, "
                "f.okr_alignment, f.okr_explanation, f.sprint_id::text AS sprint_id, "
                "s.project_id::text AS project_id, pr.user_id::text AS owner_user_id "
                "FROM features f "
                "JOIN sprints s ON s.id = f.sprint_id "
                "JOIN projects p ON p.id = s.project_id "
                "JOIN products pr ON pr.id = p.product_id "
                "WHERE f.id = :fid"
            ),
            {"fid": feature_id},
        )
        feature = feat.mappings().first()
        if not feature:
            raise HTTPException(status_code=404, detail=f"Feature {feature_id} not found")
        feature = dict(feature)

        prd_row = await conn.execute(
            text(
                "SELECT content_md FROM artifacts "
                "WHERE feature_id = :fid AND type = 'prd' "
                "ORDER BY created_at DESC LIMIT 1"
            ),
            {"fid": feature_id},
        )
        prd = prd_row.mappings().first()
        prd_summary = (dict(prd).get("content_md") if prd else "") or ""

        ticket_count = 0
        try:
            tcount = await conn.execute(
                text("SELECT COUNT(*) AS n FROM tickets WHERE feature_id = :fid"),
                {"fid": feature_id},
            )
            ticket_count = int(tcount.scalar() or 0)
        except Exception:
            ticket_count = 0

        tone = dict(DEFAULT_TONE)
        owner_id = feature.get("owner_user_id")
        if owner_id:
            try:
                trow = await conn.execute(
                    text(
                        "SELECT style, engineer_voice, exec_voice "
                        "FROM tone_config WHERE user_id = :uid"
                    ),
                    {"uid": owner_id},
                )
                row = trow.mappings().first()
                if row:
                    row = dict(row)
                    if row.get("style"):
                        tone["style"] = row["style"]
                    if row.get("engineer_voice"):
                        tone["engineer_voice"] = row["engineer_voice"]
                    if row.get("exec_voice"):
                        tone["exec_voice"] = row["exec_voice"]
            except Exception:
                pass

    return {
        "feature": feature,
        "prd_summary": prd_summary,
        "ticket_count": ticket_count,
        "tone": tone,
    }


async def _store_artifact(feature_id: str, doc_type: str, content: str) -> str:
    aid = str(uuid.uuid4())
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO artifacts (id, feature_id, type, content_md, content_json) "
                "VALUES (:id, :fid, :type, :md, CAST(:json AS jsonb))"
            ),
            {
                "id": aid,
                "fid": feature_id,
                "type": doc_type,
                "md": content,
                "json": json.dumps({"type": doc_type, "content": content}),
            },
        )
    return aid


# ---------------------------------------------------------------------------
# Streaming pipeline
# ---------------------------------------------------------------------------
async def _comms_stream(
    feature_id: str, types: list[str], job_id: str
) -> AsyncGenerator[str, None]:
    events_emitted = 0
    await job_tracker.track_job(job_id, "running")
    try:
        ctx = await _fetch_feature_context(feature_id)
    except HTTPException as exc:
        await job_tracker.track_job(job_id, "error", error=exc.detail)
        yield _sse({"type": "error", "payload": {"message": exc.detail}})
        return
    except Exception as exc:  # noqa: BLE001
        await job_tracker.track_job(job_id, "error", error=str(exc))
        yield _sse({"type": "error", "payload": {"message": str(exc)}})
        return

    yield _sse({"type": "job_id", "payload": {"job_id": job_id}})

    feature = ctx["feature"]
    tone = ctx["tone"]
    project_id = feature.get("project_id")

    # Tone is injected into the system prompt by substituting the {style},
    # {engineer_voice}, {exec_voice} placeholders defined in m6_comms.txt.
    system_prompt = (
        _load_prompt()
        .replace("{style}", tone["style"])
        .replace("{engineer_voice}", tone["engineer_voice"])
        .replace("{exec_voice}", tone["exec_voice"])
    )

    base_context = {
        "feature": {
            "name": feature["name"],
            "description": feature["description"],
            "rice_score": feature.get("rice_score"),
            "okr_alignment": feature.get("okr_alignment"),
            "okr_explanation": feature.get("okr_explanation"),
        },
        "prd_summary": ctx["prd_summary"],
        "ticket_count": ctx["ticket_count"],
        "tone": tone,
    }

    artifact_count = 0

    async def _process_doc_type(doc_type: str) -> list[dict]:
        if doc_type not in VALID_TYPES:
            return [{
                "type": "error",
                "payload": {"message": f"Invalid comms type: {doc_type}"},
            }]

        user_msg = json.dumps(
            {
                **base_context,
                "task": (
                    f"Generate the '{doc_type}' document. Call the emit_comms "
                    f"tool exactly once with type='{doc_type}'."
                ),
            },
            default=str,
        )

        try:
            resp = await llm_service.call_llm(
                system_prompt=system_prompt,
                user_message=user_msg,
                model="smart",
                tools=[COMMS_TOOL],
                use_cache=True,
                max_tokens=4096,
                project_id=project_id,
            )
        except Exception as exc:  # noqa: BLE001
            return [{
                "type": "error",
                "payload": {"type": doc_type, "message": str(exc)},
            }]

        tool_calls = resp.get("tool_calls") or []
        data = (tool_calls[0].get("input") if tool_calls else {}) or {}
        content = data.get("content", "")
        if not content:
            return [{
                "type": "error",
                "payload": {"type": doc_type, "message": "empty content"},
            }]

        artifact_id = await _store_artifact(feature_id, doc_type, content)
        return [{
            "type": "comms",
            "payload": {
                "type": doc_type,
                "content": content,
                "artifact_id": artifact_id,
            },
        }]

    # Fan out across requested doc types with bounded concurrency. Each
    # type is independent — no inter-doc context — so streaming as
    # completed is safe and ~Nx faster.
    async for ev in stream_as_completed(types, _process_doc_type, limit=3):
        if ev.get("type") == "comms":
            artifact_count += 1
        events_emitted += 1
        yield _sse(ev)

    events_emitted += 1
    yield _sse(
        {"type": "done", "payload": {"artifact_count": artifact_count}}
    )
    await job_tracker.track_job(job_id, "done", events=events_emitted)


@router.post("/features/{feature_id}/generate/comms")
async def generate_comms(feature_id: str, request: CommsRequest):
    if not request.types:
        raise HTTPException(status_code=400, detail="`types` cannot be empty")
    job_id = str(uuid.uuid4())
    return StreamingResponse(
        _comms_stream(feature_id, request.types, job_id),
        media_type="text/event-stream",
    )


@router.get("/features/{feature_id}/comms")
async def list_comms(feature_id: str) -> dict:
    """Return the most-recent saved comms artifacts for this feature, one per type."""
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT DISTINCT ON (type) id::text AS id, type, content_md, created_at "
                "FROM artifacts "
                "WHERE feature_id = :fid AND type IN "
                "('handoff_doc', 'stakeholder_onepager', 'slack_draft') "
                "ORDER BY type, created_at DESC"
            ),
            {"fid": feature_id},
        )
        items = [dict(r) for r in rows.mappings().all()]
    return {"feature_id": feature_id, "comms": items}
