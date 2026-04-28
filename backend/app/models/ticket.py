"""Ticket Pydantic models (M7)."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

TicketSize = Literal["XS", "S", "M", "L", "XL"]
TicketExportFormat = Literal["markdown", "mcp_json", "linear_csv", "jira_xml"]


class Ticket(BaseModel):
    id: UUID
    feature_id: UUID
    title: str
    description: str
    acceptance_criteria: list[str] = Field(default_factory=list)
    size: TicketSize
    size_reasoning: str | None = None
    dependencies: list[UUID] = Field(default_factory=list)
    risk_flag: str | None = None
    source_quote_ids: list[UUID] = Field(default_factory=list)
    sprint_group: str | None = None
    order_index: int = 0
    created_at: datetime


class TicketExportRequest(BaseModel):
    format: TicketExportFormat

