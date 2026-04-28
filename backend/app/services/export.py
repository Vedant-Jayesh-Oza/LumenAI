"""M7 — Ticket export service (Markdown / MCP JSON / Linear CSV / Jira XML).

One public coroutine `export_tickets(feature_id, fmt)`:
  1. Fetch feature + latest PRD artifact + all tickets + supporting signals.
  2. Synthesize human-readable T-XX ids (sequential by sprint+order). The
     DB stores dependencies as UUIDs; exports need T-XX strings.
  3. Dispatch to a per-format renderer.
  4. Upload to Supabase Storage (lumen-exports). Return the public URL.

Renderers are pure functions over the same shape so adding a 5th format
later means: add a renderer + register it in RENDERERS.
"""
from __future__ import annotations

import csv
import io
import json
from datetime import datetime
from typing import Any, Callable
from xml.sax.saxutils import escape as xml_escape

from sqlalchemy import text

from app.database import engine
from app.services import storage as storage_service

VALID_FORMATS = ("markdown", "mcp_json", "linear_csv", "jira_xml")

PRD_CONTEXT_MAX_CHARS = 1500
SIZE_TO_LINEAR_PRIORITY = {
    "XS": "Low",
    "S": "Low",
    "M": "Medium",
    "L": "High",
    "XL": "High",
}


# ---------------------------------------------------------------------------
# Data fetch
# ---------------------------------------------------------------------------
async def _fetch_export_context(feature_id: str) -> dict[str, Any]:
    async with engine.connect() as conn:
        feat_row = await conn.execute(
            text(
                "SELECT id::text AS id, name, description, "
                "rice_score, roadmap_slot, moscow "
                "FROM features WHERE id = :fid"
            ),
            {"fid": feature_id},
        )
        feature = feat_row.mappings().first()
        if not feature:
            raise ValueError(f"Feature {feature_id} not found")
        feature = dict(feature)

        art_row = await conn.execute(
            text(
                "SELECT content_md FROM artifacts "
                "WHERE feature_id = :fid AND type = 'prd' "
                "ORDER BY created_at DESC LIMIT 1"
            ),
            {"fid": feature_id},
        )
        art = art_row.first()
        prd_md = (art[0] if art else "") or ""

        t_rows = await conn.execute(
            text(
                "SELECT id::text AS id, title, description, "
                "acceptance_criteria, size, size_reasoning, "
                "ARRAY(SELECT d::text FROM unnest(dependencies) d) "
                "  AS dependencies, "
                "risk_flag, "
                "ARRAY(SELECT s::text FROM unnest(source_quote_ids) s) "
                "  AS source_quote_ids, "
                "sprint_group, order_index, created_at "
                "FROM tickets WHERE feature_id = :fid "
                "ORDER BY sprint_group ASC, order_index ASC, created_at ASC"
            ),
            {"fid": feature_id},
        )
        tickets = [dict(r) for r in t_rows.mappings().all()]
        if not tickets:
            raise ValueError(
                "No tickets found. Generate tickets before exporting."
            )

        all_signal_ids: set[str] = set()
        for t in tickets:
            for sid in t.get("source_quote_ids") or []:
                all_signal_ids.add(sid)

        signals_map: dict[str, dict] = {}
        if all_signal_ids:
            s_rows = await conn.execute(
                text(
                    "SELECT id::text AS id, raw_text, source_type, source_file "
                    "FROM signals WHERE id = ANY(CAST(:ids AS uuid[]))"
                ),
                {"ids": list(all_signal_ids)},
            )
            for r in s_rows.mappings().all():
                signals_map[r["id"]] = dict(r)

    return {
        "feature": feature,
        "prd_md": prd_md,
        "tickets": tickets,
        "signals_map": signals_map,
    }


def _build_ticket_id_map(tickets: list[dict]) -> dict[str, str]:
    """UUID -> T-XX, sequential in the same order tickets are listed."""
    return {t["id"]: f"T-{i + 1:02d}" for i, t in enumerate(tickets)}


