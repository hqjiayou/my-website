"""Issue #269：全局预算硬上限执行（rollout / proposer 调用 / 墙钟截止）。

需 ``uv run --with`` 固定 SHA（同 test_harness2_offline）。
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.usage import UsageLimits

from agent_services.agent.harness import default_harness_directory
from agent_services.agent.runtime import RunBudget
from agent_services.evals.harness2.budget import (
    BUDGET_ERROR_CODE,
    DEFAULT_MAX_PROPOSER_CALLS,
    DEFAULT_MAX_ROLLOUTS,
    OptimizationBudget,
    OptimizationBudgetExhausted,
)

harness2 = pytest.importorskip("harness2")


def _echo_model() -> FunctionModel:
    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[TextPart("Plan with todos, then answer from tools.")])

    return FunctionModel(respond)


def _adapter(tmp_path: Path, budget: OptimizationBudget | None, **kwargs):  # noqa: ANN202
    from agent_services.evals.harness2.adapter import OfflineChatAdapter

    return OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=Path(default_harness_directory()),
        optimization_budget=budget,
        **kwargs,
    )


def _two_task_catalog() -> list[dict[str, str]]:
    return [
        {"id": "guidance-1", "prompt": "First multi-step site procedure."},
        {"id": "guidance-2", "prompt": "Second multi-step site procedure."},
    ]


# ---------------------------------------------------------------- budget 本体


def test_budget_consume_caps_and_snapshot() -> None:
    now = [100.0]
    budget = OptimizationBudget(
        max_rollouts=2,
        max_proposer_calls=1,
        deadline_seconds=10.0,
        _clock=lambda: now[0],
    )
    assert budget.try_consume_rollout() is True
    assert budget.try_consume_rollout() is True
    assert budget.try_consume_rollout() is False
    assert budget.exhausted_reason() == "rollouts"
    with pytest.raises(OptimizationBudgetExhausted) as excinfo:
        budget.raise_if_exhausted()
    assert excinfo.value.reason == "rollouts"

    assert budget.try_consume_proposer_call() is True
    assert budget.try_consume_proposer_call() is False

    snap = budget.snapshot()
    assert snap["used_rollouts"] == 2
    assert snap["used_proposer_calls"] == 1
    assert snap["max_rollouts"] == 2
    assert snap["expired"] is False
    assert snap["remaining_seconds"] == pytest.approx(10.0)

    now[0] = 111.0
    assert budget.expired() is True
    assert budget.exhausted_reason() == "deadline"
    # 过期后两类 consume 一律拒绝。
    assert budget.try_consume_rollout() is False
    assert budget.try_consume_proposer_call() is False


def test_budget_zero_deadline_expires_immediately_and_validation() -> None:
    assert OptimizationBudget(deadline_seconds=0).expired() is True
    assert OptimizationBudget(max_rollouts=0).exhausted_reason() == "rollouts"
    with pytest.raises(ValueError):
        OptimizationBudget(max_rollouts=-1)
    with pytest.raises(ValueError):
        OptimizationBudget(deadline_seconds=-1.0)


# ---------------------------------------------------------------- adapter 层


def test_adapter_budget_zero_never_runs_chat(tmp_path: Path) -> None:
    """max_rollouts=0：execute 不调 run_chat，落 BUDGET_EXCEEDED 且关断。"""
    from agent_services.evals.harness2.adapter import read_run_status

    adapter = _adapter(tmp_path, OptimizationBudget(max_rollouts=0))

    def _boom(*_a: object, **_k: object) -> object:
        raise AssertionError("run_chat must not be called when budget is exhausted")

    adapter._run_chat_sync = _boom  # type: ignore[method-assign]
    try:
        run_dir = adapter.execute("guidance-1", None, "run-budget-0")
    finally:
        adapter.async_runner.close()

    status = read_run_status(run_dir)
    assert status["ok"] is False
    assert status["error_code"] == BUDGET_ERROR_CODE
    assert status["usage"] == {}
    assert adapter.delivered(run_dir) is False
    assert adapter.score(run_dir, "guidance-1") is None


def test_adapter_budget_allows_up_to_cap_then_blocks(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import read_run_status

    budget = OptimizationBudget(max_rollouts=1)
    adapter = _adapter(tmp_path, budget)
    try:
        first = adapter.execute("guidance-1", None, "run-1")
        second = adapter.execute("guidance-1", None, "run-2")
    finally:
        adapter.async_runner.close()

    assert read_run_status(first)["ok"] is True
    assert adapter.delivered(first) is True
    assert read_run_status(second)["error_code"] == BUDGET_ERROR_CODE
    assert adapter.delivered(second) is False
    assert budget.used_rollouts == 1


# ---------------------------------------------------------------- proposer 层


def test_proposer_budget_exhausted_raises_before_model_call(tmp_path: Path) -> None:
    from harness2.core.proposer import ProposerError

    from agent_services.evals.harness2.proposer import (
        ModelOfflineProposer,
        OfflineProposerError,
    )

    prop = ModelOfflineProposer(
        _echo_model(),
        optimization_budget=OptimizationBudget(max_proposer_calls=0),
    )
    try:
        with pytest.raises(OfflineProposerError):
            prop._run_model(mission="m", evidence="", current_guidance="g")
        with pytest.raises(OfflineProposerError):
            prop._run_model_passthrough(mission="m", evidence="")
        # 被预算拦下的调用不计 model_calls。
        assert prop.model_calls == 0

        # 经 call() 统一映射为上游 ProposerError（select 透传路径）。
        ctx = tmp_path / "context"
        harness = ctx / "harness"
        harness.mkdir(parents=True)
        (harness / "background.md").write_text("bg", encoding="utf-8")
        (harness / "guardrails.md").write_text("gr", encoding="utf-8")
        (harness / "tool_guidance.md").write_text("# Tool guidance\n", encoding="utf-8")
        (ctx / "task.md").write_text("task\n", encoding="utf-8")
        with pytest.raises(ProposerError):
            prop.call("Pick one.", ctx, "select.seq1")
    finally:
        prop.async_runner.close()


# ---------------------------------------------------------------- stream 层


@pytest.mark.asyncio
async def test_task_stream_expired_budget_skips_all_tasks(tmp_path: Path) -> None:
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.task_stream import run_offline_task_stream

    prod = Path(default_harness_directory())
    adapter = _adapter(
        tmp_path, None, task_catalog=_two_task_catalog()
    )
    skipped: list[str] = []
    try:
        reports = await run_offline_task_stream(
            adapter,
            DeterministicOfflineProposer(),
            ["guidance-1", "guidance-2"],
            work_dir=tmp_path / "work",
            production_harness=prod,
            library=None,
            retain_library=False,
            k=1,
            budget=OptimizationBudget(deadline_seconds=0),
            skipped_out=skipped,
        )
    finally:
        adapter.async_runner.close()

    assert reports == []
    assert skipped == ["guidance-1", "guidance-2"]


@pytest.mark.asyncio
async def test_task_stream_rollout_cap_skips_second_task(tmp_path: Path) -> None:
    """第一题把 rollout 上限耗尽 → 第二题不再开启、进 skipped 列表。"""
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.task_stream import run_offline_task_stream

    prod = Path(default_harness_directory())
    budget = OptimizationBudget(max_rollouts=2)
    adapter = _adapter(tmp_path, budget, task_catalog=_two_task_catalog())
    skipped: list[str] = []
    try:
        reports = await run_offline_task_stream(
            adapter,
            DeterministicOfflineProposer(),
            ["guidance-1", "guidance-2"],
            work_dir=tmp_path / "work",
            production_harness=prod,
            library=None,
            retain_library=False,
            k=1,
            budget=budget,
            skipped_out=skipped,
        )
    finally:
        adapter.async_runner.close()

    assert [report.task_id for report in reports] == ["guidance-1"]
    assert skipped == ["guidance-2"]
    assert budget.used_rollouts == 2


# ---------------------------------------------------------------- 全链不回归


def test_full_chain_within_budget_reports_snapshot(tmp_path: Path) -> None:
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.runner import run_sequential_k1_sync

    prod = Path(default_harness_directory())
    budget = OptimizationBudget()
    adapter = _adapter(tmp_path, budget)
    try:
        report = run_sequential_k1_sync(
            adapter,
            DeterministicOfflineProposer(),
            task_id="guidance-1",
            k=1,
            work_dir=tmp_path / "work",
            production_harness=prod,
            budget=budget,
        )
    finally:
        adapter.async_runner.close()

    assert report.ok
    assert report.selection_failed is False
    assert report.budget["max_rollouts"] == DEFAULT_MAX_ROLLOUTS
    assert report.budget["max_proposer_calls"] == DEFAULT_MAX_PROPOSER_CALLS
    assert report.budget["used_rollouts"] >= 2
    # 确定性 proposer 不走模型路径，proposer 维度消耗为 0。
    assert report.budget["used_proposer_calls"] == 0
    assert report.budget["exhausted_reason"] is None

    out = tmp_path / "report.json"
    report.write_json(out)
    payload = json.loads(out.read_text(encoding="utf-8"))
    assert payload["budget"]["used_rollouts"] == report.budget["used_rollouts"]


def test_cli_budget_flags_parse() -> None:
    from agent_services.evals.harness2.run_offline import _parser

    args = _parser().parse_args([])
    assert args.max_rollouts == DEFAULT_MAX_ROLLOUTS
    assert args.max_proposer_calls == DEFAULT_MAX_PROPOSER_CALLS
    assert args.deadline_seconds is None

    args = _parser().parse_args(
        ["--max-rollouts", "3", "--max-proposer-calls", "4", "--deadline-seconds", "5"]
    )
    assert args.max_rollouts == 3
    assert args.max_proposer_calls == 4
    assert args.deadline_seconds == 5.0


# ---------------------------------------------------------------- #275 加固批


def test_budget_rejects_non_finite_deadline() -> None:
    """非有限 deadline 拒绝（#275 L-20）：nan/inf 不许穿过校验变「永不截止」。"""
    for bad in (float("nan"), float("inf"), float("-inf")):
        with pytest.raises(ValueError):
            OptimizationBudget(deadline_seconds=bad)


