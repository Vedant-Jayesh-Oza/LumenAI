"""M2 — Synthesize router (themes + personas, SSE-streamed)."""
from __future__ import annotations

import asyncio
import json
import uuid
from typing import Any, AsyncGenerator

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy import text

from app.database import engine
from app.services import demo_cache, job_tracker
from app.services import llm as llm_service
from app.services.clustering import cluster_signals

router = APIRouter(tags=["synthesize"])

# Below this signal count, persona generation will inevitably hallucinate.
# We surface a warning and skip persona generation entirely.
MIN_SIGNALS_FOR_PERSONAS = 8

PERSONA_SYSTEM_PROMPT = (
    "You are a senior product researcher synthesizing user personas for a "
    "specific product sprint.\n\n"
    "A sprint always has a focus area defined by:\n"
    "- a north-star metric (the outcome that matters this cycle)\n"
    "- one or more OKRs (the measurable shifts we are trying to drive)\n\n"
    "Your job is to surface 2-3 personas whose lived experience is most "
    "relevant to that focus area, grounded strictly in the supplied signals.\n\n"
    "RULES — follow exactly:\n"
    "1. Sprint alignment\n"
    "   - Prefer personas whose pains and behaviors plausibly move the "
    "north-star / OKRs.\n"
    "   - If a high-frequency theme is unrelated to the sprint focus, you may "
    "still mention it as a frustration, but do NOT build a persona around it.\n"
    "   - Never invent a persona whose dominant pain is outside the sprint "
    "focus.\n\n"
    "2. Strict grounding\n"
    "   - Every `frustrations` and `behaviors` item MUST be either explicitly "
    "stated in the supplied signals or a minimal direct paraphrase of one.\n"
    "   - Do NOT infer demographics, devices, frequencies, lifestyle, "
    "jobs-to-be-done, or motivations that the signals do not mention.\n"
    "   - Do NOT generalize a single signal into a behavioral pattern "
    "(\"users often X\") unless multiple signals support it.\n"
    "   - For each persona, attach an `evidence` array of short quotes (≤5) "
    "drawn verbatim from the supplied signals that justify the persona.\n\n"
    "3. Goals\n"
    "   - `goals` are outcome-oriented and may be inferred from the "
    "frustrations (the inverse of the pain), but must remain in the user's "
    "voice and tied to the sprint focus.\n\n"
    "4. Output shape\n"
    "   - 2-3 personas total.\n"
    "   - Avoid demographic labels (age, gender, geography).\n"
    "   - Names should be evocative role labels (e.g. \"Lapsed Streak Holder\", "
    "\"First-Week Drop-off\").\n\n"
    "If the supplied signals do not contain enough material to build "
    "sprint-aligned personas grounded by evidence, return fewer personas "
    "(minimum 2) rather than padding with inference."
)

PERSONA_TOOL = {
    "name": "generate_personas",
    "description": "Return 2-3 sprint-aligned personas, each grounded in verbatim signal evidence.",
    "input_schema": {
        "type": "object",
        "properties": {
            "personas": {
                "type": "array",
                "minItems": 2,
                "maxItems": 3,
                "items": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "goals": {"type": "array", "items": {"type": "string"}},
                        "frustrations": {"type": "array", "items": {"type": "string"}},
                        "behaviors": {"type": "array", "items": {"type": "string"}},
                        "evidence": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Short verbatim quotes from supplied signals justifying this persona.",
                        },
                    },
                    "required": ["name", "goals", "frustrations", "behaviors"],
                },
            }
        },
        "required": ["personas"],
    },
}


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str)}\n\n"


@router.post("/sprints/{sprint_id}/synthesize")
async def synthesize(sprint_id: str):
    job_id = str(uuid.uuid4())
    return StreamingResponse(
        _synthesize_stream(sprint_id, job_id), media_type="text/event-stream"
    )


async def _resolve_project_id(sprint_id: str) -> str | None:
    try:
        async with engine.connect() as conn:
            result = await conn.execute(
                text("SELECT project_id::text FROM sprints WHERE id = :sid"),
                {"sid": sprint_id},
            )
            return result.scalar_one_or_none()
    except Exception:
        return None