def _build_prd_context(feature: dict, prd_md: str) -> str:
    """Compact PRD blurb attached to every ticket so Cursor has enough
    context without us having to re-prompt the LLM per ticket."""
    parts = [f"Feature: {feature.get('name', '')}"]
    desc = (feature.get("description") or "").strip()
    if desc:
        parts.append(desc)
    if prd_md:
        excerpt = prd_md.strip()
        if len(excerpt) > PRD_CONTEXT_MAX_CHARS:
            excerpt = excerpt[:PRD_CONTEXT_MAX_CHARS].rstrip() + "…"
        parts.append("PRD excerpt:\n" + excerpt)
    return "\n\n".join(parts)


def _resolve_source_quotes(
    ticket: dict, signals_map: dict[str, dict]
) -> list[dict]:
    quotes = []
    for sid in ticket.get("source_quote_ids") or []:
        sig = signals_map.get(sid)
        if not sig:
            continue
        quotes.append(
            {
                "text": sig.get("raw_text", ""),
                "source": sig.get("source_type") or "unknown",
                "signal_id": sid,
            }
        )
    return quotes


# ---------------------------------------------------------------------------
# Renderers — return (bytes, content_type, file_extension)
# ---------------------------------------------------------------------------
def _render_markdown(
    feature: dict,
    tickets: list[dict],
    uuid_to_tid: dict[str, str],
    prd_context: str,
    signals_map: dict[str, dict],
) -> tuple[bytes, str, str]:
    lines: list[str] = []
    lines.append(f"# Tickets — {feature.get('name', '')}")
    lines.append("")
    lines.append(f"_Generated {datetime.utcnow().isoformat()}Z_")
    lines.append("")

    grouped: dict[str, list[dict]] = {}
    for t in tickets:
        grouped.setdefault(t.get("sprint_group") or "sprint_1", []).append(t)

    for sprint in sorted(grouped.keys()):
        pretty = sprint.replace("_", " ").title()
        lines.append(f"## {pretty}")
        lines.append("")
        for t in grouped[sprint]:
            tid = uuid_to_tid[t["id"]]
            lines.append(f"### {tid}: {t.get('title', '')}")
            deps = [uuid_to_tid.get(d, d) for d in t.get("dependencies") or []]
            risk = t.get("risk_flag") or "None"
            size = t.get("size", "M")
            sizing = t.get("size_reasoning") or ""
            lines.append(
                f"**Size:** {size} · **Sprint:** {sprint} · "
                f"**Dependencies:** {', '.join(deps) if deps else 'None'} · "
                f"**Risk:** {risk}"
            )
            lines.append("")
            lines.append("#### Description")
            lines.append((t.get("description") or "").strip())
            lines.append("")
            lines.append("#### Acceptance Criteria")
            for crit in t.get("acceptance_criteria") or []:
                lines.append(f"- {crit}")
            lines.append("")
            if sizing:
                lines.append(f"_Sizing: {sizing}_")
                lines.append("")
            quotes = _resolve_source_quotes(t, signals_map)
            if quotes:
                lines.append("#### Source signals")
                for q in quotes:
                    lines.append(
                        f"- \"{q['text']}\" — {q['source']} "
                        f"({q['signal_id']})"
                    )
                lines.append("")

    body = "\n".join(lines).encode("utf-8")
    return body, "text/markdown; charset=utf-8", "md"


def _render_mcp_json(
    feature: dict,
    tickets: list[dict],
    uuid_to_tid: dict[str, str],
    prd_context: str,
    signals_map: dict[str, dict],
) -> tuple[bytes, str, str]:
    items = []
    for t in tickets:
        items.append(
            {
                "ticket_id": uuid_to_tid[t["id"]],
                "title": t.get("title", ""),
                "description": t.get("description") or "",
                "acceptance_criteria": list(
                    t.get("acceptance_criteria") or []
                ),
                "size": t.get("size", "M"),
                "size_reasoning": t.get("size_reasoning") or "",
                "dependencies": [
                    uuid_to_tid.get(d, d)
                    for d in t.get("dependencies") or []
                ],
                "sprint_group": t.get("sprint_group") or "sprint_1",
                "order_index": int(t.get("order_index") or 0),
                "risk_flag": t.get("risk_flag"),
                "prd_context": prd_context,
                "source_quotes": _resolve_source_quotes(t, signals_map),
            }
        )
    body = json.dumps(items, indent=2, ensure_ascii=False).encode("utf-8")
    return body, "application/json; charset=utf-8", "json"


