"""Provider-agnostic LLM wrapper.

Routes to Anthropic (Claude Sonnet 4.6 / Haiku 4.5) when ANTHROPIC_API_KEY is
set; otherwise falls back to OpenAI (gpt-5 / gpt-5-mini). Modules call the
single `call_llm` API and never see provider-specific JSON.

When ``project_id`` is provided, the wrapper prepends a
``<product_context>...</product_context>`` block to ``system_prompt`` so every
module receives the same product-level guardrails without duplicating fetch
logic.
"""
from __future__ import annotations

import json
from typing import Any, AsyncGenerator

from sqlalchemy import text

from app.config import get_llm_provider, get_settings
from app.database import engine

# ---------------------------------------------------------------------------
# Lazy SDK clients
# ---------------------------------------------------------------------------
_anthropic_client = None
_openai_client = None


def _anthropic():
    global _anthropic_client
    if _anthropic_client is None:
        from anthropic import AsyncAnthropic

        _anthropic_client = AsyncAnthropic(
            api_key=get_settings().ANTHROPIC_API_KEY,
            timeout=600.0,  # large structured tool_use calls can take >60s
        )
    return _anthropic_client


def _openai():
    global _openai_client
    if _openai_client is None:
        from openai import AsyncOpenAI

        _openai_client = AsyncOpenAI(api_key=get_settings().OPENAI_API_KEY)
    return _openai_client


# ---------------------------------------------------------------------------
# Model resolution
# ---------------------------------------------------------------------------
_MODEL_TABLE = {
    "anthropic": {
        "smart": "claude-sonnet-4-6",
        "fast": "claude-haiku-4-5",
    },
    "openai": {
        "smart": "gpt-5",
        "fast": "gpt-5-mini",
    },
}


def _resolve_model(provider: str, model: str | None) -> str:
    if model in (None, "smart", "fast"):
        return _MODEL_TABLE[provider][model or "smart"]
    return model  # caller passed an explicit provider-specific model id


# ---------------------------------------------------------------------------
# Product context injection
# ---------------------------------------------------------------------------
_CONTEXT_FIELDS = (
    "product_name",
    "tagline",
    "domain",
    "business_model",
    "target_audience",
    "audience_size",
    "key_user_problems",
    "platforms",
    "tech_stack",
    "integrations",
    "design_principles",
    "guardrails",
    "existing_features",
    "competitors",
)


def build_product_context_block(ctx: dict) -> str:
    """Format a product_context dict as an XML-tagged context block."""
    parts: list[str] = ["<product_context>"]
    for key in _CONTEXT_FIELDS:
        value = ctx.get(key)
        if value in (None, "", [], {}):
            continue
        if isinstance(value, (dict, list)):
            value = json.dumps(value, default=str)
        parts.append(f"  <{key}>{value}</{key}>")
    parts.append("</product_context>")
    return "\n".join(parts)


async def _fetch_product_context(project_id: str) -> dict | None:
    """Fetch the product row that owns the given project.

    Project belongs to a product (1:1 with the user), so we resolve through
    the projects table.
    """
    try:
        async with engine.connect() as conn:
            result = await conn.execute(
                text(
                    "SELECT pr.product_name, pr.tagline, pr.domain, pr.business_model, "
                    "pr.target_audience, pr.audience_size, pr.key_user_problems, "
                    "pr.platforms, pr.tech_stack, pr.integrations, pr.design_principles, "
                    "pr.guardrails, pr.existing_features, pr.competitors "
                    "FROM products pr "
                    "JOIN projects p ON p.product_id = pr.id "
                    "WHERE p.id = :pid"
                ),
                {"pid": project_id},
            )
            row = result.mappings().first()
    except Exception:
        return None
    if not row:
        return None
    return dict(row)


