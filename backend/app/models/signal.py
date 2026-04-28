"""Signal Pydantic models (M1)."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

SourceType = Literal["interview", "support_ticket", "app_review", "nps", "manual"]
Sentiment = Literal["positive", "negative", "neutral"]
Severity = Literal["high", "medium", "low"]


class SignalBase(BaseModel):
    source_type: SourceType
    source_file: str | None = None
    user_id_ref: str | None = None
    raw_text: str
    sentiment: Sentiment | None = None
    severity: Severity | None = None
    tags: list[str] = Field(default_factory=list)


class SignalCreate(SignalBase):
    sprint_id: UUID


class Signal(SignalBase):
    id: UUID
    sprint_id: UUID
    created_at: datetime


class SignalListResponse(BaseModel):
    signals: list[Signal]
    total: int
    limit: int
    offset: int

