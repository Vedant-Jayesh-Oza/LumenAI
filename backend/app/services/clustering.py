"""M2 — Theme clustering (k-means + LLM naming)."""
from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Any

import numpy as np
from sklearn.cluster import KMeans
from sqlalchemy import text

from app.database import engine
from app.services import llm as llm_service
from app.vector_store import get_all_embeddings, query_similar

PROMPT_PATH = Path(__file__).resolve().parent.parent / "prompts" / "m2_clustering.txt"

CLUSTER_TOOL = {
    "name": "name_clusters",
    "description": "Name and describe each input cluster of user-feedback signals.",
    "input_schema": {
        "type": "object",
        "properties": {
            "clusters": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "cluster_id": {"type": "integer"},
                        "name": {"type": "string"},
                        "description": {"type": "string"},
                        "severity": {"type": "string", "enum": ["high", "medium", "low"]},
                        "merge_into": {"type": "integer"},
                    },
                    "required": ["cluster_id"],
                },
            }
        },
        "required": ["clusters"],
    },
}

SEVERITY_WEIGHT = {"high": 3, "medium": 2, "low": 1}

# Anything matching this pattern (case-insensitive) is a fallback name from
# the cluster_id, never a real LLM-generated theme name. We refuse to persist
# clusters that come back with such a name — better to drop the cluster than
# surface "Cluster 0" in the UI.
_FALLBACK_NAME_RE = re.compile(r"^\s*cluster\s*\d+\s*$", re.IGNORECASE)


def _is_valid_theme_name(name: str | None) -> bool:
    if not name or not name.strip():
        return False
    return _FALLBACK_NAME_RE.match(name) is None


def _normalize_name(name: str) -> str:
    """Lowercase + strip + collapse whitespace for dedupe comparisons."""
    return re.sub(r"\s+", " ", name.strip().lower())


def _load_prompt() -> str:
    return PROMPT_PATH.read_text(encoding="utf-8")


async def _fetch_signals_by_id(signal_ids: list[str]) -> dict[str, dict]:
    if not signal_ids:
        return {}
    async with engine.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT id::text, raw_text, severity, source_type "
                "FROM signals WHERE id = ANY(CAST(:ids AS uuid[]))"
            ),
            {"ids": signal_ids},
        )
        return {r["id"]: dict(r) for r in rows.mappings().all()}


