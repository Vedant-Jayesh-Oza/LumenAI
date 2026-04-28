"""M1 — Signal ingestion endpoints."""
from __future__ import annotations

import asyncio
import csv
import io
import json
import os
import re
import tempfile
import uuid
from pathlib import Path
from typing import Any
from uuid import UUID

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from sqlalchemy import text

from app.database import engine
from app.services import llm as llm_service
from app.services import embeddings as embed_service
from app.vector_store import upsert_signal_embedding

router = APIRouter(tags=["ingest"])

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "m1_tagging.txt"

TAG_TOOL = {
    "name": "tag_signal",
    "description": "Return structured metadata for a single user-feedback signal.",
    "input_schema": {
        "type": "object",
        "properties": {
            "sentiment": {"type": "string", "enum": ["positive", "negative", "neutral"]},
            "severity": {"type": "string", "enum": ["high", "medium", "low"]},
            "tags": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 8},
            "cleaned_text": {"type": "string"},
        },
        "required": ["sentiment", "severity", "tags", "cleaned_text"],
    },
}

ALLOWED_TEXT_EXT = {".txt", ".pdf", ".docx", ".csv"}


def _load_prompt() -> str:
    return PROMPT_PATH.read_text(encoding="utf-8")


# ---------------------------------------------------------------------------
# Tagging + DB helpers
# ---------------------------------------------------------------------------
async def _tag_signal(raw_text: str, project_id: str | None = None) -> dict:
    """Run M1 tagging via the fast LLM, returning canonical tag metadata."""
    raw_text = raw_text.strip()
    if not raw_text:
        return {}
    resp = await llm_service.call_llm(
        system_prompt=_load_prompt(),
        user_message=f"Signal:\n{raw_text}",
        model="fast",
        tools=[TAG_TOOL],
        use_cache=True,
        max_tokens=512,
        project_id=project_id,
    )
    if resp.get("tool_calls"):
        return resp["tool_calls"][0]["input"]
    try:
        return json.loads(resp.get("text", "{}"))
    except json.JSONDecodeError:
        return {}


async def _persist_signal(
    sprint_id: UUID | str,
    raw_text: str,
    source_type: str,
    source_file: str | None,
    user_id_ref: str | None,
    tag_data: dict,
) -> str | None:
    cleaned = (tag_data.get("cleaned_text") or raw_text).strip()
    if not cleaned:
        return None
    sid = str(uuid.uuid4())
    async with engine.begin() as conn:
        await conn.execute(
            text(
                """
                INSERT INTO signals
                  (id, sprint_id, source_type, source_file, user_id_ref,
                   raw_text, sentiment, severity, tags)
                VALUES
                  (:id, :sprint_id, :source_type, :source_file, :user_id_ref,
                   :raw_text, :sentiment, :severity, :tags)
                """
            ),
            {
                "id": sid,
                "sprint_id": str(sprint_id),
                "source_type": source_type,
                "source_file": source_file,
                "user_id_ref": user_id_ref,
                "raw_text": cleaned,
                "sentiment": tag_data.get("sentiment"),
                "severity": tag_data.get("severity"),
                "tags": tag_data.get("tags") or [],
            },
        )
    return sid


async def _ingest_one(
    sprint_id: str,
    raw_text: str,
    source_type: str,
    source_file: str | None = None,
    user_id_ref: str | None = None,
    project_id: str | None = None,
) -> str | None:
    raw_text = raw_text.strip()
    if not raw_text:
        return None
    tag_data = await _tag_signal(raw_text, project_id=project_id)
    if not tag_data:
        # Don't silently drop — keep the signal with a low-confidence default tag
        # so PMs can still see/triage it instead of losing the row.
        print(f"[ingest] tagging fallback for source={source_type} len={len(raw_text)}")
        tag_data = {
            "sentiment": "neutral",
            "severity": "low",
            "tags": ["untagged"],
            "cleaned_text": raw_text,
        }
    sid = await _persist_signal(
        sprint_id, raw_text, source_type, source_file, user_id_ref, tag_data
    )
    if sid is None:
        return None
    try:
        emb = await embed_service.generate_embedding(tag_data.get("cleaned_text") or raw_text)
        await upsert_signal_embedding(sid, emb)
    except Exception as exc:  # noqa: BLE001
        print(f"[ingest] embedding failed for {sid}: {exc!r}")
    return sid


async def _resolve_project_id(sprint_id: str) -> str | None:
    """Look up the parent project for context injection."""
    try:
        async with engine.connect() as conn:
            result = await conn.execute(
                text("SELECT project_id::text FROM sprints WHERE id = :sid"),
                {"sid": sprint_id},
            )
            return result.scalar_one_or_none()
    except Exception:
        return None


async def _ingest_batch(sprint_id: str, items: list[dict]) -> int:
    project_id = await _resolve_project_id(sprint_id)
    sem = asyncio.Semaphore(8)

    async def _worker(item: dict) -> str | None:
        async with sem:
            return await _ingest_one(
                sprint_id,
                item["raw_text"],
                item["source_type"],
                item.get("source_file"),
                item.get("user_id_ref"),
                project_id=project_id,
            )

    results = await asyncio.gather(*(_worker(i) for i in items), return_exceptions=True)
    return sum(1 for r in results if isinstance(r, str))


