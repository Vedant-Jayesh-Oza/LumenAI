"""M7 — Ticket generator.

Streams sprint-ready tickets for a feature. Each sprint runs as its own
LLM call so columns populate progressively and one sprint's failure
never wipes the others.

Steps:
  1. Fetch feature + PRD artifact + theme + supporting signals + project/user.
  2. Wipe prior tickets (whole feature, or one sprint when retrying).
  3. Load the user's editable M7 prompt (Settings table) → fall back to file.
  4. Fan out per-sprint: 3 parallel Claude calls, each emitting that
     sprint's 3-5 tickets via `emit_tickets`.
  5. Validate each sprint's batch (dedup, dep cleanup, cycle break, signal
     id allow-list), persist atomically, then yield one SSE `ticket` event
     per row plus a `sprint_done` marker. On failure: `sprint_error` so
     the UI can show a per-column retry.
"""
from __future__ import annotations

import asyncio
import json
import uuid
from pathlib import Path
from typing import AsyncGenerator

from sqlalchemy import text

from app.database import engine
from app.services import llm as llm_service

PROMPT_FALLBACK_PATH = (
    Path(__file__).resolve().parent.parent / "prompts" / "m7_tickets.txt"
)

VALID_SPRINTS = ("sprint_1", "sprint_2", "sprint_3")
VALID_SIZES = ("XS", "S", "M", "L", "XL")

EMIT_TICKETS_TOOL = {
    "name": "emit_tickets",
    "description": (
        "Emit 3-5 sprint-ready tickets for ONE sprint in a single call. "
        "The `tickets` array must contain every ticket needed to ship the "
        "scope assigned to this sprint, sequentially T-01 → T-NN."
    ),
    "input_schema": {
        "type": "object",
        "properties": {
            "tickets": {
                "type": "array",
                "minItems": 3,
                "description": "Tickets for this sprint (target 3-5).",
                "items": {
                    "type": "object",
                    "properties": {
                        "ticket_id": {
                            "type": "string",
                            "description": "Sequential id, format T-01, T-02, ...",
                        },
                        "title": {
                            "type": "string",
                            "description": "Starts with an action verb.",
                        },
                        "description": {"type": "string"},
                        "acceptance_criteria": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Given/When/Then statements.",
                        },
                        "size": {
                            "type": "string",
                            "enum": list(VALID_SIZES),
                        },
                        "size_reasoning": {"type": "string"},
                        "dependencies": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "T-XX ids of prerequisite tickets.",
                        },
                        "sprint_group": {
                            "type": "string",
                            "enum": list(VALID_SPRINTS),
                        },
                        "order_index": {"type": "integer"},
                        "risk_flag": {
                            "type": ["string", "null"],
                            "description": (
                                "Short note when the ticket touches auth, "
                                "external APIs, or undefined design. null otherwise."
                            ),
                        },
                        "source_quote_ids": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "UUIDs of supporting signals from the theme.",
                        },
                    },
                    "required": [
                        "ticket_id",
                        "title",
                        "description",
                        "acceptance_criteria",
                        "size",
                        "size_reasoning",
                        "dependencies",
                        "sprint_group",
                        "order_index",
                    ],
                },
            },
        },
        "required": ["tickets"],
    },
}


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event, default=str)}\n\n"


