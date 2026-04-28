"""Artifact Pydantic models (M4/M5/M6)."""
from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel

ArtifactType = Literal[
    "prd",
    "user_stories",
    "wireframe_brief",
    "ux_flow",
    "handoff_doc",
    "stakeholder_onepager",
    "slack_draft",
]


class Artifact(BaseModel):
    id: UUID
    feature_id: UUID
    type: ArtifactType
    content_md: str | None = None
    content_json: dict[str, Any] | None = None
    export_url: str | None = None
    created_at: datetime


class ArtifactExportRequest(BaseModel):
    format: Literal["markdown", "pdf"]

