"""Auth endpoints — register + login + token middleware."""
from __future__ import annotations

import base64

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_session

router = APIRouter(tags=["auth"])


# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class RegisterBody(BaseModel):
    name: str
    email: str
    password: str


class LoginBody(BaseModel):
    email: str
    password: str


class AuthResponse(BaseModel):
    user_id: str
    name: str
    email: str
    token: str
    has_product: bool


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_token(user_id: str) -> str:
    return base64.b64encode(user_id.encode()).decode()


async def _user_has_product(user_id: str, session: AsyncSession) -> bool:
    result = await session.execute(
        text("SELECT 1 FROM products WHERE user_id = :uid"),
        {"uid": user_id},
    )
    return result.fetchone() is not None


# ---------------------------------------------------------------------------
# Auth middleware dependency
# ---------------------------------------------------------------------------

async def get_current_user(
    authorization: str = Header(...),
    session: AsyncSession = Depends(get_session),
) -> dict:
    try:
        token = authorization.removeprefix("Bearer ").strip()
        user_id = base64.b64decode(token).decode()
        result = await session.execute(
            text("SELECT id, name, email FROM users WHERE id = :id"),
            {"id": user_id},
        )
        row = result.fetchone()
        if not row:
            raise HTTPException(status_code=401, detail="Invalid token")
        return {"user_id": str(row.id), "name": row.name, "email": row.email}
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid token")


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post("/auth/register", status_code=201, response_model=AuthResponse)
async def register(
    body: RegisterBody,
    session: AsyncSession = Depends(get_session),
) -> AuthResponse:
    existing = await session.execute(
        text("SELECT id FROM users WHERE email = :email"),
        {"email": body.email},
    )
    if existing.fetchone():
        raise HTTPException(status_code=409, detail="Email already registered")

    result = await session.execute(
        text(
            "INSERT INTO users (name, email, password_hash) "
            "VALUES (:name, :email, :password) "
            "RETURNING id, name, email"
        ),
        {"name": body.name, "email": body.email, "password": body.password},
    )
    await session.commit()
    row = result.fetchone()
    user_id = str(row.id)
    return AuthResponse(
        user_id=user_id,
        name=row.name,
        email=row.email,
        token=_make_token(user_id),
        has_product=False,
    )


@router.post("/auth/login", response_model=AuthResponse)
async def login(
    body: LoginBody,
    session: AsyncSession = Depends(get_session),
) -> AuthResponse:
    result = await session.execute(
        text("SELECT id, name, email, password_hash FROM users WHERE email = :email"),
        {"email": body.email},
    )
    row = result.fetchone()
    if not row or row.password_hash != body.password:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    user_id = str(row.id)
    has_product = await _user_has_product(user_id, session)
    return AuthResponse(
        user_id=user_id,
        name=row.name,
        email=row.email,
        token=_make_token(user_id),
        has_product=has_product,
    )