# ---------------------------------------------------------------------------
# Context fetch
# ---------------------------------------------------------------------------
async def _fetch_context(feature_id: str) -> dict:
    """Pull feature + PRD + theme signals + owning project/user in one go."""
    async with engine.connect() as conn:
        feat_row = await conn.execute(
            text(
                "SELECT f.id::text AS id, f.sprint_id::text AS sprint_id, "
                "f.theme_id::text AS theme_id, f.name, f.description, "
                "f.rice_score, f.okr_alignment, f.okr_explanation, "
                "f.roadmap_slot, f.moscow, "
                "p.id::text AS project_id, pr.user_id::text AS user_id "
                "FROM features f "
                "JOIN sprints s ON s.id = f.sprint_id "
                "JOIN projects p ON p.id = s.project_id "
                "JOIN products pr ON pr.id = p.product_id "
                "WHERE f.id = :fid"
            ),
            {"fid": feature_id},
        )
        feat = feat_row.mappings().first()
        if not feat:
            raise ValueError(f"Feature {feature_id} not found")
        feature = dict(feat)

        art_row = await conn.execute(
            text(
                "SELECT id::text AS id, content_md, content_json "
                "FROM artifacts WHERE feature_id = :fid AND type = 'prd' "
                "ORDER BY created_at DESC LIMIT 1"
            ),
            {"fid": feature_id},
        )
        artifact = art_row.mappings().first()
        artifact = dict(artifact) if artifact else None

        theme = None
        signals: list[dict] = []
        if feature.get("theme_id"):
            t_row = await conn.execute(
                text(
                    "SELECT id::text AS id, name, description, signal_ids "
                    "FROM themes WHERE id = :tid"
                ),
                {"tid": feature["theme_id"]},
            )
            t = t_row.mappings().first()
            if t:
                theme = dict(t)
                ids = [str(s) for s in (theme.get("signal_ids") or [])]
                if ids:
                    s_rows = await conn.execute(
                        text(
                            "SELECT id::text AS id, raw_text, source_type "
                            "FROM signals "
                            "WHERE id = ANY(CAST(:ids AS uuid[])) LIMIT 20"
                        ),
                        {"ids": ids},
                    )
                    signals = [dict(r) for r in s_rows.mappings().all()]

    return {
        "feature": feature,
        "artifact": artifact,
        "theme": theme,
        "signals": signals,
    }


async def _load_prompt(user_id: str) -> str:
    """Prefer the user's edited M7 prompt; fall back to the seed file."""
    async with engine.connect() as conn:
        row = await conn.execute(
            text(
                "SELECT system_prompt FROM prompts "
                "WHERE user_id = :uid AND module = 'm7_tickets'"
            ),
            {"uid": user_id},
        )
        r = row.first()
        if r and r[0]:
            return r[0]
    return PROMPT_FALLBACK_PATH.read_text(encoding="utf-8")


async def _wipe_existing_tickets(
    feature_id: str, sprint_group: str | None = None
) -> int:
    """Delete tickets for a feature; scope to one sprint when retrying."""
    async with engine.begin() as conn:
        if sprint_group:
            result = await conn.execute(
                text(
                    "DELETE FROM tickets "
                    "WHERE feature_id = :fid AND sprint_group = :sg"
                ),
                {"fid": feature_id, "sg": sprint_group},
            )
        else:
            result = await conn.execute(
                text("DELETE FROM tickets WHERE feature_id = :fid"),
                {"fid": feature_id},
            )
    return result.rowcount or 0


# ---------------------------------------------------------------------------
# Validation helpers
# ---------------------------------------------------------------------------
def _valid_uuid(s: str) -> bool:
    try:
        uuid.UUID(str(s))
        return True
    except (ValueError, AttributeError, TypeError):
        return False


def _break_cycles(
    raw: list[dict], id_to_index: dict[str, int]
) -> list[dict]:
    """DFS-based cycle detection. Drop edges that close a cycle.

    We mutate each ticket's `dependencies` list in place. Whichever back-edge
    we encounter first gets removed — fast, deterministic, good enough for
    a hackathon-grade safety net.
    """
    WHITE, GRAY, BLACK = 0, 1, 2
    color = [WHITE] * len(raw)

    def dfs(i: int) -> None:
        color[i] = GRAY
        kept: list[str] = []
        for dep in raw[i].get("dependencies", []):
            j = id_to_index.get(dep)
            if j is None:
                continue
            if color[j] == GRAY:
                # back-edge -> drop it
                continue
            if color[j] == WHITE:
                dfs(j)
            kept.append(dep)
        raw[i]["dependencies"] = kept
        color[i] = BLACK

    for i in range(len(raw)):
        if color[i] == WHITE:
            dfs(i)
    return raw


