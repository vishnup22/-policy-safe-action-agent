"""Model usage totals (calls, tokens, latency, cost) summed from MODEL_CALL events."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from psa.domain import Event, EventType


@dataclass(frozen=True)
class ModelUsage:
    model_calls: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: float = 0.0
    cost_usd: float = 0.0


def model_usage(events: Iterable[Event]) -> ModelUsage:
    calls = [e.payload for e in events if e.type is EventType.MODEL_CALL]
    return ModelUsage(
        model_calls=len(calls),
        input_tokens=sum(int(c.get("input_tokens", 0)) for c in calls),
        output_tokens=sum(int(c.get("output_tokens", 0)) for c in calls),
        latency_ms=round(sum(float(c.get("latency_ms", 0)) for c in calls), 2),
        cost_usd=round(sum(float(c.get("cost_usd", 0)) for c in calls), 6),
    )


def turn_metrics(events: Iterable[Event]) -> dict[str, int | float]:
    usage = model_usage(events)
    return {
        "psa.model_calls": usage.model_calls,
        "gen_ai.usage.input_tokens": usage.input_tokens,
        "gen_ai.usage.output_tokens": usage.output_tokens,
        "psa.model_latency_ms": usage.latency_ms,
        "psa.cost_usd": usage.cost_usd,
    }
