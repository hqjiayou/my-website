"""Issue #263：ClearToolResults 接入 build_agent / RunBudget。"""

from __future__ import annotations

from pydantic_ai.models.test import TestModel
from pydantic_ai.usage import UsageLimits

from agent_services.agent.compaction import build_clear_tool_results_capabilities
from agent_services.agent.runtime import (
    RunBudget,
    build_agent,
    run_budget_from_settings,
)
from agent_services.config import Settings


def test_build_capabilities_empty_when_disabled() -> None:
    assert build_clear_tool_results_capabilities(enabled=False) == []


def test_build_capabilities_empty_when_fraction_invalid() -> None:
    assert build_clear_tool_results_capabilities(enabled=True, max_fraction=0) == []
    assert build_clear_tool_results_capabilities(enabled=True, max_fraction=1.5) == []


def test_build_capabilities_returns_clear_tool_results() -> None:
    caps = build_clear_tool_results_capabilities(enabled=True, keep_pairs=2, max_fraction=0.85)
    assert len(caps) == 1
    assert type(caps[0]).__name__ == "ClearToolResults"
    assert caps[0].keep_pairs == 2
    assert caps[0].max_fraction == 0.85


def test_run_budget_from_settings_copies_clear_tool_flags() -> None:
    settings = Settings(
        agent_clear_tool_results_enabled=False,
        agent_clear_tool_results_keep_pairs=5,
        agent_clear_tool_results_max_fraction=0.7,
        _env_file=None,  # type: ignore[call-arg]
    )
    budget = run_budget_from_settings(settings)
    assert budget.clear_tool_results_enabled is False
    assert budget.clear_tool_results_keep_pairs == 5
    assert budget.clear_tool_results_max_fraction == 0.7


def test_build_agent_attaches_clear_tool_results_when_enabled() -> None:
    agent = build_agent(
        TestModel(),
        "sys",
        None,
        RunBudget(clear_tool_results_enabled=True, clear_tool_results_keep_pairs=2),
    )
    names = _leaf_capability_names(agent.root_capability)
    assert "ClearToolResults" in names


def test_build_agent_omits_compaction_when_disabled() -> None:
    agent = build_agent(
        TestModel(),
        "sys",
        None,
        RunBudget(clear_tool_results_enabled=False),
    )
    names = _leaf_capability_names(agent.root_capability)
    assert "ClearToolResults" not in names


def test_build_agent_does_not_register_summarizing_compaction() -> None:
    agent = build_agent(
        TestModel(),
        "sys",
        None,
        RunBudget(
            usage_limits=UsageLimits(request_limit=2),
            clear_tool_results_enabled=True,
        ),
    )
    names = _leaf_capability_names(agent.root_capability)
    assert "SummarizingCompaction" not in names
    assert "TieredCompaction" not in names
    assert "ClearToolResults" in names


def _leaf_capability_names(capability: object) -> set[str]:
    names = {type(capability).__name__}
    children = getattr(capability, "capabilities", None)
    if children:
        for child in children:
            names |= _leaf_capability_names(child)
    return names