# ---------------------------------------------------------------------------
# File parsing
# ---------------------------------------------------------------------------
# Recognised text-bearing column names in CSVs (case-insensitive).
CSV_TEXT_COLS = (
    "text", "body", "content", "feedback", "comment", "comments",
    "response", "responses", "message", "review", "nps_comment",
    "verbatim", "note", "notes", "description",
)
# Columns we never treat as the "text" column even if they slip in.
CSV_META_COLS = {
    "id", "user_id", "user_id_ref", "user", "uid", "source_type", "source",
    "sentiment", "severity", "rating", "score", "nps_score", "nps_category",
    "date", "created_at", "timestamp", "channel",
}

# Transcript line: "HH:MM:SS Speaker Name: utterance"
_TRANSCRIPT_LINE_RE = re.compile(
    r"^\s*(?:\d{1,2}:\d{2}(?::\d{2})?\s+)?([A-Z][\w.\-']*(?:\s+[A-Z][\w.\-']*){0,3})\s*:\s+(.+)$"
)
_INTERVIEWER_HEADER_RE = re.compile(
    r"^\s*(?:Interviewer|Moderator|Researcher|Host)\s*:\s*(.+?)(?:\s*\(|$)",
    re.IGNORECASE,
)


def _split_paragraphs(content: str) -> list[str]:
    parts = [p.strip() for p in content.replace("\r\n", "\n").split("\n\n")]
    return [p for p in parts if p]


def _short_speaker_name(full: str) -> str:
    """Normalise 'Jamie L.' style names for matching."""
    return re.sub(r"\s+", " ", full).strip().rstrip(".").lower()


def _looks_like_transcript(content: str) -> bool:
    """Heuristic: at least 3 timestamped speaker turns within the first 200 lines."""
    hits = 0
    for line in content.splitlines()[:200]:
        if _TRANSCRIPT_LINE_RE.match(line) and re.match(r"^\s*\d{1,2}:\d{2}", line):
            hits += 1
            if hits >= 3:
                return True
    return False


def _parse_transcript(content: str) -> list[dict]:
    """Parse interview-style transcripts; emit one signal per participant turn.

    Interviewer / moderator turns are filtered out. Speaker is captured into
    `user_id_ref` so downstream theming can attribute by participant.
    """
    text_content = content.replace("\r\n", "\n")
    lines = text_content.split("\n")

    interviewers: set[str] = set()
    # Pre-scan header / preamble lines for declared interviewers.
    for raw in lines:
        m = _INTERVIEWER_HEADER_RE.match(raw)
        if m:
            interviewers.add(_short_speaker_name(m.group(1)))

    turns: list[tuple[str, list[str]]] = []  # (speaker, lines)
    current_speaker: str | None = None
    current_buf: list[str] = []

    def flush() -> None:
        if current_speaker and current_buf:
            turns.append((current_speaker, list(current_buf)))

    for raw in lines:
        m = _TRANSCRIPT_LINE_RE.match(raw)
        if m and re.match(r"^\s*\d{1,2}:\d{2}", raw):
            # New timestamped turn.
            flush()
            current_speaker = m.group(1).strip()
            current_buf = [m.group(2).strip()]
        elif current_speaker is not None and raw.strip():
            # Continuation of the current turn (wrapped lines).
            current_buf.append(raw.strip())
        else:
            # Blank line or pre-turn header — close any open turn.
            flush()
            current_speaker = None
            current_buf = []
    flush()

    out: list[dict] = []
    for speaker, buf in turns:
        if _short_speaker_name(speaker) in interviewers:
            continue
        body = " ".join(buf).strip()
        if not body:
            continue
        out.append(
            {
                "raw_text": body,
                "source_type": "interview",
                "user_id_ref": speaker,
            }
        )
    return out


def _parse_csv(content: bytes) -> list[dict]:
    """One CSV row = one signal. Never re-chunked. No silent drops."""
    text_content = content.decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(text_content))
    items: list[dict] = []
    for row in reader:
        if not row:
            continue
        # Pick the best text column.
        picked: str | None = None
        for k, v in row.items():
            if k and k.strip().lower() in CSV_TEXT_COLS and v and v.strip():
                picked = v.strip()
                break
        # Fallback: concatenate all non-meta string columns so the row isn't lost.
        if not picked:
            extras = [
                f"{k}: {v.strip()}"
                for k, v in row.items()
                if k
                and k.strip().lower() not in CSV_META_COLS
                and v
                and v.strip()
            ]
            picked = " | ".join(extras).strip() or None
        if not picked:
            continue
        # Per-row metadata (preserve provenance instead of forcing one bucket).
        row_lower = {k.strip().lower(): v for k, v in row.items() if k}
        item: dict = {"raw_text": picked}
        src = (row_lower.get("source_type") or row_lower.get("source") or "").strip()
        if src:
            item["source_type"] = src
        uid = (row_lower.get("user_id_ref") or row_lower.get("user_id") or "").strip()
        if uid:
            item["user_id_ref"] = uid
        items.append(item)
    return items