def _render_linear_csv(
    feature: dict,
    tickets: list[dict],
    uuid_to_tid: dict[str, str],
    prd_context: str,
    signals_map: dict[str, dict],
) -> tuple[bytes, str, str]:
    buf = io.StringIO()
    writer = csv.writer(buf, quoting=csv.QUOTE_ALL)
    writer.writerow(["id", "title", "description", "status", "estimate", "priority"])
    for t in tickets:
        size = t.get("size", "M")
        priority = (
            "High" if t.get("risk_flag") else SIZE_TO_LINEAR_PRIORITY.get(size, "Medium")
        )
        ac = t.get("acceptance_criteria") or []
        body_md = (t.get("description") or "").strip()
        if ac:
            body_md += "\n\nAcceptance criteria:\n" + "\n".join(f"- {a}" for a in ac)
        writer.writerow(
            [
                uuid_to_tid[t["id"]],
                t.get("title", ""),
                body_md,
                "Todo",
                size,
                priority,
            ]
        )
    return buf.getvalue().encode("utf-8"), "text/csv; charset=utf-8", "csv"


def _render_jira_xml(
    feature: dict,
    tickets: list[dict],
    uuid_to_tid: dict[str, str],
    prd_context: str,
    signals_map: dict[str, dict],
) -> tuple[bytes, str, str]:
    parts: list[str] = ['<?xml version="1.0" encoding="UTF-8"?>',
                        '<rss version="0.92">', "  <channel>"]
    for t in tickets:
        tid = uuid_to_tid[t["id"]]
        size = t.get("size", "M")
        priority = (
            "High" if t.get("risk_flag") else SIZE_TO_LINEAR_PRIORITY.get(size, "Medium")
        )
        ac = t.get("acceptance_criteria") or []
        body_md = (t.get("description") or "").strip()
        if ac:
            body_md += "\n\nAcceptance criteria:\n" + "\n".join(f"- {a}" for a in ac)
        deps = [uuid_to_tid.get(d, d) for d in t.get("dependencies") or []]
        if deps:
            body_md += "\n\nDepends on: " + ", ".join(deps)
        parts.extend(
            [
                "    <item>",
                f"      <title>{xml_escape(tid + ': ' + (t.get('title') or ''))}</title>",
                f"      <description>{xml_escape(body_md)}</description>",
                "      <type>Task</type>",
                f"      <priority>{xml_escape(priority)}</priority>",
                "      <status>To Do</status>",
                "    </item>",
            ]
        )
    parts.extend(["  </channel>", "</rss>"])
    return ("\n".join(parts) + "\n").encode("utf-8"), "application/xml; charset=utf-8", "xml"


RENDERERS: dict[str, Callable[..., tuple[bytes, str, str]]] = {
    "markdown": _render_markdown,
    "mcp_json": _render_mcp_json,
    "linear_csv": _render_linear_csv,
    "jira_xml": _render_jira_xml,
}


# ---------------------------------------------------------------------------
# Public entrypoint
# ---------------------------------------------------------------------------
async def export_tickets(feature_id: str, fmt: str) -> str:
    """Render tickets into `fmt`, upload to lumen-exports, return public URL."""
    if fmt not in VALID_FORMATS:
        raise ValueError(
            f"Invalid format '{fmt}'. Must be one of: {', '.join(VALID_FORMATS)}"
        )

    ctx = await _fetch_export_context(feature_id)
    feature = ctx["feature"]
    tickets = ctx["tickets"]
    signals_map = ctx["signals_map"]

    uuid_to_tid = _build_ticket_id_map(tickets)
    prd_context = _build_prd_context(feature, ctx["prd_md"])

    body, content_type, ext = RENDERERS[fmt](
        feature, tickets, uuid_to_tid, prd_context, signals_map
    )

    path = f"tickets/{feature_id}.{ext}"
    url = await storage_service.upload_file(
        bucket="lumen-exports",
        path=path,
        file_bytes=body,
        content_type=content_type,
    )
    return url
