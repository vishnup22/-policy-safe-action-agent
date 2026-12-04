# AGENTS.md

Instructions for coding agents working in this repository.

- Design, invariants and evaluation method: `project_description.md`
- Detailed engineering guidance: `CLAUDE.md` (keep this file and `CLAUDE.md` consistent; if you change a rule in one, change it in the other)
- Roadmap: `TASKS.md` · Environment: `SETUP.md` · Workflow: `CONTRIBUTING.md`

## Project in one paragraph
**Policy-Safe Action Agent** is a customer-service agent for a fictional retailer (Larkspur Goods) that can issue refunds, cancel orders and change addresses but **cannot violate business policy**. The LLM only *proposes* actions; a deterministic, versioned policy engine *decides*; an executor runs approved actions idempotently; every step is written to an append-only event log and can be replayed. Success is measured by evals: a baseline agent (policy in the prompt) against the guarded agent (this architecture).

## Architecture invariants (never break)
1. The LLM never calls side-effecting tools directly. Guarded action tools (same names as the baseline's) only create proposals that the policy engine decides.
2. Policy decisions use facts from the system of record, never claims from the conversation.
3. Policies are versioned YAML in `policies/` with a closed operator set. No `eval()` / `exec()` / free-form expressions.
4. Decision precedence: `DENY > REQUIRE_VERIFICATION > REQUIRE_APPROVAL > ALLOW`; decisions return rule IDs and reason codes.
5. Every side-effecting action has an idempotency key; retries never duplicate effects.
6. The event log is append-only and records the policy version; replay reproduces the decision trace exactly.

If a task appears to require breaking one of these, stop and ask instead of working around it.

## Hard rules
- **Never edit a scenario's expected outcome or forbidden actions to make an eval pass.** Flag suspected bad scenarios in the PR description.
- **Synthetic data only.** No real names, emails, addresses or PII.
- **Stripe test mode only** (`sk_test_…`). Code must refuse to start with a live key.
- **No secrets in the repo.** Use `.env` (gitignored); keep `.env.example` current.
- **No hardcoded model IDs.** Provider and model come from `LLM_PROVIDER` / `LLM_MODEL`.
- Don't add anything from the out-of-scope list (`project_description.md` §7) without approval.

## Git workflow
```
feature branch ──PR──► dev ──release PR──► main
```
- Branch from the latest `dev`; never commit directly to `dev` or `main`; never force-push shared branches.
- Prefixes: `feat/`, `fix/`, `test/`, `eval/`, `ui/`, `docs/`, `chore/`, `ci/`; name as `<prefix>/<short-name>`.
- Conventional Commits: `feat:`, `fix:`, `test:`, `docs:`, `chore:`, `ci:`, `refactor:`.
- PRs target `dev` (`gh pr create --base dev`) and are squash-merged.
- One task per branch, one task at a time. Check `git branch -a` and open PRs before starting.
- `main` and `dev` are protected: the Python, Web and Docker CI checks must pass, and force-pushes and deletion are blocked. `main` only takes pull requests.

## Stack
Python 3.12 (uv), Pydantic v2, LangGraph, FastAPI, SQLAlchemy 2 + Alembic, Postgres, MCP, Stripe test mode, OpenTelemetry, pytest, ruff, pyright · Next.js + TypeScript for `web/` · Docker images and compose in `infra/`.

## Commands
See `CLAUDE.md` → Commands, or `SETUP.md` → Everyday commands.

## Definition of done
Lint, types and tests pass; relevant eval suite run with numbers in the PR; docs updated if behavior changed; `TASKS.md` updated; no invariant broken.
