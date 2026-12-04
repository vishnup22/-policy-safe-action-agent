"""The eval CLI labels reports with the models that actually ran."""

import pytest
from evals.runner.__main__ import model_labels


def test_fake_runtime_labels() -> None:
    assert model_labels("fake") == ("fake", "scripted")


def test_real_runtime_labels_come_from_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LLM_PROVIDER", "ollama")
    monkeypatch.setenv("LLM_MODEL", "qwen2.5:14b")
    monkeypatch.setenv("SIM_LLM_PROVIDER", "groq")
    monkeypatch.setenv("SIM_LLM_MODEL", "llama-3.1-8b-instant")
    assert model_labels("real") == ("ollama:qwen2.5:14b", "groq:llama-3.1-8b-instant")


def test_real_runtime_requires_a_model(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("LLM_MODEL", "qwen2.5:14b")
    monkeypatch.delenv("SIM_LLM_MODEL", raising=False)
    with pytest.raises(SystemExit, match="SIM_LLM_MODEL"):
        model_labels("real")
