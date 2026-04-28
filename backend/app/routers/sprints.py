"""Sprints router — create + list sprints inside a project, fetch by id.

The frontend calls these from the M10 sprint creation modal on `/upload` and
from `useSprint()` to resolve the active sprint after project selection.
"""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_session
from app.routers.auth import get_current_user

router = APIRouter(tags=["sprints"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class OkrEntry(BaseModel):
    key_result: str
    target: str | None = None


class SprintCreate(BaseModel):
    name: str
    north_star: str | None = None
    okrs: list[OkrEntry] = []


class Sprint(BaseModel):
    id: str
    project_id: str
    name: str
    north_star: str | None = None
    okrs: list[OkrEntry] = []
    created_at: str
    updated_at: str


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

async def _assert_project_owned(
    project_id: str, user_id: str, session: AsyncSession
) -> None:
    result = await session.execute(
        text(
            "SELECT p.id FROM projects p "
            "JOIN products pr ON pr.id = p.product_id "
            "WHERE p.id = :pid AND pr.user_id = :uid"
        ),
        {"pid": project_id, "uid": user_id},
    )
    if not result.fetchone():
        raise HTTPException(status_code=404, detail="Project not found")


def _row_to_sprint(row) -> Sprint:
    raw_okrs = row.okrs or []
    if isinstance(raw_okrs, str):
        try:
            raw_okrs = json.loads(raw_okrs)
        except json.JSONDecodeError:
            raw_okrs = []
    okrs = [OkrEntry(**o) for o in (raw_okrs or [])]
    return Sprint(
        id=str(row.id),
        project_id=str(row.project_id),
        name=row.name,
        north_star=row.north_star,
        okrs=okrs,
        created_at=str(row.created_at),
        updated_at=str(row.updated_at),
    )


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post("/projects/{project_id}/sprints", status_code=201, response_model=Sprint)
async def create_sprint(
    project_id: str,
    body: SprintCreate,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> Sprint:
    await _assert_project_owned(project_id, user["user_id"], session)

    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Sprint name is required")

    okrs_json = json.dumps([o.model_dump() for o in body.okrs])

    insert = await session.execute(
        text(
            "INSERT INTO sprints (project_id, name, north_star, okrs) "
            "VALUES (:pid, :name, :north_star, CAST(:okrs AS jsonb)) "
            "RETURNING id, project_id, name, north_star, okrs, created_at, updated_at"
        ),
        {
            "pid": project_id,
            "name": name,
            "north_star": body.north_star,
            "okrs": okrs_json,
        },
    )
    row = insert.fetchone()
    await session.commit()
    return _row_to_sprint(row)


@router.get("/projects/{project_id}/sprints", response_model=list[Sprint])
async def list_sprints(
    project_id: str,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> list[Sprint]:
    await _assert_project_owned(project_id, user["user_id"], session)

    result = await session.execute(
        text(
            "SELECT id, project_id, name, north_star, okrs, created_at, updated_at "
            "FROM sprints WHERE project_id = :pid "
            "ORDER BY created_at DESC"
        ),
        {"pid": project_id},
    )
    return [_row_to_sprint(r) for r in result.fetchall()]


@router.get("/sprints/{sprint_id}", response_model=Sprint)
async def get_sprint(
    sprint_id: str,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> Sprint:
    result = await session.execute(
        text(
            """
            SELECT s.id, s.project_id, s.name, s.north_star, s.okrs, s.created_at, s.updated_at
            FROM sprints s
            JOIN projects p ON p.id = s.project_id
            JOIN products pr ON pr.id = p.product_id
            WHERE s.id = :sid AND pr.user_id = :uid
            """
        ),
        {"sid": sprint_id, "uid": user["user_id"]},
    )
    row = result.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Sprint not found")
    return _row_to_sprint(row)
