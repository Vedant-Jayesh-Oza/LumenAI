"""FastAPI app entrypoint."""
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.services import job_tracker

from app.routers import (
    auth,
    comms,
    decide,
    design,
    generate,
    handoff,
    ingest,
    product,
    projects,
    settings as settings_router,
    sprints,
    synthesize,
)

app = FastAPI(title="Lumen API", version="0.1.0")

allowed_origins = [
    "http://localhost:3000",
    os.getenv("FRONTEND_URL", ""),
]
allowed_origins = [origin for origin in allowed_origins if origin]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins or ["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

API_PREFIX = "/api/v1"

app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(product.router, prefix=API_PREFIX)
app.include_router(projects.router, prefix=API_PREFIX)
app.include_router(sprints.router, prefix=API_PREFIX)
app.include_router(ingest.router, prefix=API_PREFIX)
app.include_router(synthesize.router, prefix=API_PREFIX)
app.include_router(decide.router, prefix=API_PREFIX)
app.include_router(generate.router, prefix=API_PREFIX)
app.include_router(design.router, prefix=API_PREFIX)
app.include_router(comms.router, prefix=API_PREFIX)
app.include_router(handoff.router, prefix=API_PREFIX)
app.include_router(settings_router.router, prefix=API_PREFIX)


@app.get(f"{API_PREFIX}/health")
async def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get(f"{API_PREFIX}/jobs/{{job_id}}/status")
async def get_job_status(job_id: str) -> dict:
    return job_tracker.jobs.get(job_id, {"status": "unknown"})

