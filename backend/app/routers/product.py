"""Product CRUD endpoints (M0).

The user ↔ product relationship is strictly 1:1. Every endpoint operates on
the current user's single product, so no IDs appear in the URL.

Endpoints:
    GET    /api/v1/product            — fetch current user's product (404 if none)
    POST   /api/v1/product            — create the user's product (409 if exists)
    PATCH  /api/v1/product            — partial update
"""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_session
from app.models.product import (
    Competitor,
    ExistingFeature,
    Product,
    ProductCreate,
    ProductUpdate,
)
from app.routers.auth import get_current_user

router = APIRouter(tags=["product"])


# ---------------------------------------------------------------------------
# Internal helpers
# ---------------------------------------------------------------------------

def _row_to_model(row) -> Product:
    existing = [ExistingFeature(**f) for f in (row.existing_features or [])]
    competitors = [Competitor(**c) for c in (row.competitors or [])]
    return Product(
        id=str(row.id),
        user_id=str(row.user_id),
        product_name=row.product_name,
        tagline=row.tagline,
        domain=row.domain,
        business_model=row.business_model,
        target_audience=row.target_audience,
        audience_size=row.audience_size,
        key_user_problems=list(row.key_user_problems or []),
        platforms=list(row.platforms or []),
        tech_stack=row.tech_stack,
        integrations=list(row.integrations or []),
        design_principles=list(row.design_principles or []),
        guardrails=list(row.guardrails or []),
        existing_features=existing,
        auto_append_features=row.auto_append_features,
        competitors=competitors,
        created_at=str(row.created_at),
        updated_at=str(row.updated_at),
    )


async def _get_product_row(user_id: str, session: AsyncSession):
    result = await session.execute(
        text("SELECT * FROM products WHERE user_id = :uid"),
        {"uid": user_id},
    )
    return result.fetchone()


# ---------------------------------------------------------------------------
# Auto-append utility — called by decide.py PATCH handler when a feature is "done".
# Accepts project_id (the natural FK from a feature) and resolves the product
# through the projects table.
# ---------------------------------------------------------------------------
async def auto_append_feature_to_project(
    project_id: str,
    feature_name: str,
    feature_description: str,
    session: AsyncSession,
) -> None:
    """Append a completed feature to product.existing_features if auto_append is on."""
    result = await session.execute(
        text(
            "SELECT pr.* FROM products pr "
            "JOIN projects p ON p.product_id = pr.id "
            "WHERE p.id = :pid"
        ),
        {"pid": project_id},
    )
    row = result.fetchone()
    if not row or not row.auto_append_features:
        return
    existing: list[dict] = list(row.existing_features or [])
    if any(f.get("name") == feature_name for f in existing):
        return
    existing.append(
        {"name": feature_name, "description": feature_description, "status": "live"}
    )
    await session.execute(
        text("UPDATE products SET existing_features = CAST(:ef AS jsonb) WHERE id = :id"),
        {"ef": json.dumps(existing), "id": str(row.id)},
    )
    await session.commit()


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.get("/product", response_model=Product)
async def get_product(
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> Product:
    row = await _get_product_row(user["user_id"], session)
    if not row:
        raise HTTPException(status_code=404, detail="Product not set up")
    return _row_to_model(row)


@router.post("/product", status_code=201, response_model=Product)
async def create_product(
    body: ProductCreate,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> Product:
    if await _get_product_row(user["user_id"], session):
        raise HTTPException(status_code=409, detail="Product already exists for this user")

    result = await session.execute(
        text(
            """
            INSERT INTO products (
                user_id, product_name, tagline, domain, business_model,
                target_audience, audience_size, key_user_problems, platforms,
                tech_stack, integrations, design_principles, guardrails,
                existing_features, auto_append_features, competitors
            ) VALUES (
                :user_id, :product_name, :tagline, :domain, :business_model,
                :target_audience, :audience_size, :key_user_problems, :platforms,
                :tech_stack, :integrations, :design_principles, :guardrails,
                CAST(:existing_features AS jsonb), :auto_append_features,
                CAST(:competitors AS jsonb)
            ) RETURNING *
            """
        ),
        {
            "user_id": user["user_id"],
            "product_name": body.product_name.strip(),
            "tagline": body.tagline.strip(),
            "domain": body.domain.strip(),
            "business_model": body.business_model.strip(),
            "target_audience": body.target_audience,
            "audience_size": body.audience_size,
            "key_user_problems": body.key_user_problems,
            "platforms": body.platforms,
            "tech_stack": body.tech_stack,
            "integrations": body.integrations,
            "design_principles": body.design_principles,
            "guardrails": body.guardrails,
            "existing_features": json.dumps([f.model_dump() for f in body.existing_features]),
            "auto_append_features": body.auto_append_features,
            "competitors": json.dumps([c.model_dump() for c in body.competitors]),
        },
    )
    await session.commit()
    return _row_to_model(result.fetchone())


@router.patch("/product", response_model=Product)
async def update_product(
    body: ProductUpdate,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
) -> Product:
    row = await _get_product_row(user["user_id"], session)
    if not row:
        raise HTTPException(status_code=404, detail="Product not set up")

    updates = body.model_dump(exclude_none=True)
    if not updates:
        return _row_to_model(row)

    # Trim mandatory text fields that were sent
    for key in ("product_name", "tagline", "domain", "business_model"):
        if key in updates and isinstance(updates[key], str):
            updates[key] = updates[key].strip()
            if not updates[key]:
                raise HTTPException(status_code=400, detail=f"{key} cannot be empty")

    set_parts: list[str] = []
    params: dict = {"uid": user["user_id"]}
    for key, value in updates.items():
        if key == "existing_features":
            set_parts.append(f"{key} = CAST(:{key} AS jsonb)")
            params[key] = json.dumps([f.model_dump() for f in body.existing_features])
        elif key == "competitors":
            set_parts.append(f"{key} = CAST(:{key} AS jsonb)")
            params[key] = json.dumps([c.model_dump() for c in body.competitors])
        else:
            set_parts.append(f"{key} = :{key}")
            params[key] = value

    set_clause = ", ".join(set_parts)
    result = await session.execute(
        text(f"UPDATE products SET {set_clause} WHERE user_id = :uid RETURNING *"),
        params,
    )
    await session.commit()
    return _row_to_model(result.fetchone())
