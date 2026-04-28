"""M-Settings — prompts / tone / RICE CRUD."""
from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_session
from app.routers.auth import get_current_user

router = APIRouter(tags=["settings"])

VALID_MODULES = {
    "m1_tagging", "m2_clustering", "m3_rice",
    "m4_prd", "m5_wireframe", "m6_comms", "m7_tickets",
}
PROMPTS_DIR = Path(__file__).parent.parent / "prompts"
MAX_PROMPT_LEN = 4000


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class PromptUpdate(BaseModel):
    system_prompt: str


class ToneUpdate(BaseModel):
    style: str | None = None
    engineer_voice: str | None = None
    exec_voice: str | None = None


class RiceUpdate(BaseModel):
    weight_reach: float | None = None
    weight_impact: float | None = None
    weight_confidence: float | None = None
    weight_effort: float | None = None


# ---------------------------------------------------------------------------
# Prompts
# ---------------------------------------------------------------------------

async def _ensure_prompts(user_id: str, session: AsyncSession) -> None:
    """Load prompt files into DB on first call for this user."""
    for module in VALID_MODULES:
        result = await session.execute(
            text("SELECT id FROM prompts WHERE user_id = :uid AND module = :mod"),
            {"uid": user_id, "mod": module},
        )
        if result.fetchone():
            continue
        prompt_text = (PROMPTS_DIR / f"{module}.txt").read_text(encoding="utf-8")
        await session.execute(
            text(
                "INSERT INTO prompts (user_id, module, system_prompt) "
                "VALUES (:uid, :mod, :prompt)"
            ),
            {"uid": user_id, "mod": module, "prompt": prompt_text},
        )
    await session.commit()


@router.get("/settings/prompts")
async def list_prompts(
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
):
    await _ensure_prompts(user["user_id"], session)
    result = await session.execute(
        text("SELECT module, system_prompt, updated_at FROM prompts WHERE user_id = :uid"),
        {"uid": user["user_id"]},
    )
    rows = result.fetchall()
    return [{"module": r.module, "system_prompt": r.system_prompt, "updated_at": r.updated_at} for r in rows]


@router.put("/settings/prompts/{module}")
async def update_prompt(
    module: str,
    body: PromptUpdate,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
):
    if module not in VALID_MODULES:
        raise HTTPException(status_code=400, detail=f"Invalid module. Must be one of: {', '.join(sorted(VALID_MODULES))}")
    if len(body.system_prompt) > MAX_PROMPT_LEN:
        raise HTTPException(status_code=400, detail=f"Prompt exceeds {MAX_PROMPT_LEN} character limit")

    await _ensure_prompts(user["user_id"], session)
    await session.execute(
        text(
            "UPDATE prompts SET system_prompt = :prompt "
            "WHERE user_id = :uid AND module = :mod"
        ),
        {"prompt": body.system_prompt, "uid": user["user_id"], "mod": module},
    )
    await session.commit()
    return {"module": module, "system_prompt": body.system_prompt}


# ---------------------------------------------------------------------------
# Tone config
# ---------------------------------------------------------------------------

async def _ensure_tone(user_id: str, session: AsyncSession):
    result = await session.execute(
        text("SELECT * FROM tone_config WHERE user_id = :uid"),
        {"uid": user_id},
    )
    row = result.fetchone()
    if not row:
        await session.execute(
            text("INSERT INTO tone_config (user_id) VALUES (:uid)"),
            {"uid": user_id},
        )
        await session.commit()
        result = await session.execute(
            text("SELECT * FROM tone_config WHERE user_id = :uid"),
            {"uid": user_id},
        )
        row = result.fetchone()
    return row


@router.get("/settings/tone")
async def get_tone(
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
):
    row = await _ensure_tone(user["user_id"], session)
    return {
        "id": str(row.id),
        "style": row.style,
        "engineer_voice": row.engineer_voice,
        "exec_voice": row.exec_voice,
        "updated_at": row.updated_at,
    }


@router.put("/settings/tone")
async def update_tone(
    body: ToneUpdate,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
):
    await _ensure_tone(user["user_id"], session)
    updates = body.model_dump(exclude_none=True)
    if not updates:
        return await get_tone(session=session, user=user)

    set_clause = ", ".join(f"{k} = :{k}" for k in updates)
    updates["uid"] = user["user_id"]
    await session.execute(
        text(f"UPDATE tone_config SET {set_clause} WHERE user_id = :uid"),
        updates,
    )
    await session.commit()
    return await get_tone(session=session, user=user)


# ---------------------------------------------------------------------------
# RICE config
# ---------------------------------------------------------------------------

async def _resolve_product_id(user_id: str, session: AsyncSession) -> str:
    result = await session.execute(
        text("SELECT id FROM products WHERE user_id = :uid"),
        {"uid": user_id},
    )
    row = result.fetchone()
    if not row:
        raise HTTPException(
            status_code=409,
            detail="Product not set up. Complete onboarding first.",
        )
    return str(row.id)


async def _ensure_rice(user_id: str, session: AsyncSession):
    product_id = await _resolve_product_id(user_id, session)
    result = await session.execute(
        text("SELECT * FROM rice_config WHERE product_id = :pid"),
        {"pid": product_id},
    )
    row = result.fetchone()
    if not row:
        await session.execute(
            text("INSERT INTO rice_config (product_id) VALUES (:pid)"),
            {"pid": product_id},
        )
        await session.commit()
        result = await session.execute(
            text("SELECT * FROM rice_config WHERE product_id = :pid"),
            {"pid": product_id},
        )
        row = result.fetchone()
    return row


@router.get("/settings/rice")
async def get_rice(
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
):
    row = await _ensure_rice(user["user_id"], session)
    return {
        "id": str(row.id),
        "weight_reach": row.weight_reach,
        "weight_impact": row.weight_impact,
        "weight_confidence": row.weight_confidence,
        "weight_effort": row.weight_effort,
        "updated_at": row.updated_at,
    }


@router.put("/settings/rice")
async def update_rice(
    body: RiceUpdate,
    session: AsyncSession = Depends(get_session),
    user: dict = Depends(get_current_user),
):
    updates = body.model_dump(exclude_none=True)
    for key, val in updates.items():
        if not (0.5 <= val <= 2.0):
            raise HTTPException(status_code=400, detail=f"{key} must be between 0.5 and 2.0")

    await _ensure_rice(user["user_id"], session)
    if not updates:
        return await get_rice(session=session, user=user)

    product_id = await _resolve_product_id(user["user_id"], session)
    set_clause = ", ".join(f"{k} = :{k}" for k in updates)
    updates["pid"] = product_id
    await session.execute(
        text(f"UPDATE rice_config SET {set_clause} WHERE product_id = :pid"),
        updates,
    )
    await session.commit()
    return await get_rice(session=session, user=user)
