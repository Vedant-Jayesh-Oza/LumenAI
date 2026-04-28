"""Application settings loaded from environment variables."""
from functools import lru_cache
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    DATABASE_URL: str = ""
    ANTHROPIC_API_KEY: str = ""
    OPENAI_API_KEY: str = ""
    ASSEMBLYAI_API_KEY: str = ""
    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_KEY: str = ""
    FRONTEND_URL: str = ""


@lru_cache
def get_settings() -> Settings:
    return Settings()


def _is_real_key(value: str) -> bool:
    """Reject empty strings and obvious .env placeholder values."""
    if not value:
        return False
    v = value.strip().lower()
    if len(v) < 20:
        return False
    # Common placeholder patterns from .env.example templates
    if "your_" in v and "_here" in v:
        return False
    if v in {"changeme", "todo", "placeholder", "xxx"}:
        return False
    return True


def get_llm_provider() -> Literal["anthropic", "openai"]:
    """Return the active LLM provider.

    Prefers Anthropic when both keys are set.
    Raises RuntimeError at startup if neither key is configured.
    Placeholder values like ``your_anthropic_api_key_here`` are ignored so
    that an unconfigured slot does not shadow the configured one.
    """
    settings = get_settings()
    if _is_real_key(settings.ANTHROPIC_API_KEY):
        return "anthropic"
    if _is_real_key(settings.OPENAI_API_KEY):
        return "openai"
    raise RuntimeError(
        "No LLM provider configured: set ANTHROPIC_API_KEY or OPENAI_API_KEY"
    )