def _parse_pdf(content: bytes) -> list[str]:
    try:
        from PyPDF2 import PdfReader
    except ImportError as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail=f"PDF support missing: {exc}")
    reader = PdfReader(io.BytesIO(content))
    full = "\n\n".join((page.extract_text() or "") for page in reader.pages)
    return _split_paragraphs(full)


def _parse_docx(content: bytes) -> list[str]:
    try:
        from docx import Document
    except ImportError as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail=f"DOCX support missing: {exc}")
    with tempfile.NamedTemporaryFile(suffix=".docx", delete=False) as tmp:
        tmp.write(content)
        tmp_path = tmp.name
    try:
        doc = Document(tmp_path)
        full = "\n\n".join(p.text for p in doc.paragraphs if p.text.strip())
        return _split_paragraphs(full)
    finally:
        os.unlink(tmp_path)


def _wrap_strings(chunks: list[str], default_source: str) -> list[dict]:
    return [{"raw_text": c, "source_type": default_source} for c in chunks if c.strip()]


def _parse_file(filename: str, content: bytes) -> tuple[list[dict], str]:
    """Returns (items, default_source). Each item carries its own raw_text and
    optional per-row source_type / user_id_ref overrides."""
    ext = Path(filename).suffix.lower()
    if ext == ".txt":
        decoded = content.decode("utf-8", errors="replace")
        if _looks_like_transcript(decoded):
            return _parse_transcript(decoded), "interview"
        return _wrap_strings(_split_paragraphs(decoded), "manual"), "manual"
    if ext == ".pdf":
        decoded_chunks = _parse_pdf(content)
        return _wrap_strings(decoded_chunks, "manual"), "manual"
    if ext == ".docx":
        decoded_chunks = _parse_docx(content)
        return _wrap_strings(decoded_chunks, "manual"), "manual"
    if ext == ".csv":
        return _parse_csv(content), "support_ticket"
    raise HTTPException(status_code=400, detail=f"Unsupported file type: {ext}")


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@router.post("/sprints/{sprint_id}/ingest/text")
async def ingest_text(
    sprint_id: str,
    text_body: str = Form(..., alias="text"),
    source_type: str = Form("manual"),
):
    items = [
        {"raw_text": p, "source_type": source_type}
        for p in _split_paragraphs(text_body)
    ]
    if not items:
        raise HTTPException(status_code=400, detail="No text content provided")
    job_id = str(uuid.uuid4())
    count = await _ingest_batch(sprint_id, items)
    return {"job_id": job_id, "signal_count": count}


@router.post("/sprints/{sprint_id}/ingest/file")
async def ingest_file(
    sprint_id: str,
    file: UploadFile = File(...),
    source_type: str = Form("manual"),
):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_TEXT_EXT:
        raise HTTPException(status_code=400, detail=f"Unsupported file type: {ext}")
    content = await file.read()
    parsed_items, default_source = _parse_file(file.filename or "upload", content)
    if not parsed_items:
        raise HTTPException(status_code=400, detail="No signals extracted from file")
    # Precedence: per-row metadata (from parser) > parser default > form value.
    # The form default of "manual" must not override CSV/transcript provenance.
    items = [
        {
            "raw_text": p["raw_text"],
            "source_type": p.get("source_type") or default_source or source_type,
            "source_file": file.filename,
            "user_id_ref": p.get("user_id_ref"),
        }
        for p in parsed_items
    ]
    job_id = str(uuid.uuid4())
    count = await _ingest_batch(sprint_id, items)
    return {"job_id": job_id, "signal_count": count}


@router.get("/sprints/{sprint_id}/signals")
async def list_signals(
    sprint_id: str,
    limit: int = 50,
    offset: int = 0,
    source_type: str | None = None,
    severity: str | None = None,
):
    limit = max(1, min(200, limit))
    offset = max(0, offset)

    where = ["sprint_id = :sprint_id"]
    params: dict[str, Any] = {"sprint_id": sprint_id}
    if source_type:
        where.append("source_type = :source_type")
        params["source_type"] = source_type
    if severity:
        where.append("severity = :severity")
        params["severity"] = severity
    where_sql = " AND ".join(where)

    async with engine.connect() as conn:
        total_row = await conn.execute(
            text(f"SELECT COUNT(*) FROM signals WHERE {where_sql}"), params
        )
        total = total_row.scalar_one()

        rows = await conn.execute(
            text(
                f"""
                SELECT id, sprint_id, source_type, source_file, user_id_ref,
                       raw_text, sentiment, severity, tags, created_at
                FROM signals
                WHERE {where_sql}
                ORDER BY created_at DESC
                LIMIT :limit OFFSET :offset
                """
            ),
            {**params, "limit": limit, "offset": offset},
        )
        signals = [dict(r) for r in rows.mappings().all()]
    return {"signals": signals, "total": total, "limit": limit, "offset": offset}