async def _load_sprint_focus(sprint_id: str) -> dict[str, Any]:
    """Return the sprint's name/north_star/okrs (parsed)."""
    try:
        async with engine.connect() as conn:
            row = await conn.execute(
                text(
                    "SELECT name, north_star, okrs FROM sprints WHERE id = :sid"
                ),
                {"sid": sprint_id},
            )
            mapping = row.mappings().first()
    except Exception:
        return {"name": "", "north_star": None, "okrs": []}
    if not mapping:
        return {"name": "", "north_star": None, "okrs": []}
    okrs = mapping["okrs"] or []
    if isinstance(okrs, str):
        try:
            okrs = json.loads(okrs)
        except json.JSONDecodeError:
            okrs = []
    return {
        "name": mapping["name"] or "",
        "north_star": mapping["north_star"],
        "okrs": okrs if isinstance(okrs, list) else [],
    }


async def _count_signals(sprint_id: str) -> int:
    try:
        async with engine.connect() as conn:
            row = await conn.execute(
                text("SELECT COUNT(*)::int AS c FROM signals WHERE sprint_id = :sid"),
                {"sid": sprint_id},
            )
            return int(row.scalar_one() or 0)
    except Exception:
        return 0


async def _fetch_signals_for_themes(
    theme_signal_ids: list[str], limit_per: int = 8
) -> list[dict]:
    """Fetch the raw_text + source_type for the given signal ids (deduped, capped)."""
    if not theme_signal_ids:
        return []
    seen: set[str] = set()
    ordered: list[str] = []
    for sid in theme_signal_ids:
        if sid and sid not in seen:
            seen.add(sid)
            ordered.append(sid)
    ordered = ordered[: limit_per * 9]  # safety cap regardless of theme count
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT id::text, raw_text, source_type, severity, sentiment "
                "FROM signals WHERE id = ANY(CAST(:ids AS uuid[]))"
            ),
            {"ids": ordered},
        )
        return [dict(r) for r in rows.mappings().all()]


