"""M5 — Design layer: wireframe brief generator (multi-screen, product-aware)."""
from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from sqlalchemy import text

from app.database import engine
from app.services import llm as llm_service

router = APIRouter(tags=["design"])

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "m5_wireframe.txt"

# PRD sections we surface to the wireframe LLM. Anything outside this set is
# noise for visual design and just consumes context window.
_PRD_SECTIONS_FOR_WIREFRAME: tuple[str, ...] = (
    "overview",
    "success_metrics",
    "personas",
    "user_stories",
    "user_scenarios",
)


WIREFRAME_TOOL: dict[str, Any] = {
    "name": "emit_wireframe",
    "description": (
        "Emit a complete interactive lo-fi wireframe brief: theme, multi-screen "
        "JSX prototype with data-action wiring, initial demo state, microcopy. "
        "See the system prompt for the strict shape contract."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "theme": {
                "type": "object",
                "description": "Brand theme inferred from product context.",
                "properties": {
                    "primary_hex": {
                        "type": "string",
                        "description": "Primary brand color (#RRGGBB).",
                    },
                    "accent_hex": {
                        "type": "string",
                        "description": "Accent color (#RRGGBB).",
                    },
                    "tone": {
                        "type": "string",
                        "description": "playful | confident | precise | calm | urgent",
                    },
                    "rationale": {
                        "type": "string",
                        "description": "One sentence connecting the theme to product fields.",
                    },
                },
                "required": ["primary_hex", "accent_hex", "tone", "rationale"],
            },
            "screens": {
                "type": "array",
                "minItems": 3,
                "maxItems": 5,
                "description": (
                    "3-5 screens. Required kinds: happy, empty, error. "
                    "Add reassurance if the feature has recoverable failures. "
                    "Add onboarding only if first-time setup is required."
                ),
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {
                            "type": "string",
                            "description": "snake_case unique screen id (e.g. happy_search).",
                        },
                        "kind": {
                            "type": "string",
                            "enum": ["happy", "empty", "error", "reassurance", "onboarding"],
                        },
                        "title": {"type": "string"},
                        "goal": {
                            "type": "string",
                            "description": "User's primary goal on this screen.",
                        },
                        "device_hint": {
                            "type": "string",
                            "enum": ["mobile", "tablet", "desktop"],
                        },
                        "jsx_outline": {
                            "type": "string",
                            "description": (
                                "function ScreenName({ state, setState, navigate }) { ... }. "
                                "<= 80 lines. Inline styles only. Every interactive element "
                                "must have data-action and onClick={() => window.__lumenAction('id')}."
                            ),
                        },
                        "interactions": {
                            "type": "array",
                            "items": {
                                "type": "object",
                                "properties": {
                                    "selector": {
                                        "type": "string",
                                        "description": "Matches the data-action attribute.",
                                    },
                                    "label": {"type": "string"},
                                    "action": {
                                        "type": "object",
                                        "properties": {
                                            "kind": {
                                                "type": "string",
                                                "enum": ["navigate", "patch_state", "noop"],
                                            },
                                            "target_screen": {"type": "string"},
                                            "demo_state_patch": {"type": "object"},
                                        },
                                        "required": ["kind"],
                                    },
                                    "prd_impact": {
                                        "type": "array",
                                        "items": {
                                            "type": "object",
                                            "properties": {
                                                "metric_id": {"type": "string"},
                                                "story_id": {"type": "string"},
                                                "note": {"type": "string"},
                                            },
                                            "required": ["note"],
                                        },
                                    },
                                },
                                "required": ["selector", "label", "action", "prd_impact"],
                            },
                        },
                    },
                    "required": [
                        "id",
                        "kind",
                        "title",
                        "goal",
                        "device_hint",
                        "jsx_outline",
                        "interactions",
                    ],
                },
            },
            "initial_demo_state": {
                "type": "object",
                "description": (
                    "Seed state read by all screens. Product-shaped, realistic, "
                    "no Lorem Ipsum. Always include a `toast: null` slot."
                ),
            },
            "microcopy": {
                "type": "object",
                "properties": {
                    "empty_state": {"type": "string"},
                    "error": {"type": "string"},
                    "cta": {"type": "string"},
                },
                "required": ["empty_state", "error", "cta"],
            },
        },
        "required": ["theme", "screens", "initial_demo_state", "microcopy"],
    },
}


