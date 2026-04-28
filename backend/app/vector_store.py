"""pgvector helpers (T-03 / T-11).

Reads and writes the ``embedding`` column on the ``signals`` table via the
shared async SQLAlchemy engine. Used by the M1 ingest pipeline (writes) and
the M2 clustering service (reads + cosine similarity).
"""
from __future__ import annotations

from uuid import UUID

from sqlalchemy import text

from app.database import engine


def _vec_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in vec) + "]"


async def upsert_signal_embedding(signal_id: UUID | str, embedding: list[float]) -> None:
    """Set the embedding column on a signals row."""
    async with engine.begin() as conn:
        await conn.execute(
            text("UPDATE signals SET embedding = CAST(:vec AS vector) WHERE id = :sid"),
            {"vec": _vec_literal(embedding), "sid": str(signal_id)},
        )


async def get_all_embeddings(sprint_id: UUID | str) -> list[tuple[str, list[float]]]:
    """Return all (signal_id, embedding) pairs for a sprint."""
    async with engine.connect() as conn:
        result = await conn.execute(
            text(
                "SELECT id::text, embedding::text FROM signals "
                "WHERE sprint_id = :sid AND embedding IS NOT NULL"
            ),
            {"sid": str(sprint_id)},
        )
        rows = result.fetchall()
    out: list[tuple[str, list[float]]] = []
    for sid, emb in rows:
        if not emb:
            continue
        # pgvector text format: "[0.1,0.2,...]"
        parsed = [float(x) for x in emb.strip("[]").split(",") if x]
        out.append((sid, parsed))
    return out


async def query_similar(
    embedding: list[float], sprint_id: UUID | str, limit: int = 10
) -> list[dict]:
    """Return the top-k signals by cosine similarity to the given embedding."""
    async with engine.connect() as conn:
        result = await conn.execute(
            text(
                "SELECT id::text, raw_text, source_type, severity, sentiment, tags "
                "FROM signals "
                "WHERE sprint_id = :sid AND embedding IS NOT NULL "
                "ORDER BY embedding <=> CAST(:vec AS vector) "
                "LIMIT :k"
            ),
            {"sid": str(sprint_id), "vec": _vec_literal(embedding), "k": limit},
        )
        rows = result.mappings().all()
    return [dict(r) for r in rows]