def _validate_and_resolve(
    raw_tickets: list[dict],
    feature_id: str,
    valid_signal_ids: set[str],
) -> list[dict]:
    """Normalize raw tool-call payloads into ready-to-insert ticket rows.

    Returns rows shaped for INSERT, with `dependencies` as a list of UUID
    strings (resolved from T-XX) and a stable T-XX → UUID mapping recorded
    on each row's `_ticket_id` for downstream rendering.
    """
    seen: set[str] = set()
    deduped: list[dict] = []
    for t in raw_tickets:
        tid = (t.get("ticket_id") or "").strip().upper()
        if not tid or tid in seen:
            continue
        seen.add(tid)
        deduped.append(t)

    id_to_index = {t["ticket_id"].upper(): i for i, t in enumerate(deduped)}

    for t in deduped:
        deps = t.get("dependencies") or []
        cleaned = []
        for d in deps:
            d = (d or "").strip().upper()
            if not d or d == t["ticket_id"].upper():
                continue
            if d in id_to_index:
                cleaned.append(d)
        t["dependencies"] = cleaned

    deduped = _break_cycles(deduped, id_to_index)

    id_to_uuid = {t["ticket_id"].upper(): str(uuid.uuid4()) for t in deduped}

    rows: list[dict] = []
    for t in deduped:
        size = (t.get("size") or "M").upper()
        if size not in VALID_SIZES:
            size = "M"
        sprint = t.get("sprint_group") or "sprint_1"
        if sprint not in VALID_SPRINTS:
            sprint = "sprint_1"
        sq_raw = t.get("source_quote_ids") or []
        sq_clean = [
            sid for sid in sq_raw
            if _valid_uuid(sid) and str(sid) in valid_signal_ids
        ]
        rows.append(
            {
                "id": id_to_uuid[t["ticket_id"].upper()],
                "feature_id": feature_id,
                "ticket_id_str": t["ticket_id"].upper(),
                "title": (t.get("title") or "").strip()[:300] or "Untitled",
                "description": (t.get("description") or "").strip(),
                "acceptance_criteria": [
                    str(a) for a in (t.get("acceptance_criteria") or [])
                ],
                "size": size,
                "size_reasoning": t.get("size_reasoning"),
                "dependencies": [
                    id_to_uuid[d] for d in t["dependencies"]
                ],
                "risk_flag": t.get("risk_flag"),
                "source_quote_ids": sq_clean,
                "sprint_group": sprint,
                "order_index": int(t.get("order_index") or 0),
            }
        )

    rows.sort(key=lambda r: (r["sprint_group"], r["order_index"]))
    return rows


async def _persist(rows: list[dict]) -> None:
    if not rows:
        return
    async with engine.begin() as conn:
        for r in rows:
            await conn.execute(
                text(
                    "INSERT INTO tickets (id, feature_id, title, description, "
                    "acceptance_criteria, size, size_reasoning, dependencies, "
                    "risk_flag, source_quote_ids, sprint_group, order_index) "
                    "VALUES (:id, :fid, :title, :description, "
                    "CAST(:ac AS text[]), :size, :size_reasoning, "
                    "CAST(:deps AS uuid[]), :risk_flag, "
                    "CAST(:sq AS uuid[]), :sprint_group, :order_index)"
                ),
                {
                    "id": r["id"],
                    "fid": r["feature_id"],
                    "title": r["title"],
                    "description": r["description"],
                    "ac": r["acceptance_criteria"],
                    "size": r["size"],
                    "size_reasoning": r["size_reasoning"],
                    "deps": r["dependencies"],
                    "risk_flag": r["risk_flag"],
                    "sq": r["source_quote_ids"],
                    "sprint_group": r["sprint_group"],
                    "order_index": r["order_index"],
                },
            )


# ---------------------------------------------------------------------------
# Per-sprint LLM call
# ---------------------------------------------------------------------------
SPRINT_DEFINITIONS = {
    "sprint_1": {
        "label": "Sprint 1 — Foundation",
        "intent": (
            "DB schema, migrations, foundational config (feature flags, "
            "remote config), core service scaffolding, and any infrastructure "
            "every later ticket depends on. These are the gating prerequisites."
        ),
    },
    "sprint_2": {
        "label": "Sprint 2 — Core flows & UX",
        "intent": (
            "The primary user-facing flows and the API/service work that "
            "makes them function end-to-end. Assume Sprint 1's foundation "
            "(DB, config, scaffolding) is already shipped."
        ),
    },
    "sprint_3": {
        "label": "Sprint 3 — Polish, instrumentation & rollout",
        "intent": (
            "Edge-case handling, error states, analytics/instrumentation, "
            "experimentation guardrails, accessibility polish, and rollout "
            "tasks. Assume Sprints 1-2 are shipped."
        ),
    },
}


