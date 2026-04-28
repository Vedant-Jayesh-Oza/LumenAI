"""M7 — Dev handoff (tickets) endpoints."""
from __future__ import annotations

import asyncio
import json
import uuid
from typing import AsyncGenerator

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_session
from app.models.ticket import TicketExportRequest
from app.routers.auth import get_current_user
from app.services import demo_cache, job_tracker
from app.services.export import export_tickets
from app.services.ticket_generator import generate_tickets

router = APIRouter(tags=["handoff"])


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str)}\n\n"


async def _tracked_ticket_stream(
    feature_id: str,
    job_id: str,
    sprints: list[str] | None = None,
) -> AsyncGenerator[str, None]:
    events_emitted = 0
    await job_tracker.track_job(job_id, "running")
    try:
        # T-46: demo cache recovery path. Per-sprint retries skip the cache —
        # we want a fresh LLM call so the user sees the actual fix attempt.
        if sprints is None and demo_cache.is_demo_feature(feature_id):
            cached = demo_cache.load_tickets()
            if cached:
                yield _sse({"type": "job_id", "payload": {"job_id": job_id}})
                yield _sse({"type": "progress",
                            "payload": {"step": "cache", "total": len(cached)}})
                for t in cached:
                    events_emitted += 1
                    yield _sse({"type": "ticket", "payload": t})
                    await asyncio.sleep(0.05)
                events_emitted += 1
                yield _sse({"type": "done",
                            "payload": {"ticket_count": len(cached),
                                        "from_cache": True}})
                await job_tracker.track_job(job_id, "done", events=events_emitted)
                return
        async for chunk in generate_tickets(feature_id, sprints=sprints):
            events_emitted += 1
            yield chunk
        await job_tracker.track_job(job_id, "done", events=events_emitted)
    except Exception as exc:  # noqa: BLE001
        await job_tracker.track_job(job_id, "error", error=str(exc))
        raise


VALID_SPRINT_GROUPS = {"sprint_1", "sprint_2", "sprint_3"}


@router.post("/features/{feature_id}/generate/tickets")
async def generate_tickets_endpoint(
    feature_id: str,
    sprint: str | None = None,
):
    """SSE stream: per-ticket events terminated by `done` or `error`.

    Optional `?sprint=sprint_2` (or comma-separated `sprint_1,sprint_3`)
    scopes the regen to specific sprint columns — used by per-column retry.
    """
    sprints: list[str] | None = None
    if sprint:
        requested = [s.strip() for s in sprint.split(",") if s.strip()]
        invalid = [s for s in requested if s not in VALID_SPRINT_GROUPS]
        if invalid:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid sprint(s): {', '.join(invalid)}",
            )
        sprints = requested
    job_id = str(uuid.uuid4())
    return StreamingResponse(
        _tracked_ticket_stream(feature_id, job_id, sprints=sprints),
        media_type="text/event-stream",
    )


@router.get("/features/{feature_id}/tickets")
async def list_tickets(
    feature_id: str,
    session: AsyncSession = Depends(get_session),
    _user: dict = Depends(get_current_user),
):
    result = await session.execute(
        text(
            "SELECT id::text AS id, feature_id::text AS feature_id, "
            "title, description, acceptance_criteria, size, size_reasoning, "
            "ARRAY(SELECT d::text FROM unnest(dependencies) d) AS dependencies, "
            "risk_flag, "
            "ARRAY(SELECT s::text FROM unnest(source_quote_ids) s) "
            "AS source_quote_ids, "
            "sprint_group, order_index, created_at "
            "FROM tickets WHERE feature_id = :fid "
            "ORDER BY sprint_group ASC, order_index ASC, created_at ASC"
        ),
        {"fid": feature_id},
    )
    rows = result.mappings().all()
    return [dict(r) for r in rows]


@router.post("/features/{feature_id}/tickets/export")
async def export_tickets_endpoint(
    feature_id: str,
    request: TicketExportRequest,
    _user: dict = Depends(get_current_user),
):
    try:
        url = await export_tickets(feature_id, request.format)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(
            status_code=500, detail=f"Export failed: {exc}"
        ) from exc
    return {"download_url": url, "format": request.format}
