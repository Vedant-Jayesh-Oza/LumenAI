"""M4 — Generate router (PRD streaming + artifact fetch + export)."""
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
from app.models.artifact import Artifact, ArtifactExportRequest
from app.routers.auth import get_current_user
from app.services import demo_cache, job_tracker
from app.services import storage as storage_service
from app.services.prd_generator import generate_prd

router = APIRouter(tags=["generate"])


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str)}\n\n"


async def _cached_prd_stream(feature_id: str, job_id: str) -> AsyncGenerator[str, None]:
    """Replay a pre-recorded PRD as fake-streamed SSE events for the demo."""
    cached = demo_cache.load_prd() or {}
    md = cached.get("content_md") or ""
    yield _sse({"type": "job_id", "payload": {"job_id": job_id}})
    yield _sse({"type": "progress", "payload": {"step": "cache"}})
    # Simulate streaming: chunk by paragraph
    chunks = [c for c in md.split("\n\n") if c.strip()]
    for chunk in chunks:
        yield _sse({"type": "section", "payload": {"content": chunk + "\n\n"}})
        await asyncio.sleep(0.05)
    yield _sse({"type": "done", "payload": {
        "artifact_id": cached.get("id"),
        "from_cache": True,
    }})


async def _tracked_prd_stream(feature_id: str, job_id: str) -> AsyncGenerator[str, None]:
    events_emitted = 0
    await job_tracker.track_job(job_id, "running")
    try:
        # T-46: demo cache recovery path
        if demo_cache.is_demo_feature(feature_id):
            cached = demo_cache.load_prd()
            if cached and cached.get("content_md"):
                async for chunk in _cached_prd_stream(feature_id, job_id):
                    events_emitted += 1
                    yield chunk
                await job_tracker.track_job(job_id, "done", events=events_emitted)
                return
        async for chunk in generate_prd(feature_id):
            events_emitted += 1
            yield chunk
        await job_tracker.track_job(job_id, "done", events=events_emitted)
    except Exception as exc:  # noqa: BLE001
        await job_tracker.track_job(job_id, "error", error=str(exc))
        raise


@router.post("/features/{feature_id}/generate/prd")
async def generate_prd_endpoint(feature_id: str):
    job_id = str(uuid.uuid4())
    return StreamingResponse(
        _tracked_prd_stream(feature_id, job_id),
        media_type="text/event-stream",
    )


@router.get("/artifacts/{artifact_id}", response_model=Artifact)
async def get_artifact(
    artifact_id: str,
    session: AsyncSession = Depends(get_session),
    _user: dict = Depends(get_current_user),
):
    result = await session.execute(
        text(
            "SELECT id, feature_id, type, content_md, content_json, "
            "export_url, created_at FROM artifacts WHERE id = :id"
        ),
        {"id": artifact_id},
    )
    row = result.mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Artifact not found")
    return Artifact(**dict(row))


@router.get("/features/{feature_id}/prd")
async def get_latest_prd(
    feature_id: str,
    session: AsyncSession = Depends(get_session),
    _user: dict = Depends(get_current_user),
):
    """Return the most-recent saved PRD artifact for this feature, or null."""
    result = await session.execute(
        text(
            "SELECT id::text AS id, feature_id::text AS feature_id, type, "
            "content_md, content_json, export_url, created_at "
            "FROM artifacts WHERE feature_id = :fid AND type = 'prd' "
            "ORDER BY created_at DESC LIMIT 1"
        ),
        {"fid": feature_id},
    )
    row = result.mappings().first()
    if not row:
        return {"artifact": None}
    return {"artifact": dict(row)}


@router.post("/artifacts/{artifact_id}/export")
async def export_artifact(
    artifact_id: str,
    body: ArtifactExportRequest,
    session: AsyncSession = Depends(get_session),
    _user: dict = Depends(get_current_user),
):
    result = await session.execute(
        text(
            "SELECT id::text AS id, type, content_md "
            "FROM artifacts WHERE id = :id"
        ),
        {"id": artifact_id},
    )
    row = result.mappings().first()
    if not row:
        raise HTTPException(status_code=404, detail="Artifact not found")

    if body.format != "markdown":
        raise HTTPException(
            status_code=400,
            detail="Only markdown export is implemented for M4 PRDs (PDF handled by handoff).",
        )

    content_md = row["content_md"] or ""
    path = f"prd/{artifact_id}.md"
    try:
        url = await storage_service.upload_file(
            bucket="lumen-exports",
            path=path,
            file_bytes=content_md.encode("utf-8"),
            content_type="text/markdown; charset=utf-8",
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"Upload failed: {exc}") from exc

    await session.execute(
        text("UPDATE artifacts SET export_url = :url WHERE id = :id"),
        {"url": url, "id": artifact_id},
    )
    await session.commit()
    return {"export_url": url, "format": "markdown"}
