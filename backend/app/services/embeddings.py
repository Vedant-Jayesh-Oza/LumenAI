"""Embedding service (T-11).

Calls OpenAI ``text-embedding-3-small`` (1536-dim). Falls back to a
deterministic pseudo-random vector when ``OPENAI_API_KEY`` is missing so the
M1 → M2 pipeline can be smoke-tested without API credentials.
"""
from __future__ import annotations

import random
from typing import Iterable

from app.config import get_settings

_EMBED_DIM = 1536
_client = None


def _openai():
    global _client
    if _client is None:
        from openai import AsyncOpenAI

        _client = AsyncOpenAI(api_key=get_settings().OPENAI_API_KEY)
    return _client


def _random_vector(seed: str | None = None) -> list[float]:
    rng = random.Random(seed)
    return [rng.uniform(-1.0, 1.0) for _ in range(_EMBED_DIM)]


async def generate_embedding(text: str) -> list[float]:
    """Generate a 1536-dim embedding via text-embedding-3-small."""
    if not get_settings().OPENAI_API_KEY:
        return _random_vector(seed=text)
    resp = await _openai().embeddings.create(
        model="text-embedding-3-small", input=text
    )
    return list(resp.data[0].embedding)


async def batch_embed(texts: Iterable[str]) -> list[list[float]]:
    """Batch embed up to 100 texts in a single call."""
    items = list(texts)
    if not items:
        return []
    if not get_settings().OPENAI_API_KEY:
        return [_random_vector(seed=t) for t in items]
    resp = await _openai().embeddings.create(
        model="text-embedding-3-small", input=items
    )
    return [list(item.embedding) for item in resp.data]