async def cluster_signals(sprint_id: str, project_id: str | None = None) -> list[dict]:
    """Cluster signals into named themes. Returns the persisted theme dicts.

    Pipeline:
      1. Pull (signal_id, embedding) for the sprint.
      2. k = min(9, max(2, count // 5)). If count < 5, return [] (caller handles).
      3. KMeans → cluster assignments.
      4. For each cluster, collect top-10 signals nearest the centroid.
      5. Send all clusters to the smart LLM for naming + severity (single tool call).
      6. Apply merge_into; compute severity_score; persist to themes table.

    ``project_id`` is forwarded to the LLM wrapper so the M2 prompt is grounded
    in the product context.
    """
    pairs = await get_all_embeddings(sprint_id)
    if len(pairs) < 5:
        return []

    sids = [p[0] for p in pairs]
    matrix = np.array([p[1] for p in pairs], dtype=np.float32)

    k = min(9, max(2, len(pairs) // 5))
    km = KMeans(n_clusters=k, n_init=10, random_state=42)
    labels = km.fit_predict(matrix)
    centroids = km.cluster_centers_

    # Build cluster → signal_ids map (full membership)
    cluster_members: dict[int, list[str]] = {i: [] for i in range(k)}
    for sid, label in zip(sids, labels):
        cluster_members[int(label)].append(sid)

    # Top-10 signals per cluster nearest to centroid (for LLM naming context)
    cluster_top_signals: dict[int, list[dict]] = {}
    for cid in range(k):
        top = await query_similar(centroids[cid].tolist(), sprint_id, limit=10)
        cluster_top_signals[cid] = top

    # Assemble user message for LLM
    cluster_blob: list[dict] = []
    for cid in range(k):
        cluster_blob.append(
            {
                "cluster_id": cid,
                "size": len(cluster_members[cid]),
                "top_signals": [
                    {
                        "text": s["raw_text"],
                        "severity": s.get("severity"),
                        "source_type": s.get("source_type"),
                    }
                    for s in cluster_top_signals[cid]
                ],
            }
        )

    user_msg = "Cluster input:\n" + json.dumps(cluster_blob, indent=2)
    resp = await llm_service.call_llm(
        system_prompt=_load_prompt(),
        user_message=user_msg,
        model="smart",
        tools=[CLUSTER_TOOL],
        use_cache=True,
        max_tokens=8192,
        project_id=project_id,
    )

    parsed = _extract_clusters(resp)
    cluster_meta = {c["cluster_id"]: c for c in parsed}

    # Retry naming for any cluster that came back without a usable name
    # (missing entirely, blank, or matching the "Cluster N" fallback). One
    # retry is enough — if it still fails we drop the cluster rather than
    # leak a raw label into the UI.
    unnamed = [
        cid
        for cid in cluster_members
        if not _is_valid_theme_name((cluster_meta.get(cid) or {}).get("name"))
    ]
    if unnamed:
        retry_blob = [c for c in cluster_blob if c["cluster_id"] in unnamed]
        retry_msg = (
            "Re-naming pass — the previous response either omitted these "
            "clusters or used a placeholder like 'Cluster N'. Return a "
            "descriptive name and description for EACH:\n"
            + json.dumps(retry_blob, indent=2)
        )
        retry_resp = await llm_service.call_llm(
            system_prompt=_load_prompt(),
            user_message=retry_msg,
            model="smart",
            tools=[CLUSTER_TOOL],
            use_cache=True,
            max_tokens=8192,
            project_id=project_id,
        )
        for c in _extract_clusters(retry_resp):
            cid = c.get("cluster_id")
            if cid in unnamed and _is_valid_theme_name(c.get("name")):
                cluster_meta[cid] = c

    # Apply merge_into: append member signals into target cluster
    for cid in list(cluster_meta.keys()):
        meta = cluster_meta[cid]
        merge_target = meta.get("merge_into")
        if merge_target is not None and merge_target in cluster_meta:
            cluster_members[merge_target].extend(cluster_members.get(cid, []))
            cluster_members.pop(cid, None)
            cluster_meta.pop(cid, None)

    # Drop clusters whose name is still missing/placeholder after retry — the
    # member signals are absorbed into the largest valid cluster so we don't
    # silently lose data.
    valid_cids = [
        cid
        for cid in cluster_members
        if _is_valid_theme_name((cluster_meta.get(cid) or {}).get("name"))
    ]
    invalid_cids = [cid for cid in cluster_members if cid not in valid_cids]
    if invalid_cids and valid_cids:
        biggest = max(valid_cids, key=lambda c: len(cluster_members[c]))
        for cid in invalid_cids:
            cluster_members[biggest].extend(cluster_members.get(cid, []))
            cluster_members.pop(cid, None)
            cluster_meta.pop(cid, None)
    elif invalid_cids:
        # No valid clusters at all — drop the orphans rather than persist them.
        for cid in invalid_cids:
            cluster_members.pop(cid, None)
            cluster_meta.pop(cid, None)

    # Dedupe near-identical theme names (e.g. "Offline edits fail and
    # disappear on sync" vs "Offline mode fails and loses edits"). Same
    # normalized name → merge member ids into the first occurrence.
    seen: dict[str, int] = {}
    for cid in list(cluster_members.keys()):
        meta = cluster_meta.get(cid) or {}
        key = _normalize_name(meta.get("name") or "")
        if not key:
            continue
        if key in seen:
            target = seen[key]
            cluster_members[target].extend(cluster_members.pop(cid, []))
            cluster_meta.pop(cid, None)
        else:
            seen[key] = cid

    # Hydrate severities for accurate severity_score
    all_member_ids = [sid for ids in cluster_members.values() for sid in ids]
    severity_map = await _fetch_signals_by_id(all_member_ids)

    persisted: list[dict] = []
    for cid, member_ids in cluster_members.items():
        if not member_ids:
            continue
        meta = cluster_meta.get(cid, {})
        name = meta.get("name")
        if not _is_valid_theme_name(name):
            # Defensive: should never happen after the gating above.
            continue
        weights = [
            SEVERITY_WEIGHT.get((severity_map.get(sid) or {}).get("severity") or "low", 1)
            for sid in member_ids
        ]
        severity_score = sum(weights) / len(weights) if weights else 0.0
        theme = await _persist_theme(
            sprint_id=sprint_id,
            name=name,
            description=meta.get("description"),
            signal_ids=member_ids,
            frequency=len(member_ids),
            severity_score=severity_score,
            centroid=centroids[cid].tolist(),
        )
        persisted.append(theme)

    return persisted


def _extract_clusters(resp: dict) -> list[dict]:
    if resp.get("tool_calls"):
        data = resp["tool_calls"][0]["input"]
        return data.get("clusters", []) if isinstance(data, dict) else []
    try:
        parsed = json.loads(resp.get("text", "{}"))
        return parsed.get("clusters", parsed) if isinstance(parsed, (dict, list)) else []
    except json.JSONDecodeError:
        return []


def _vec_literal(vec: list[float]) -> str:
    return "[" + ",".join(f"{x:.6f}" for x in vec) + "]"


async def _persist_theme(
    sprint_id: str,
    name: str,
    description: str | None,
    signal_ids: list[str],
    frequency: int,
    severity_score: float,
    centroid: list[float],
) -> dict[str, Any]:
    tid = str(uuid.uuid4())
    async with engine.begin() as conn:
        await conn.execute(
            text(
                """
                INSERT INTO themes
                  (id, sprint_id, name, description, signal_ids, frequency,
                   severity_score, centroid)
                VALUES
                  (:id, :sprint_id, :name, :description,
                   CAST(:signal_ids AS uuid[]), :frequency,
                   :severity_score, CAST(:centroid AS vector))
                """
            ),
            {
                "id": tid,
                "sprint_id": sprint_id,
                "name": name,
                "description": description,
                "signal_ids": signal_ids,
                "frequency": frequency,
                "severity_score": severity_score,
                "centroid": _vec_literal(centroid),
            },
        )
    return {
        "id": tid,
        "sprint_id": sprint_id,
        "name": name,
        "description": description,
        "signal_ids": signal_ids,
        "frequency": frequency,
        "severity_score": severity_score,
    }
