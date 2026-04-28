"""Async SQLAlchemy engine + session factory backed by asyncpg.

Configured to play nicely with Supabase's transaction-mode pooler (pgbouncer
on port 6543). Three pieces are required and all three are below:

1. ``statement_cache_size=0`` on the asyncpg connection — disables asyncpg's
   own prepared-statement cache.
2. ``prepared_statement_cache_size=0`` on the SQLAlchemy asyncpg dialect —
   disables the dialect-level cache that wraps every query in a PreparedStatement.
3. ``prepared_statement_name_func=<uuid>`` — gives every prepared statement a
   unique name so pgbouncer's reused backend connection never sees a collision.

These are no-ops when pointed at a non-pgbouncer Postgres (e.g. local dev or
the Supabase direct connection on port 5432).
"""
from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import (
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from app.config import get_settings

_settings = get_settings()

_db_url = _settings.DATABASE_URL or "postgresql://localhost/lumen"

# Normalize to postgresql+asyncpg:// for SQLAlchemy.
_sa_url = _db_url
if _sa_url.startswith("postgres://"):
    _sa_url = _sa_url.replace("postgres://", "postgresql+asyncpg://", 1)
elif _sa_url.startswith("postgresql://") and "+asyncpg" not in _sa_url:
    _sa_url = _sa_url.replace("postgresql://", "postgresql+asyncpg://", 1)


def _unique_statement_name() -> str:
    return f"__asyncpg_{uuid.uuid4().hex}__"


engine = create_async_engine(
    _sa_url,
    poolclass=NullPool,
    future=True,
    connect_args={
        "statement_cache_size": 0,
        "prepared_statement_cache_size": 0,
        "prepared_statement_name_func": _unique_statement_name,
    },
)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_session() -> AsyncSession:
    async with SessionLocal() as session:
        yield session

