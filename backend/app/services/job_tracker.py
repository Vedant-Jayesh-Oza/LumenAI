"""In-memory SSE job tracker.

Hackathon-grade: a process-local dict keyed by job_id. Restarting the API
clears all jobs. Good enough for the demo.

State shape: {job_id: {"status": "running"|"done"|"error",
                       "events_emitted": int,
                       "error": str | None}}
"""
from __future__ import annotations

jobs: dict[str, dict] = {}


async def track_job(
    job_id: str,
    status: str,
    events: int = 0,
    error: str | None = None,
) -> None:
    """Upsert the state for a job."""
    entry = jobs.get(job_id, {"status": status, "events_emitted": 0, "error": None})
    entry["status"] = status
    if events:
        entry["events_emitted"] = events
    entry["error"] = error
    jobs[job_id] = entry


def get_job(job_id: str) -> dict:
    return jobs.get(job_id, {"status": "unknown"})