def test_adapter_deadline_exhaustion_uses_deadline_error_code(tmp_path: Path) -> None:
    """墙钟截止耗尽（#275 L-27）：落 DEADLINE_EXCEEDED，与计数耗尽分开归因。"""
    from agent_services.evals.harness2.adapter import read_run_status
    from agent_services.evals.harness2.budget import DEADLINE_ERROR_CODE

    adapter = _adapter(tmp_path, OptimizationBudget(deadline_seconds=0))
    try:
        run_dir = adapter.execute("guidance-1", None, "run-deadline")
    finally:
        adapter.async_runner.close()

    status = read_run_status(run_dir)
    assert status["ok"] is False
    assert status["error_code"] == DEADLINE_ERROR_CODE == "DEADLINE_EXCEEDED"
    assert status["error_code"] != BUDGET_ERROR_CODE
    assert adapter.delivered(run_dir) is False


def test_adapter_rollout_timeout_lands_timeout_status(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """rollout 总超时（#275 M-06）：run_chat 挂起时 execute 落 TIMEOUT 状态返回。"""
    import asyncio

    import agent_services.evals.harness2.adapter as adapter_module
    from agent_services.evals.harness2.adapter import (
        DEFAULT_ROLLOUT_TIMEOUT_SECONDS,
        read_run_status,
    )

    assert DEFAULT_ROLLOUT_TIMEOUT_SECONDS == 300.0

    async def _hanging_run_chat(*_args: object, **_kwargs: object) -> object:
        await asyncio.sleep(60)
        raise AssertionError("unreachable: bridge timeout must fire first")

    monkeypatch.setattr(adapter_module, "run_chat", _hanging_run_chat)
    adapter = _adapter(tmp_path, None, rollout_timeout_seconds=0.2)
    try:
        run_dir = adapter.execute("guidance-1", None, "run-timeout")
    finally:
        adapter.async_runner.close()

    status = read_run_status(run_dir)
    assert status["ok"] is False
    assert status["error_code"] == "TIMEOUT"
    assert adapter.delivered(run_dir) is False
    assert adapter.score(run_dir, "guidance-1") is None
    # L-13：三件套齐全且无原子写临时文件残留。
    assert (run_dir / "answer.txt").is_file()
    assert (run_dir / "trajectory.md").is_file()
    assert not list(run_dir.glob(".*.tmp"))


def test_adapter_exception_path_writes_error_status(tmp_path: Path) -> None:
    """execute 异常路径（#275 L-12）：先落 error 状态再上抛，run_dir 不留空目录。"""
    from agent_services.evals.harness2.adapter import read_run_status

    adapter = _adapter(tmp_path, None)

    def _boom(*_a: object, **_k: object) -> object:
        raise RuntimeError("kaboom-infra")

    adapter._run_chat_sync = _boom  # type: ignore[method-assign]
    try:
        with pytest.raises(RuntimeError, match="kaboom-infra"):
            adapter.execute("guidance-1", None, "run-boom")
    finally:
        adapter.async_runner.close()

    run_dir = tmp_path / "offline" / "executions" / "run-boom"
    status = read_run_status(run_dir)
    assert status["ok"] is False
    assert status["error_code"] == "EXTERNAL_DEPENDENCY_BLOCKED"
    assert "kaboom-infra" in status["error"]
    assert adapter.delivered(run_dir) is False
    assert adapter.score(run_dir, "guidance-1") is None