def _load_prompt() -> str:
    return PROMPT_PATH.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# Context fetch — pulls every input the prompt expects
# ---------------------------------------------------------------------------
async def _fetch_full_context(feature_id: str) -> dict[str, Any]:
    """Assemble product + feature + PRD sections + signals + personas + theme."""
    async with engine.connect() as conn:
        feat = await conn.execute(
            text(
                "SELECT f.id::text AS id, f.name, f.description, "
                "f.rice_score, f.okr_alignment, f.okr_explanation, "
                "f.roadmap_slot, f.moscow, f.theme_id::text AS theme_id, "
                "f.sprint_id::text AS sprint_id, "
                "s.project_id::text AS project_id, "
                "s.north_star, s.okrs "
                "FROM features f JOIN sprints s ON s.id = f.sprint_id "
                "WHERE f.id = :fid"
            ),
            {"fid": feature_id},
        )
        feature_row = feat.mappings().first()
        if not feature_row:
            raise HTTPException(status_code=404, detail=f"Feature {feature_id} not found")
        feature = dict(feature_row)

        # Latest PRD
        prd_row = await conn.execute(
            text(
                "SELECT content_md, content_json FROM artifacts "
                "WHERE feature_id = :fid AND type = 'prd' "
                "ORDER BY created_at DESC LIMIT 1"
            ),
            {"fid": feature_id},
        )
        prd = prd_row.mappings().first()
        if not prd:
            raise HTTPException(
                status_code=400,
                detail="No PRD artifact found for this feature. Generate the PRD first.",
            )
        prd = dict(prd)

        # Product (joined via projects.product_id)
        product = None
        if feature.get("project_id"):
            prow = await conn.execute(
                text(
                    "SELECT pr.product_name, pr.tagline, pr.domain, "
                    "pr.business_model, pr.target_audience, pr.audience_size, "
                    "pr.key_user_problems, pr.platforms, pr.tech_stack, "
                    "pr.integrations, pr.design_principles, pr.guardrails, "
                    "pr.competitors, pr.existing_features "
                    "FROM products pr JOIN projects p ON p.product_id = pr.id "
                    "WHERE p.id = :pid"
                ),
                {"pid": feature["project_id"]},
            )
            prow_first = prow.mappings().first()
            if prow_first:
                product = dict(prow_first)

        # Theme + signals (mirrors prd_generator's pattern)
        theme = None
        signals: list[dict] = []
        if feature.get("theme_id"):
            trow = await conn.execute(
                text(
                    "SELECT id::text AS id, name, description, signal_ids, "
                    "frequency, severity_score "
                    "FROM themes WHERE id = :tid"
                ),
                {"tid": feature["theme_id"]},
            )
            t = trow.mappings().first()
            if t:
                theme = dict(t)
                signal_ids = [str(s) for s in (theme.get("signal_ids") or [])]
                if signal_ids:
                    srows = await conn.execute(
                        text(
                            "SELECT id::text AS id, raw_text, source_type, "
                            "severity, sentiment FROM signals "
                            "WHERE id = ANY(CAST(:ids AS uuid[])) "
                            "ORDER BY CASE severity WHEN 'high' THEN 3 "
                            "WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END "
                            "DESC LIMIT 5"
                        ),
                        {"ids": signal_ids},
                    )
                    signals = [dict(r) for r in srows.mappings().all()]

        # Personas (sprint-scoped)
        prows = await conn.execute(
            text(
                "SELECT id::text AS id, name, goals, frustrations, behaviors "
                "FROM personas WHERE sprint_id = :sid"
            ),
            {"sid": feature["sprint_id"]},
        )
        personas = [dict(r) for r in prows.mappings().all()]

    return {
        "feature": feature,
        "prd": prd,
        "product": product,
        "theme": theme,
        "signals": signals,
        "personas": personas,
    }


