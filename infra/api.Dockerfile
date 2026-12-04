FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.11 /uv /usr/local/bin/uv

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_DEV=1

COPY pyproject.toml uv.lock project_description.md ./
RUN uv sync --frozen --no-install-project

COPY alembic.ini ./
COPY alembic alembic
COPY policies policies
COPY evals evals
COPY src src
RUN uv sync --frozen

ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8000
CMD ["uvicorn", "psa.api.main:app", "--host", "0.0.0.0", "--port", "8000"]
