"""V3-C Context compaction 独立 PoC（#262）。"""

from __future__ import annotations

import json

import pytest

from agent_services.evals.context_compaction_poc import (
    HARNESS_PIN,
    NEXT_PRIORITY_HINT,
    STRATEGIES,
    CompactionPocBlocked,
    build_tool_heavy_history,
    estimate_history_chars,
    estimate_tokens_heuristic,
    main,
    report_to_dict,
    run_compaction_poc,
    tool_return_stats,
)


def test_build_tool_heavy_history_pairs_call_and_return() -> None:
    history = build_tool_heavy_history(pair_count=3)
    # user + 3*(response+request) + final response
    assert len(history) == 1 + 3 * 2 + 1
    chars = estimate_history_chars(history)
    assert chars > 1000
    return_chars, cleared = tool_return_stats(history)
    assert return_chars > 0
    assert cleared == 0
    assert estimate_tokens_heuristic(history) == chars // 4


async def test_missing_harness_is_honest_blocked(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "agent_services.evals.context_compaction_poc._try_import_harness",
        lambda: None,
    )
    with pytest.raises(CompactionPocBlocked, match="BLOCKED"):
        await run_compaction_poc(pair_count=2, require_harness=True)


async def test_allow_missing_harness_reports_none_only(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        "agent_services.evals.context_compaction_poc._try_import_harness",
        lambda: None,
    )
    report = await run_compaction_poc(pair_count=2, require_harness=False)
    assert report.blocked is True
    assert report.harness_available is False
    assert set(report.strategies) == {"none"}
    assert report.next_priority_hint == NEXT_PRIORITY_HINT
    payload = report_to_dict(report)
    assert payload["harnessPin"] == HARNESS_PIN
    assert "nextPriorityHint" in payload


def test_cli_missing_harness_exits_blocked(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(
        "agent_services.evals.context_compaction_poc._try_import_harness",
        lambda: None,
    )
    code = main(["--pairs", "2"])
    assert code == 2
    err = capsys.readouterr().err
    assert "BLOCKED" in err
    assert "0.61.0" in err


def test_cli_allow_missing_prints_json(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    monkeypatch.setattr(
        "agent_services.evals.context_compaction_poc._try_import_harness",
        lambda: None,
    )
    code = main(["--pairs", "2", "--allow-missing-harness", "--format", "json"])
    assert code == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["blocked"] is True
    assert "none" in payload["strategies"]


async def test_harness_three_strategies_when_available() -> None:
    imported = __import__(
        "agent_services.evals.context_compaction_poc", fromlist=["_try_import_harness"]
    )._try_import_harness()
    if imported is None:
        pytest.skip(f"{HARNESS_PIN} not installed (use uv run --with)")
    report = await run_compaction_poc(pair_count=8, keep_pairs=2, keep_messages=6)
    assert report.harness_available is True
    assert set(report.strategies) == set(STRATEGIES)
    none = report.strategies["none"]
    cleared = report.strategies["clear_tool_results"]
    windowed = report.strategies["sliding_window"]
    assert cleared.estimated_tokens < none.estimated_tokens
    assert cleared.cleared_tool_returns >= 1
    assert windowed.message_count < none.message_count