def _extract_prd_sections(prd: dict) -> dict[str, str]:
    """Pull the subset of PRD sections that matter for visual design."""
    cj = prd.get("content_json") or {}
    sections_obj = cj.get("sections") if isinstance(cj, dict) else None
    if not isinstance(sections_obj, dict):
        # Fall back to dumping content_md under 'overview' so the LLM has SOMETHING.
        return {"overview": prd.get("content_md") or ""}
    return {k: sections_obj.get(k, "") for k in _PRD_SECTIONS_FOR_WIREFRAME if sections_obj.get(k)}


def _build_user_message(ctx: dict[str, Any]) -> str:
    feature = ctx["feature"]
    payload = {
        "product": ctx["product"],
        "feature": {
            "id": feature["id"],
            "name": feature["name"],
            "description": feature["description"],
            "rice_score": feature.get("rice_score"),
            "okr_alignment": feature.get("okr_alignment"),
            "moscow": feature.get("moscow"),
        },
        "prd_sections": _extract_prd_sections(ctx["prd"]),
        "signals": [
            {
                "id": s["id"],
                "text": s["raw_text"],
                "source": s.get("source_type"),
                "severity": s.get("severity"),
            }
            for s in ctx["signals"]
        ],
        "personas": ctx["personas"],
        "theme": ctx["theme"],
        "instructions": (
            "Call emit_wireframe exactly once. Follow the strict shape contract "
            "in the system prompt. Every screen's jsx_outline must wire each "
            "interactive element with data-action and "
            "onClick={() => window.__lumenAction('id')}. Cover happy + empty + "
            "error at minimum; add reassurance if the feature involves "
            "recoverable failures."
        ),
    }
    return json.dumps(payload, default=str, indent=2)


# ---------------------------------------------------------------------------
# Persistence
# ---------------------------------------------------------------------------
def _flatten_jsx_for_md(payload: dict) -> str:
    """Concat every screen's JSX so the legacy `content_md` slot has something
    grep-able / searchable. Order: kind priority then list order.
    """
    screens = payload.get("screens") or []
    parts: list[str] = []
    for s in screens:
        title = s.get("title") or s.get("id") or "Screen"
        jsx = s.get("jsx_outline") or ""
        parts.append(f"// --- {title} ({s.get('kind', '')}) ---\n{jsx}")
    return "\n\n".join(parts)


async def _store_artifact(feature_id: str, payload: dict) -> str:
    aid = str(uuid.uuid4())
    md_blob = _flatten_jsx_for_md(payload)
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO artifacts (id, feature_id, type, content_md, content_json) "
                "VALUES (:id, :fid, 'wireframe_brief', :md, CAST(:json AS jsonb))"
            ),
            {
                "id": aid,
                "fid": feature_id,
                "md": md_blob,
                "json": json.dumps(payload, default=str),
            },
        )
    return aid