async def _synthesize_stream(sprint_id: str, job_id: str) -> AsyncGenerator[str, None]:
    events_emitted = 0
    await job_tracker.track_job(job_id, "running")
    try:
        # T-46: demo cache recovery path — replay pre-recorded responses
        if demo_cache.is_demo_sprint(sprint_id):
            cached = demo_cache.load_synthesis()
            if cached:
                yield _sse({"type": "job_id", "payload": {"job_id": job_id}})
                yield _sse({"type": "progress", "payload": {"step": "cache"}})
                for theme in cached.get("themes", []):
                    events_emitted += 1
                    yield _sse({"type": "theme", "payload": theme})
                    await asyncio.sleep(0.05)  # gentle stream pacing
                for persona in cached.get("personas", []):
                    events_emitted += 1
                    yield _sse({"type": "persona", "payload": persona})
                    await asyncio.sleep(0.05)
                events_emitted += 1
                yield _sse(
                    {
                        "type": "done",
                        "payload": {
                            "theme_count": len(cached.get("themes", [])),
                            "persona_count": len(cached.get("personas", [])),
                            "from_cache": True,
                        },
                    }
                )
                await job_tracker.track_job(job_id, "done", events=events_emitted)
                return

        project_id = await _resolve_project_id(sprint_id)

        yield _sse({"type": "job_id", "payload": {"job_id": job_id}})
        yield _sse({"type": "progress", "payload": {"step": "embedding"}})
        await asyncio.sleep(0)  # let progress flush

        yield _sse({"type": "progress", "payload": {"step": "clustering"}})
        themes = await cluster_signals(sprint_id, project_id=project_id)

        if not themes:
            yield _sse(
                {
                    "type": "done",
                    "payload": {
                        "theme_count": 0,
                        "persona_count": 0,
                        "note": "Not enough signals to cluster (min 5).",
                    },
                }
            )
            await job_tracker.track_job(job_id, "done", events=1)
            return

        yield _sse({"type": "progress", "payload": {"step": "naming"}})
        for theme in themes:
            events_emitted += 1
            yield _sse({"type": "theme", "payload": theme})

        # Sprint focus + signal volume gate. Persona generation without enough
        # raw material inevitably hallucinates — surface a warning and skip
        # rather than produce misleading output.
        focus = await _load_sprint_focus(sprint_id)
        signal_count = await _count_signals(sprint_id)
        if signal_count < MIN_SIGNALS_FOR_PERSONAS:
            events_emitted += 1
            yield _sse(
                {
                    "type": "warning",
                    "payload": {
                        "step": "personas",
                        "code": "low_signal_volume",
                        "message": (
                            f"Only {signal_count} signals ingested — need at least "
                            f"{MIN_SIGNALS_FOR_PERSONAS} to generate sprint-aligned personas "
                            "without hallucinating. Ingest more signals (interviews, NPS, tickets) "
                            "and re-run synthesis."
                        ),
                        "signal_count": signal_count,
                        "min_required": MIN_SIGNALS_FOR_PERSONAS,
                    },
                }
            )
            events_emitted += 1
            yield _sse(
                {
                    "type": "done",
                    "payload": {
                        "theme_count": len(themes),
                        "persona_count": 0,
                        "skipped_personas": True,
                    },
                }
            )
            await job_tracker.track_job(job_id, "done", events=events_emitted)
            return

        yield _sse({"type": "progress", "payload": {"step": "personas"}})
        personas: list[dict] = []
        try:
            personas = await _generate_personas(
                sprint_id, themes, focus, project_id=project_id
            )
        except Exception as exc:  # noqa: BLE001
            # Themes already streamed successfully — surface the persona
            # failure as a non-fatal error event so the UI can show it,
            # but still emit `done` with persona_count=0.
            yield _sse(
                {
                    "type": "error",
                    "payload": {"step": "personas", "message": str(exc)},
                }
            )
        for persona in personas:
            events_emitted += 1
            yield _sse({"type": "persona", "payload": persona})

        events_emitted += 1
        yield _sse(
            {
                "type": "done",
                "payload": {
                    "theme_count": len(themes),
                    "persona_count": len(personas),
                },
            }
        )
        await job_tracker.track_job(job_id, "done", events=events_emitted)
    except Exception as exc:  # noqa: BLE001
        await job_tracker.track_job(job_id, "error", error=str(exc))
        yield _sse({"type": "error", "payload": {"message": str(exc)}})


