"""Projects router — CRUD scoped to the current user's product (1:1).

A project belongs to a product (which belongs to the user). Ownership checks
are done by joining `projects.product_id → products.user_id`.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_session
from app.routers.auth import get_current_user

router = APIRouter(tags=["projects"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class ProjectCreate(BaseModel):
    name: str
    description: str | None = None


class Project(BaseModel):
    id: str
    product_id: str
    name: str
    description: str | None = None
    sprint_count: int
    created_at: str
    updated_at: str


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

_LIST_SQL = """
SELECT
    p.id,
    p.product_id,
    p.name,
    p.description,
    p.created_at,
    p.updated_at,
    COALESCE(
        (SELECT COUNT(*) FROM sprints s WHERE s.project_id = p.id), 0
    ) AS sprint_count
FROM projects p
JOIN products pr ON pr.id = p.product_id
WHERE pr.user_id = :uid
ORDER BY p.created_at DESC
"""

_GET_SQL = """
SELECT
    p.id,
    p.product_id,
    p.name,
    p.description,
    p.created_at,
    p.updated_at,
    COALESCE(
        (SELECT COUNT(*) FROM sprints s WHERE s.project_id = p.id), 0
    ) AS sprint_count
FROM projects p
JOIN products pr ON pr.id = p.product_id
WHERE p.id = :pid AND pr.user_id = :uid
"""


async def _get_user_product_id(user_id: str, session: AsyncSession) -> str:
    result = await session.execute(
        text("SELECT id FROM products WHERE user_id = :uid"),
        {"uid": user_id},
    )
    row = result.fetchone()
    if not row:
        raise HTTPException(
            status_code=409,
            detail="Product not set up. Complete onboarding before creating projects.",
        )
    return str(row.id)


def _row_to_project(row) -> Project:
    return Project(
        id=str(row.id),
        product_id=str(row.product_id),
        name=row.name,
        description=row.description,
        created_at=str(row.created_at),
        updated_at=str(row.updated_at),
        sprint_count=int(row.sprint_count or 0),
    )


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.get("/projects", response_model=list[Project])
async def list_projects(
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> list[Project]:
    result = await session.execute(text(_LIST_SQL), {"uid": user["user_id"]})
    return [_row_to_project(r) for r in result.fetchall()]


@router.post("/projects", status_code=201, response_model=Project)
async def create_project(
    body: ProjectCreate,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> Project:
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Project name is required")

    product_id = await _get_user_product_id(user["user_id"], session)

    insert = await session.execute(
        text(
            "INSERT INTO projects (product_id, name, description) "
            "VALUES (:product_id, :name, :description) "
            "RETURNING id"
        ),
        {"product_id": product_id, "name": name, "description": body.description},
    )
    new_id = insert.scalar_one()
    await session.commit()

    result = await session.execute(text(_GET_SQL), {"pid": new_id, "uid": user["user_id"]})
    row = result.fetchone()
    if not row:  # pragma: no cover
        raise HTTPException(status_code=500, detail="Project creation failed")
    return _row_to_project(row)


@router.get("/projects/{project_id}", response_model=Project)
async def get_project(
    project_id: str,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> Project:
    result = await session.execute(
        text(_GET_SQL), {"pid": project_id, "uid": user["user_id"]}
    )
    row = result.fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Project not found")
    return _row_to_project(row)


@router.delete("/projects/{project_id}")
async def delete_project(
    project_id: str,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> dict[str, bool]:
    result = await session.execute(
        text(
            "SELECT p.id FROM projects p "
            "JOIN products pr ON pr.id = p.product_id "
            "WHERE p.id = :pid AND pr.user_id = :uid"
        ),
        {"pid": project_id, "uid": user["user_id"]},
    )
    if not result.fetchone():
        raise HTTPException(status_code=404, detail="Project not found")

    await session.execute(
        text("DELETE FROM projects WHERE id = :pid"),
        {"pid": project_id},
    )
    await session.commit()
    return {"deleted": True}
