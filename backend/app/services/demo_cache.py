"""T-46 — Demo cache recovery path.

When a router is asked to operate on the demo sprint/feature and the LLM
is slow / down, it can short-circuit to pre-recorded responses captured by
``seed/dump_demo_cache.py``.

Activation rules:
- ``LUMEN_DEMO_CACHE`` env var is "1"/"true" → always serve from cache for
  the demo sprint/feature
- Otherwise the routers fall back to live LLM calls.

Tiny, hackathon-grade. No retry, no validation — files either exist or we
return None and the caller proceeds normally.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

DEMO_SPRINT_ID = "f153de31-167b-496c-bb15-3742fe1d337b"
DEMO_FEATURE_ID = "00000000-0000-0000-0000-000000000004"

_CACHE_DIR = (
    Path(__file__).resolve().parent.parent.parent
    / "seed"
    / "demo_dataset"
    / "cached_responses"
)


def _enabled() -> bool:
    return os.getenv("LUMEN_DEMO_CACHE", "").lower() in ("1", "true", "yes")


def is_demo_sprint(sprint_id: str) -> bool:
    return _enabled() and sprint_id == DEMO_SPRINT_ID


def is_demo_feature(feature_id: str) -> bool:
    return _enabled() and feature_id == DEMO_FEATURE_ID


def _load(name: str) -> Any | None:
    p = _CACHE_DIR / name
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text())
    except Exception:
        return None


def load_synthesis() -> dict | None:
    """Returns {themes: [...], personas: [...]} or None."""
    return _load("synthesis.json")


def load_features() -> list | None:
    return _load("features.json")


def load_prd() -> dict | None:
    return _load("prd.json")


def load_tickets() -> list | None:
    return _load("tickets.json")