async def _generate_personas(
    sprint_id: str,
    themes: list[dict],
    focus: dict[str, Any],
    project_id: str | None = None,
) -> list[dict[str, Any]]:
    # Pull supporting signals for every theme so the model can ground evidence
    # in raw user voice, not just LLM-paraphrased theme descriptions.
    all_signal_ids: list[str] = []
    for t in themes:
        for sid in (t.get("signal_ids") or []):
            all_signal_ids.append(str(sid))
    signals = await _fetch_signals_for_themes(all_signal_ids, limit_per=8)

    # Theme summaries with frequency so the model knows which pains are loud.
    theme_payload = [
        {
            "name": t["name"],
            "description": t.get("description"),
            "frequency": t.get("frequency"),
            "severity_score": t.get("severity_score"),
        }
        for t in themes
    ]

    # Compact signal payload — verbatim text is critical for the grounding rule.
    signal_payload = [
        {
            "text": s["raw_text"],
            "source": s.get("source_type"),
            "severity": s.get("severity"),
            "sentiment": s.get("sentiment"),
        }
        for s in signals
    ]

    user_msg = json.dumps(
        {
            "sprint": {
                "name": focus.get("name") or "(unnamed)",
                "north_star": focus.get("north_star") or "(not set)",
                "okrs": focus.get("okrs") or [],
            },
            "themes": theme_payload,
            "signals": signal_payload,
            "instructions": (
                "Build 2-3 personas relevant to the sprint focus above. "
                "Frustrations and behaviors must come from the supplied signal text. "
                "Attach an evidence array of short verbatim quotes for each persona."
            ),
        },
        indent=2,
    )
    resp = await llm_service.call_llm(
        system_prompt=PERSONA_SYSTEM_PROMPT,
        user_message=user_msg,
        model="smart",
        tools=[PERSONA_TOOL],
        use_cache=True,
        # Tool_use overhead + 2-3 personas × 6-12 short strings each was hitting
        # the previous 1024 ceiling, returning a truncated/empty tool_use block
        # and silently producing zero personas. 4096 leaves comfortable room
        # for the new evidence array as well.
        max_tokens=8192,
        project_id=project_id,
    )
    raw_personas: list[dict] = []
    if resp.get("tool_calls"):
        data = resp["tool_calls"][0]["input"]
        if isinstance(data, dict):
            raw_personas = data.get("personas", []) or []

    if not raw_personas:
        # Surface this loudly instead of returning an empty list silently —
        # otherwise the UI sits in its placeholder state with no signal that
        # anything failed. The outer stream catches RuntimeError and emits an
        # `error` SSE event that the frontend already renders.
        stop = resp.get("stop_reason")
        raise RuntimeError(
            f"Persona generation returned no personas (stop_reason={stop!r}). "
            "Likely max_tokens truncation or model refused the tool_use."
        )

    persisted: list[dict] = []
    for p in raw_personas:
        pid = str(uuid.uuid4())
        # `evidence` is kept on the streamed payload but not persisted yet
        # (no schema column). Strip it before INSERT.
        evidence = p.get("evidence") or []
        async with engine.begin() as conn:
            await conn.execute(
                text(
                    """
                    INSERT INTO personas
                      (id, sprint_id, name, goals, frustrations, behaviors)
                    VALUES (:id, :sprint_id, :name, :goals, :frustrations, :behaviors)
                    """
                ),
                {
                    "id": pid,
                    "sprint_id": sprint_id,
                    "name": p.get("name", ""),
                    "goals": p.get("goals") or [],
                    "frustrations": p.get("frustrations") or [],
                    "behaviors": p.get("behaviors") or [],
                },
            )
        persisted.append(
            {
                "id": pid,
                "sprint_id": sprint_id,
                **p,
                "evidence": evidence,
            }
        )
    return persisted


# ---------------------------------------------------------------------------
# Read endpoints
# ---------------------------------------------------------------------------
@router.get("/sprints/{sprint_id}/themes")
async def list_themes(sprint_id: str):
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                """
                SELECT id, sprint_id, name, description, signal_ids, frequency,
                       severity_score, created_at
                FROM themes
                WHERE sprint_id = :sid
                ORDER BY (COALESCE(severity_score,0) * frequency) DESC
                """
            ),
            {"sid": sprint_id},
        )
        return [dict(r) for r in rows.mappings().all()]


@router.get("/sprints/{sprint_id}/themes/{theme_id}/signals")
async def theme_signals(sprint_id: str, theme_id: str):
    async with engine.connect() as conn:
        theme_row = await conn.execute(
            text(
                "SELECT signal_ids FROM themes "
                "WHERE id = :tid AND sprint_id = :sid"
            ),
            {"tid": theme_id, "sid": sprint_id},
        )
        row = theme_row.mappings().first()
        if not row:
            raise HTTPException(status_code=404, detail="Theme not found")
        signal_ids = list(row["signal_ids"] or [])
        if not signal_ids:
            return []
        rows = await conn.execute(
            text(
                """
                SELECT id, sprint_id, source_type, source_file, user_id_ref,
                       raw_text, sentiment, severity, tags, created_at
                FROM signals
                WHERE id = ANY(CAST(:ids AS uuid[]))
                """
            ),
            {"ids": [str(x) for x in signal_ids]},
        )
        return [dict(r) for r in rows.mappings().all()]


@router.get("/sprints/{sprint_id}/personas")
async def list_personas(sprint_id: str):
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                """
                SELECT id, sprint_id, name, goals, frustrations, behaviors, created_at
                FROM personas
                WHERE sprint_id = :sid
                ORDER BY created_at ASC
                """
            ),
            {"sid": sprint_id},
        )
        return [dict(r) for r in rows.mappings().all()]