async def _generate_one_sprint(
    sprint_group: str,
    ctx: dict,
    system_prompt: str,
    project_id: str | None,
) -> list[dict]:
    """Single Anthropic call producing this sprint's tickets.

    Returns validated, ready-to-insert rows. Cross-sprint dependencies are
    expressed implicitly by sprint ordering (Sprint 2 work assumes Sprint 1
    is shipped); intra-sprint deps are resolved to UUIDs here.
    """
    feature = ctx["feature"]
    artifact = ctx["artifact"]
    sprint_def = SPRINT_DEFINITIONS[sprint_group]

    user_message = json.dumps(
        {
            "feature": {
                "id": feature["id"],
                "name": feature["name"],
                "description": feature["description"],
                "rice_score": feature["rice_score"],
                "roadmap_slot": feature["roadmap_slot"],
                "moscow": feature["moscow"],
                "okr_alignment": feature["okr_alignment"],
                "okr_explanation": feature["okr_explanation"],
            },
            "prd_markdown": artifact.get("content_md") or "",
            "theme": ctx["theme"],
            "supporting_signals": [
                {
                    "signal_id": s["id"],
                    "text": s["raw_text"],
                    "source": s["source_type"],
                }
                for s in ctx["signals"]
            ],
            "target_sprint": {
                "sprint_group": sprint_group,
                "label": sprint_def["label"],
                "intent": sprint_def["intent"],
            },
            "instructions": (
                f"Produce 3-5 tickets ONLY for {sprint_def['label']}. "
                f"Scope: {sprint_def['intent']} "
                "Call the emit_tickets tool ONCE with all tickets in the "
                "`tickets` array. Use sequential IDs T-01 → T-NN within this "
                f"sprint. Set every ticket's `sprint_group` to '{sprint_group}'. "
                "Within this sprint, verify dependency direction: any ticket "
                "in this batch that gates other tickets in this batch must "
                "appear in those downstream tickets' `dependencies`. Do NOT "
                "reference tickets from other sprints — assume earlier "
                "sprints are shipped. Only attach a signal_id from "
                "supporting_signals as a source_quote_id when that signal's "
                "content is semantically and directly relevant to the "
                "ticket's problem or solution; leave the array empty otherwise."
            ),
        },
        default=str,
        indent=2,
    )

    last_exc: Exception | None = None
    resp = None
    for attempt in range(2):
        try:
            resp = await llm_service.call_llm(
                system_prompt=system_prompt,
                user_message=user_message,
                model="smart",
                tools=[EMIT_TICKETS_TOOL],
                use_cache=(attempt == 0),
                max_tokens=8192,
                project_id=project_id,
                force_single_tool=True,
            )
            last_exc = None
            break
        except Exception as exc:  # noqa: BLE001
            last_exc = exc
            continue
    if last_exc is not None or resp is None:
        raise RuntimeError(
            f"LLM call failed for {sprint_group}: {last_exc}"
        ) from last_exc

    raw_tickets: list[dict] = []
    for call in resp.get("tool_calls") or []:
        if call.get("tool_name") != EMIT_TICKETS_TOOL["name"]:
            continue
        payload = call.get("input") or {}
        if isinstance(payload, dict):
            for t in payload.get("tickets") or []:
                if isinstance(t, dict) and t.get("ticket_id"):
                    # Force the sprint label — the LLM occasionally wanders.
                    t["sprint_group"] = sprint_group
                    raw_tickets.append(t)

    if not raw_tickets:
        raise RuntimeError(f"LLM returned no tickets for {sprint_group}")

    valid_signal_ids = {s["id"] for s in ctx["signals"]}
    rows = _validate_and_resolve(
        raw_tickets, feature["id"], valid_signal_ids
    )
    return rows


def _ticket_event_payload(r: dict) -> dict:
    return {
        "id": r["id"],
        "feature_id": r["feature_id"],
        "ticket_id": r["ticket_id_str"],
        "title": r["title"],
        "description": r["description"],
        "acceptance_criteria": r["acceptance_criteria"],
        "size": r["size"],
        "size_reasoning": r["size_reasoning"],
        "dependencies": r["dependencies"],
        "risk_flag": r["risk_flag"],
        "source_quote_ids": r["source_quote_ids"],
        "sprint_group": r["sprint_group"],
        "order_index": r["order_index"],
    }


