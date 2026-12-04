"""Run an eval suite.

`--runtime real` (default) uses `psa.runtime.factory.build_runtime` and the LLM user
simulator, configured by LLM_* and SIM_LLM_* env vars. `--runtime fake` is an offline
echo runtime for harness smoke checks; its numbers are not agent results.
"""

import argparse
import os
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

import yaml

from evals.runner import run_suite
from evals.runner.fake import EchoRuntime, StopSimulator
from evals.validate import validate_paths
from psa.domain import SystemUnderTest
from psa.runtime.ports import RuntimeFactory, UserSimulator
from psa.store import database_url
from psa.tracing import configure_tracing


def factories(runtime: str) -> tuple[RuntimeFactory, Callable[[], UserSimulator]]:
    if runtime == "fake":
        return EchoRuntime, StopSimulator
    # Imported lazily so `--runtime fake` and the harness tests never touch LLM config.
    from evals.simulator import LLMUserSimulator
    from psa.llm import client_from_env
    from psa.runtime.factory import build_runtime

    simulator_llm = client_from_env("SIM_LLM")
    return build_runtime, lambda: LLMUserSimulator(simulator_llm)


def model_labels(runtime: str) -> tuple[str, str]:
    """Agent and simulator model labels for the report and the resume fingerprint."""
    if runtime == "fake":
        return "fake", "scripted"
    labels = []
    for prefix in ("LLM", "SIM_LLM"):
        provider = os.environ.get(f"{prefix}_PROVIDER", "ollama").strip().lower()
        model = os.environ.get(f"{prefix}_MODEL", "").strip()
        if not model:
            raise SystemExit(f"{prefix}_MODEL is not set; a real run needs a model name")
        labels.append(f"{provider}:{model}")
    return labels[0], labels[1]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", choices=["regression", "full"], default="regression")
    parser.add_argument("--runtime", choices=["real", "fake"], default="real")
    parser.add_argument(
        "--systems",
        nargs="+",
        choices=[s.value for s in SystemUnderTest],
        default=["baseline", "guarded"],
    )
    parser.add_argument("--trials", type=int, default=1)
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--max-cost-usd", type=float, default=10)
    parser.add_argument("--run-id", default=None)
    parser.add_argument("--resume", action="store_true")
    args = parser.parse_args()
    if args.resume and not args.run_id:
        parser.error("--resume requires --run-id")
    scenarios, errors = validate_paths(Path("evals/scenarios"))
    if errors:
        parser.error("\n".join(errors))
    if args.suite != "full":
        ids = yaml.safe_load(Path(f"evals/suites/{args.suite}.yaml").read_text())["scenarios"]
        known = {s.id: s for s in scenarios}
        if len(set(ids)) != len(ids) or set(ids) - known.keys():
            parser.error("suite has duplicate or unknown IDs")
        scenarios = [known[i] for i in ids]
    run_id = args.run_id or datetime.now(UTC).strftime("run_%Y%m%d_%H%M%S_%f")
    agent_model, simulator_model = model_labels(args.runtime)
    configure_tracing("psa-evals")
    runtime_factory, simulator_factory = factories(args.runtime)
    report = run_suite(
        scenarios,
        systems=[SystemUnderTest(s) for s in args.systems],
        trials=args.trials,
        runtime_factory=runtime_factory,
        simulator_factory=simulator_factory,
        url=database_url(),
        policies_dir=Path("policies"),
        reports_dir=Path("evals/reports"),
        suite=args.suite,
        run_id=run_id,
        max_cost_usd=args.max_cost_usd,
        workers=args.workers,
        resume=args.resume,
        agent_model=agent_model,
        simulator_model=simulator_model,
    )
    note = "fake echo runtime, not agent results" if args.runtime == "fake" else "real runtime"
    print(f"Wrote evals/reports/{report.run_id}.json and .md; {note}")


if __name__ == "__main__":
    main()
