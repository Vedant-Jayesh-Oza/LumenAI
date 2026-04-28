"""Theme + Persona Pydantic models (M2)."""
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field


class Theme(BaseModel):
    id: UUID
    sprint_id: UUID
    name: str
    description: str | None = None
    signal_ids: list[UUID] = Field(default_factory=list)
    frequency: int
    severity_score: float | None = None
    created_at: datetime


class Persona(BaseModel):
    id: UUID
    sprint_id: UUID
    name: str
    goals: list[str] = Field(default_factory=list)
    frustrations: list[str] = Field(default_factory=list)
    behaviors: list[str] = Field(default_factory=list)
    created_at: datetime