async def _maybe_inject_context(system_prompt: str, project_id: str | None) -> str:
    if not project_id:
        return system_prompt
    ctx = await _fetch_product_context(project_id)
    if not ctx:
        return system_prompt
    block = build_product_context_block(ctx)
    return f"{block}\n\n{system_prompt}"


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------
async def call_llm(
    system_prompt: str,
    user_message: str,
    model: str | None = None,
    tools: list | None = None,
    stream: bool = False,
    use_cache: bool = True,
    max_tokens: int = 4096,
    project_id: str | None = None,
    force_single_tool: bool = True,
) -> dict | AsyncGenerator[dict, None]:
    """Call the configured LLM provider with a normalized API.

    Returns a dict for non-streaming calls, or an async generator of normalized
    SSE-shaped events for streaming calls. Tool responses are normalized into
    `{"tool_name": str, "input": dict}` regardless of provider.

    When ``project_id`` is provided, the wrapper fetches the project's
    product_context and prepends it to the system prompt as an XML-tagged
    block. Modules never need to fetch product_context themselves.
    """
    provider = get_llm_provider()
    resolved_model = _resolve_model(provider, model)
    final_system_prompt = await _maybe_inject_context(system_prompt, project_id)

    if stream:
        return _stream(
            provider,
            resolved_model,
            final_system_prompt,
            user_message,
            tools,
            use_cache,
            max_tokens,
            force_single_tool,
        )

    if provider == "anthropic":
        return await _anthropic_call(
            resolved_model, final_system_prompt, user_message, tools, use_cache, max_tokens, force_single_tool
        )
    return await _openai_call(
        resolved_model, final_system_prompt, user_message, tools, max_tokens
    )


# Back-compat aliases ---------------------------------------------------------
async def call_claude(*args, **kwargs):
    return await call_llm(*args, **kwargs)


async def call_haiku(*args, **kwargs):
    kwargs.setdefault("model", "fast")
    return await call_llm(*args, **kwargs)


# ---------------------------------------------------------------------------
# Anthropic implementation
# ---------------------------------------------------------------------------
async def _anthropic_call(
    model: str,
    system_prompt: str,
    user_message: str,
    tools: list | None,
    use_cache: bool,
    max_tokens: int,
    force_single_tool: bool = True,
) -> dict:
    client = _anthropic()
    system_block: Any = (
        [{"type": "text", "text": system_prompt, "cache_control": {"type": "ephemeral"}}]
        if use_cache
        else system_prompt
    )

    kwargs: dict[str, Any] = {
        "model": model,
        "max_tokens": max_tokens,
        "system": system_block,
        "messages": [{"role": "user", "content": user_message}],
    }
    if tools:
        kwargs["tools"] = tools
        # Force single tool only when the caller wants exactly one tool_use
        # block (default). For multi-call patterns (e.g. M7 ticket generator
        # emitting one tool_use per ticket) the caller must pass
        # force_single_tool=False so Claude can emit multiple calls.
        if force_single_tool and len(tools) == 1 and tools[0].get("name"):
            kwargs["tool_choice"] = {"type": "tool", "name": tools[0]["name"]}
        else:
            kwargs["tool_choice"] = {"type": "auto"}

    resp = await client.messages.create(**kwargs)
    return _normalize_anthropic_response(resp)


def _normalize_anthropic_response(resp) -> dict:
    text_parts: list[str] = []
    tool_calls: list[dict] = []
    for block in resp.content:
        if getattr(block, "type", None) == "text":
            text_parts.append(block.text)
        elif getattr(block, "type", None) == "tool_use":
            tool_calls.append({"tool_name": block.name, "input": dict(block.input)})
    return {
        "text": "".join(text_parts),
        "tool_calls": tool_calls,
        "stop_reason": getattr(resp, "stop_reason", None),
    }


