"""Feature Pydantic models (M3)."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel

OkrAlignment = Literal["direct", "indirect", "none"]
RoadmapSlot = Literal["now", "next", "later"]
Moscow = Literal["must", "should", "could", "wont"]


class RiceOverrides(BaseModel):
    reach: float | None = None
    impact: float | None = None
    confidence: float | None = None
    effort: float | None = None


class Feature(BaseModel):
    id: UUID
    sprint_id: UUID
    theme_id: UUID | None = None
    name: str
    description: str | None = None
    rice_reach: float
    rice_impact: float
    rice_confidence: float
    rice_effort: float
    rice_score: float
    rice_overrides: RiceOverrides | None = None
    okr_alignment: OkrAlignment | None = None
    okr_explanation: str | None = None
    roadmap_slot: RoadmapSlot = "next"
    pipeline_status: str = "prioritized"
    moscow: Moscow | None = None
    created_at: datetime


class FeatureUpdate(BaseModel):
    rice_overrides: RiceOverrides | None = None
    roadmap_slot: RoadmapSlot | None = None
    pipeline_status: str | None = None
    moscow: Moscow | None = None

