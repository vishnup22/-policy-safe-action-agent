"""OpenTelemetry tracing for turns, model calls, tools, policy decisions and executions.

Code only uses the OpenTelemetry API, so spans are no-ops until `configure_tracing` installs
a provider. PSA_TRACE_EXPORTER picks the exporter:

- unset or empty: tracing off
- `console`: print spans to stdout
- `otlp`: OTLP over HTTP, configured by the standard OTEL_EXPORTER_OTLP_* variables
  (Jaeger, Grafana Tempo, an OTel collector, or LangSmith's /otel endpoint)
"""

from __future__ import annotations

import os

from opentelemetry import trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter, SpanExporter

tracer = trace.get_tracer("psa")


def configure_tracing(service_name: str) -> bool:
    """Install a global tracer provider from PSA_TRACE_EXPORTER. Returns whether it did."""
    kind = os.environ.get("PSA_TRACE_EXPORTER", "").strip().lower()
    if not kind:
        return False
    exporter: SpanExporter
    if kind == "console":
        exporter = ConsoleSpanExporter()
    elif kind == "otlp":
        from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

        exporter = OTLPSpanExporter()
    else:
        raise ValueError(f"PSA_TRACE_EXPORTER must be console or otlp, not {kind!r}")
    provider = TracerProvider(resource=Resource.create({"service.name": service_name}))
    provider.add_span_processor(BatchSpanProcessor(exporter))
    trace.set_tracer_provider(provider)
    return True