# ---------------------------------------------------------------------------
# OpenAI implementation
# ---------------------------------------------------------------------------
async def _openai_call(
    model: str,
    system_prompt: str,
    user_message: str,
    tools: list | None,
    max_tokens: int,
) -> dict:
    client = _openai()
    kwargs: dict[str, Any] = {
        "model": model,
        "max_completion_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
    }
    if tools:
        kwargs["tools"] = [_anthropic_tool_to_openai(t) for t in tools]
        kwargs["tool_choice"] = "required"

    resp = await client.chat.completions.create(**kwargs)
    msg = resp.choices[0].message
    tool_calls: list[dict] = []
    for tc in (msg.tool_calls or []):
        try:
            args = json.loads(tc.function.arguments)
        except json.JSONDecodeError:
            args = {}
        tool_calls.append({"tool_name": tc.function.name, "input": args})
    return {
        "text": msg.content or "",
        "tool_calls": tool_calls,
        "stop_reason": resp.choices[0].finish_reason,
    }


def _anthropic_tool_to_openai(tool: dict) -> dict:
    """Anthropic tool shape → OpenAI function-tool shape."""
    return {
        "type": "function",
        "function": {
            "name": tool["name"],
            "description": tool.get("description", ""),
            "parameters": tool.get("input_schema", {"type": "object", "properties": {}}),
        },
    }


# ---------------------------------------------------------------------------
# Streaming (text + tool_input deltas) — normalized envelope
# ---------------------------------------------------------------------------
async def _stream(
    provider: str,
    model: str,
    system_prompt: str,
    user_message: str,
    tools: list | None,
    use_cache: bool,
    max_tokens: int,
    force_single_tool: bool = True,
) -> AsyncGenerator[dict, None]:
    if provider == "anthropic":
        async for ev in _stream_anthropic(model, system_prompt, user_message, tools, use_cache, max_tokens, force_single_tool):
            yield ev
    else:
        async for ev in _stream_openai(model, system_prompt, user_message, tools, max_tokens):
            yield ev


async def _stream_anthropic(
    model: str,
    system_prompt: str,
    user_message: str,
    tools: list | None,
    use_cache: bool,
    max_tokens: int,
    force_single_tool: bool = True,
) -> AsyncGenerator[dict, None]:
    client = _anthropic()
    system_block: Any = (
        [{"type": "text", "text": system_prompt, "cache_control": {"type": "ephemeral"}}]
        if use_cache
        else system_prompt
    )
    kwargs: dict[str, Any] = {
        "model": model,
        "max_tokens": max_tokens,
        "system": system_block,
        "messages": [{"role": "user", "content": user_message}],
    }
    if tools:
        kwargs["tools"] = tools
        if force_single_tool and len(tools) == 1 and tools[0].get("name"):
            kwargs["tool_choice"] = {"type": "tool", "name": tools[0]["name"]}
        else:
            kwargs["tool_choice"] = {"type": "auto"}

    async with client.messages.stream(**kwargs) as stream:
        async for event in stream:
            etype = getattr(event, "type", None)
            if etype == "content_block_delta":
                delta = event.delta
                dtype = getattr(delta, "type", None)
                if dtype == "text_delta":
                    yield {"type": "text_delta", "payload": {"text": delta.text}}
                elif dtype == "input_json_delta":
                    yield {
                        "type": "tool_input_delta",
                        "payload": {"partial_json": getattr(delta, "partial_json", "")},
                    }


async def _stream_openai(
    model: str,
    system_prompt: str,
    user_message: str,
    tools: list | None,
    max_tokens: int,
) -> AsyncGenerator[dict, None]:
    client = _openai()
    kwargs: dict[str, Any] = {
        "model": model,
        "max_completion_tokens": max_tokens,
        "stream": True,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_message},
        ],
    }
    if tools:
        kwargs["tools"] = [_anthropic_tool_to_openai(t) for t in tools]
        kwargs["tool_choice"] = "required"

    stream = await client.chat.completions.create(**kwargs)
    async for chunk in stream:
        if not chunk.choices:
            continue
        delta = chunk.choices[0].delta
        if delta.content:
            yield {"type": "text_delta", "payload": {"text": delta.content}}
        for tc in (delta.tool_calls or []):
            partial = tc.function.arguments if tc.function else ""
            if partial:
                yield {"type": "tool_input_delta", "payload": {"partial_json": partial}}