# ---------------------------------------------------------------------------
# Streaming entrypoint
# ---------------------------------------------------------------------------
async def generate_tickets(
    feature_id: str,
    sprints: list[str] | None = None,
) -> AsyncGenerator[str, None]:
    """Stream ticket generation. When `sprints` is None, regenerate all 3
    sprints in parallel. When set, regenerate just those sprints (used for
    per-column retry from the handoff UI)."""
    target_sprints = list(sprints) if sprints else list(VALID_SPRINTS)
    target_sprints = [s for s in target_sprints if s in VALID_SPRINTS]
    if not target_sprints:
        yield _sse(
            {"type": "error", "payload": {"message": "No valid sprints requested"}}
        )
        return

    try:
        ctx = await _fetch_context(feature_id)
    except ValueError as exc:
        yield _sse({"type": "error", "payload": {"message": str(exc)}})
        return
    except Exception as exc:  # noqa: BLE001
        yield _sse({"type": "error", "payload": {"message": str(exc)}})
        return

    feature = ctx["feature"]
    project_id = feature.get("project_id")
    user_id = feature.get("user_id")
    artifact = ctx["artifact"]

    yield _sse(
        {
            "type": "feature",
            "payload": {
                "id": feature["id"],
                "name": feature["name"],
                "sprints": target_sprints,
            },
        }
    )

    if not artifact or not (artifact.get("content_md") or "").strip():
        yield _sse(
            {
                "type": "error",
                "payload": {
                    "message": (
                        "No PRD artifact found for this feature. "
                        "Generate the PRD before generating tickets."
                    )
                },
            }
        )
        return

    # Wipe only the sprints we're about to regenerate so an in-flight
    # full regen doesn't nuke a sprint that just succeeded a moment ago.
    yield _sse({"type": "progress", "payload": {"step": "wiping"}})
    deleted_total = 0
    for sg in target_sprints:
        deleted_total += await _wipe_existing_tickets(feature_id, sg)
    if deleted_total:
        yield _sse(
            {"type": "progress", "payload": {"step": "wiped", "count": deleted_total}}
        )

    yield _sse({"type": "progress", "payload": {"step": "loading_prompt"}})
    try:
        system_prompt = await _load_prompt(user_id) if user_id else \
            PROMPT_FALLBACK_PATH.read_text(encoding="utf-8")
    except Exception as exc:  # noqa: BLE001
        yield _sse({"type": "error", "payload": {"message": str(exc)}})
        return

    # Mark each requested sprint as in-flight up front so the UI can show
    # all 3 columns spinning before the first LLM round-trip returns.
    for sg in target_sprints:
        yield _sse(
            {
                "type": "sprint_started",
                "payload": {
                    "sprint_group": sg,
                    "label": SPRINT_DEFINITIONS[sg]["label"],
                },
            }
        )

    # Fan out: one task per sprint. We don't use stream_as_completed here
    # because we want to interleave persistence with event emission inside
    # this generator (the helper expects pure event-returning workers).
    sem = asyncio.Semaphore(3)

    async def _run_sprint(sg: str) -> tuple[str, list[dict] | None, str | None]:
        async with sem:
            try:
                rows = await _generate_one_sprint(
                    sg, ctx, system_prompt, project_id
                )
                await _persist(rows)
                return sg, rows, None
            except Exception as exc:  # noqa: BLE001
                return sg, None, str(exc)

    tasks = [asyncio.create_task(_run_sprint(sg)) for sg in target_sprints]
    completed_sprints: list[str] = []
    total_tickets = 0
    try:
        for fut in asyncio.as_completed(tasks):
            sg, rows, err = await fut
            if err is not None or rows is None:
                yield _sse(
                    {
                        "type": "sprint_error",
                        "payload": {"sprint_group": sg, "message": err or "unknown"},
                    }
                )
                continue
            for r in rows:
                yield _sse(
                    {"type": "ticket", "payload": _ticket_event_payload(r)}
                )
            completed_sprints.append(sg)
            total_tickets += len(rows)
            yield _sse(
                {
                    "type": "sprint_done",
                    "payload": {
                        "sprint_group": sg,
                        "ticket_count": len(rows),
                    },
                }
            )
    except BaseException:
        for t in tasks:
            if not t.done():
                t.cancel()
        raise

    yield _sse(
        {
            "type": "done",
            "payload": {
                "feature_id": feature_id,
                "ticket_count": total_tickets,
                "sprints_completed": completed_sprints,
            },
        }
    )