# ---------------------------------------------------------------------------
# Backwards-compat normaliser
# ---------------------------------------------------------------------------
def _normalise_payload(raw: dict) -> dict:
    """Coerce legacy single-component payloads to the new multi-screen shape.

    Older runs (and the m5 prompt before this commit) emit:
        { ux_flow, component_spec, microcopy }

    The frontend's adapter handles legacy shapes too, but persisting them in
    the new shape from the BE removes one branch of FE logic and keeps the
    artifact format consistent going forward.
    """
    if "screens" in raw and "theme" in raw:
        return raw

    legacy_cs = raw.get("component_spec") or {}
    legacy_jsx = legacy_cs.get("jsx_outline") or ""
    legacy_microcopy = raw.get("microcopy") or {}

    return {
        "theme": {
            "primary_hex": "#3A5F8A",
            "accent_hex": "#5E7D5F",
            "tone": "calm",
            "rationale": "Legacy payload — using Lumen design tokens as a fallback.",
        },
        "screens": [
            {
                "id": "happy_legacy",
                "kind": "happy",
                "title": legacy_cs.get("name") or "Legacy screen",
                "goal": "Legacy single-component preview.",
                "device_hint": "mobile",
                "jsx_outline": legacy_jsx,
                "interactions": [],
            }
        ],
        "initial_demo_state": {"toast": None},
        "microcopy": {
            "empty_state": legacy_microcopy.get("empty_state", ""),
            "error": legacy_microcopy.get("error", ""),
            "cta": legacy_microcopy.get("cta", ""),
        },
    }


# ---------------------------------------------------------------------------
# Endpoint
# ---------------------------------------------------------------------------
@router.post("/features/{feature_id}/generate/wireframe")
async def generate_wireframe(feature_id: str) -> dict[str, Any]:
    ctx = await _fetch_full_context(feature_id)
    user_msg = _build_user_message(ctx)
    project_id = ctx["feature"].get("project_id")

    try:
        resp = await llm_service.call_llm(
            system_prompt=_load_prompt(),
            user_message=user_msg,
            model="smart",
            tools=[WIREFRAME_TOOL],
            use_cache=True,
            max_tokens=20000,
            project_id=project_id,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=502, detail=f"LLM call failed: {exc}") from exc

    tool_calls = resp.get("tool_calls") or []
    if not tool_calls:
        # Anthropic occasionally hits max_tokens during tool_use streaming —
        # retry once with even more budget and cache off.
        try:
            resp = await llm_service.call_llm(
                system_prompt=_load_prompt(),
                user_message=user_msg,
                model="smart",
                tools=[WIREFRAME_TOOL],
                use_cache=False,
                max_tokens=24000,
                project_id=project_id,
            )
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(status_code=502, detail=f"LLM retry failed: {exc}") from exc
        tool_calls = resp.get("tool_calls") or []

    if not tool_calls:
        raise HTTPException(
            status_code=502,
            detail=f"LLM did not return a wireframe tool call (stop={resp.get('stop_reason')})",
        )

    raw_payload = tool_calls[0].get("input") or {}
    payload = _normalise_payload(raw_payload)

    if not payload.get("screens"):
        raise HTTPException(
            status_code=502,
            detail=f"Wireframe payload had no screens (keys={list(payload.keys())})",
        )

    artifact_id = await _store_artifact(feature_id, payload)
    return {"artifact_id": artifact_id, **payload}


@router.get("/features/{feature_id}/wireframe")
async def get_latest_wireframe(feature_id: str) -> dict[str, Any] | None:
    """Return the most-recent saved wireframe brief for this feature.

    Used by the spec page to hydrate the wireframe panel on load so the brief
    survives page reloads. Returns ``null`` (HTTP 200) when no artifact exists,
    so the FE can render the empty state without treating it as an error.
    """
    async with engine.connect() as conn:
        row = await conn.execute(
            text(
                "SELECT id::text AS id, content_json "
                "FROM artifacts "
                "WHERE feature_id = :fid AND type = 'wireframe_brief' "
                "ORDER BY created_at DESC LIMIT 1"
            ),
            {"fid": feature_id},
        )
        record = row.mappings().first()

    if not record:
        return None

    raw_json = record["content_json"] or {}
    if isinstance(raw_json, str):
        try:
            raw_json = json.loads(raw_json)
        except json.JSONDecodeError:
            raw_json = {}

    payload = _normalise_payload(raw_json) if raw_json else {}
    if not payload.get("screens"):
        return None

    return {"artifact_id": record["id"], **payload}
