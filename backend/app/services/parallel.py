"""Bounded-concurrency helpers for streaming SSE pipelines.

Two patterns are exposed:

* ``stream_as_completed`` — fan workers out behind a Semaphore and yield
  each worker's events as soon as that worker finishes. Maximises perceived
  throughput; consumers see the fastest results first.

* ``stream_in_order`` — fan workers out behind a Semaphore, but yield events
  in the original input order (a slow item blocks faster items behind it from
  surfacing). Use when downstream consumers need stable ordering, e.g. PRD
  sections rendered as a single document.

Worker contract:
    ``worker_fn(item)`` is an async callable returning either a single event
    dict or a list of event dicts. Exceptions are converted into a single
    ``{"type": "error", "payload": {...}}`` event so one failure doesn't kill
    the rest of the fan-out.
"""
from __future__ import annotations

import asyncio
from typing import Any, AsyncIterator, Awaitable, Callable, Iterable, TypeVar

T = TypeVar("T")
Event = dict[str, Any]
WorkerFn = Callable[[T], Awaitable[Event | list[Event]]]

DEFAULT_LIMIT = 3


def _coerce(result: Event | list[Event] | None) -> list[Event]:
    if result is None:
        return []
    if isinstance(result, list):
        return result
    return [result]


def _error_event(item_index: int, exc: BaseException) -> Event:
    return {
        "type": "error",
        "payload": {"item_index": item_index, "message": str(exc)},
    }


async def stream_as_completed(
    items: Iterable[T],
    worker_fn: WorkerFn[T],
    limit: int = DEFAULT_LIMIT,
) -> AsyncIterator[Event]:
    """Run workers concurrently (≤ ``limit`` at a time), yield events in
    completion order."""
    sem = asyncio.Semaphore(limit)
    items_list = list(items)

    async def _run(idx: int, item: T) -> list[Event]:
        async with sem:
            try:
                return _coerce(await worker_fn(item))
            except Exception as exc:  # noqa: BLE001
                return [_error_event(idx, exc)]

    tasks = [
        asyncio.create_task(_run(i, item)) for i, item in enumerate(items_list)
    ]
    try:
        for fut in asyncio.as_completed(tasks):
            events = await fut
            for ev in events:
                yield ev
    except BaseException:
        for t in tasks:
            if not t.done():
                t.cancel()
        raise


async def stream_in_order(
    items: Iterable[T],
    worker_fn: WorkerFn[T],
    limit: int = DEFAULT_LIMIT,
) -> AsyncIterator[Event]:
    """Run workers concurrently (≤ ``limit`` at a time), yield events in the
    original input order."""
    sem = asyncio.Semaphore(limit)
    items_list = list(items)

    async def _run(idx: int, item: T) -> list[Event]:
        async with sem:
            try:
                return _coerce(await worker_fn(item))
            except Exception as exc:  # noqa: BLE001
                return [_error_event(idx, exc)]

    tasks = [
        asyncio.create_task(_run(i, item)) for i, item in enumerate(items_list)
    ]
    try:
        for t in tasks:
            events = await t
            for ev in events:
                yield ev
    except BaseException:
        for t in tasks:
            if not t.done():
                t.cancel()
        raise
