"""Pydantic v2 models for Product (1:1 with user). M0 onboarding + extended context."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class ExistingFeature(BaseModel):
    name: str
    description: str
    status: Literal["live", "planned", "deprecated"]


class Competitor(BaseModel):
    name: str
    positioning: str | None = None
    key_features: list[str] = []
    differentiators: list[str] = []


class Product(BaseModel):
    id: str
    user_id: str
    product_name: str
    tagline: str
    domain: str
    business_model: str
    target_audience: str | None = None
    audience_size: str | None = None
    key_user_problems: list[str] = []
    platforms: list[str] = []
    tech_stack: str | None = None
    integrations: list[str] = []
    design_principles: list[str] = []
    guardrails: list[str] = []
    existing_features: list[ExistingFeature] = []
    auto_append_features: bool = True
    competitors: list[Competitor] = []
    created_at: str
    updated_at: str


class ProductCreate(BaseModel):
    """Onboarding payload — the 4 mandatory fields are required, rest optional."""
    product_name: str = Field(..., min_length=1)
    tagline: str = Field(..., min_length=1)
    domain: str = Field(..., min_length=1)
    business_model: str = Field(..., min_length=1)
    target_audience: str | None = None
    audience_size: str | None = None
    key_user_problems: list[str] = []
    platforms: list[str] = []
    tech_stack: str | None = None
    integrations: list[str] = []
    design_principles: list[str] = []
    guardrails: list[str] = []
    existing_features: list[ExistingFeature] = []
    auto_append_features: bool = True
    competitors: list[Competitor] = []


class ProductUpdate(BaseModel):
    """Partial update — every field optional, but mandatory ones must be non-empty if provided."""
    product_name: str | None = Field(None, min_length=1)
    tagline: str | None = Field(None, min_length=1)
    domain: str | None = Field(None, min_length=1)
    business_model: str | None = Field(None, min_length=1)
    target_audience: str | None = None
    audience_size: str | None = None
    key_user_problems: list[str] | None = None
    platforms: list[str] | None = None
    tech_stack: str | None = None
    integrations: list[str] | None = None
    design_principles: list[str] | None = None
    guardrails: list[str] | None = None
    existing_features: list[ExistingFeature] | None = None
    auto_append_features: bool | None = None
    competitors: list[Competitor] | None = None
