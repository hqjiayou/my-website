"""Issue #266：官方 Selection/Reflection/Library 接入与全 rollout 状态语义。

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
from agent_services.evals.harness2.hashing import dir_sha256
from agent_services.evals.harness2.proposer import DeterministicOfflineProposer

harness2 = pytest.importorskip("harness2")
pytest.importorskip("harness2.core.selection")
pytest.importorskip("harness2.core.library")

_H0B_MARKER = "<!-- harness2-h0b: prefer todo before multi-step tool chains -->"

_EXPERIENCE_TEXT = (
    "<experience>\n"
    "cue: multi-step site procedure where several tool calls must be sequenced\n"
    "lesson: in tool_guidance.md, require todo planning before long tool chains\n"
    "evidence: adopted candidate trajectory plans with todos first, base does not\n"
    "confidence: high\n"
    "</experience>"
)


def _echo_model() -> FunctionModel:
    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[TextPart("Plan with todos, then answer from tools.")])

    return FunctionModel(respond)


def _upstream_library(tmp_path: Path):
    from harness2.core.library import Library

    from agent_services.evals.harness2.surface import platform_surface

    return Library(
        root=tmp_path / "lib",
        domain="site-ops",
        surface=platform_surface(),
    )


def _write_run_dir(base: Path, name: str, *, ok: bool, error_code: str | None) -> Path:
    run_dir = base / name
    run_dir.mkdir(parents=True)
    (run_dir / "answer.txt").write_text("some answer body", encoding="utf-8")
    (run_dir / "status.json").write_text(
        json.dumps({"ok": ok, "error_code": error_code, "usage": {}}),
        encoding="utf-8",
    )
    return run_dir


@pytest.mark.parametrize(
    "error_code",
    ["AGENT_BUDGET_EXCEEDED", "EXTERNAL_DEPENDENCY_BLOCKED", "PROVIDER_ERROR"],
)
def test_blocked_status_never_delivered_or_scored(
    tmp_path: Path, error_code: str
) -> None:
    """status.ok 为假 → delivered/score 一律关断，不分 error_code（#266 UoW2）。"""
    from agent_services.evals.harness2.adapter import OfflineChatAdapter

    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        source_harness=Path(default_harness_directory()),
    )
    try:
        blocked = _write_run_dir(tmp_path, "run-blocked", ok=False, error_code=error_code)
        assert adapter.delivered(blocked) is False
        assert adapter.score(blocked, "guidance-1") is None

        fine = _write_run_dir(tmp_path, "run-ok", ok=True, error_code=None)
        assert adapter.delivered(fine) is True
        assert adapter.score(fine, "guidance-1") is not None
    finally:
        adapter.async_runner.close()


def test_runner_selection_picks_chosen_tree_diff(tmp_path: Path) -> None:
    """k=1 全链：trivial_selection 选中 c1，candidate_diff 以选中树为准。"""
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.runner import run_sequential_k1_sync

    prod = Path(default_harness_directory())
    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=prod,
    )
    try:
        report = run_sequential_k1_sync(
            adapter,
            DeterministicOfflineProposer(),
            task_id="guidance-1",
            k=1,
            work_dir=tmp_path / "work",
            production_harness=prod,
        )
    finally:
        adapter.async_runner.close()

    assert report.ok
    assert report.selection_failed is False
    assert report.chosen_label == "c1"
    assert report.selection["chosen_label"] == "c1"
    assert report.selection["ok"] is True
    assert report.candidates["c1"].delivered is True
    assert "tool_guidance.md" in report.candidate_diff
    assert "harness2-h0a" in report.candidate_diff["tool_guidance.md"]
    assert report.kept_base is False


@pytest.mark.asyncio
async def test_blocked_candidate_dropped_and_no_library_entry(tmp_path: Path) -> None:
    """候选 rollout 被 blocked → Selection dropped、selection_failed、库无新条目。"""
    from agent_services.evals.harness2.adapter import (
        OfflineChatAdapter,
        ProbeChatResult,
    )
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.task_stream import run_offline_task_stream

    prod = Path(default_harness_directory())
    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=prod,
    )
    adapter._run_chat_sync = lambda *_a, **_k: ProbeChatResult(  # type: ignore[method-assign]
        reply_text="budget exceeded",
        ok=False,
        error_code="AGENT_BUDGET_EXCEEDED",
    )
    library = _upstream_library(tmp_path)
    try:
        reports = await run_offline_task_stream(
            adapter,
            DeterministicOfflineProposer(),
            ["guidance-1"],
            work_dir=tmp_path / "work",
            production_harness=prod,
            library=library,
            retain_library=True,
            k=1,
        )
    finally:
        adapter.async_runner.close()

    assert len(reports) == 1
    report = reports[0]
    assert report.selection_failed is True
    assert report.selection["ok"] is False
    assert "c1" in report.selection["dropped"]
    assert report.candidate_diff == {}
    # 失败不得伪装成 KEEP_BASE。
    assert report.kept_base is False
    assert library.entries() == []


class _ExperienceProposer(DeterministicOfflineProposer):
    """Deterministic 编辑 + experience 会话返回完整 EXPERIENCE 块。"""

    def _edit(self, mission, root, label):  # noqa: ANN001, ANN202 — 与基类签名一致
        if label.startswith("experience."):
            return None, _EXPERIENCE_TEXT
        return super()._edit(mission, root, label)


@pytest.mark.asyncio
async def test_experience_block_retained_missing_block_skipped(tmp_path: Path) -> None:
    """reflect 产出三字段经验才落盘；无 EXPERIENCE 块则不落盘（#266 UoW4/6）。"""
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.task_stream import run_offline_task_stream

    prod = Path(default_harness_directory())
    catalog = [
        {"id": "t1", "prompt": "First multi-step site procedure"},
        {"id": "t2", "prompt": "Second multi-step site procedure"},
    ]

    async def _run_stream(proposer, lib_dir_name: str):  # noqa: ANN001, ANN202
        adapter = OfflineChatAdapter(
            tmp_path / f"offline-{lib_dir_name}",
            model=_echo_model(),
            budget=RunBudget(
                usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)
            ),
            source_harness=prod,
            task_catalog=catalog,
        )
        from harness2.core.library import Library

        from agent_services.evals.harness2.surface import platform_surface

        library = Library(
            root=tmp_path / lib_dir_name,
            domain="site-ops",
            surface=platform_surface(),
        )
        try:
            reports = await run_offline_task_stream(
                adapter,
                proposer,
                ["t1", "t2"],
                work_dir=tmp_path / f"work-{lib_dir_name}",
                production_harness=prod,
                library=library,
                retain_library=True,
                k=1,
            )
        finally:
            adapter.async_runner.close()
        return reports, library

    # 有 EXPERIENCE 块：t1 落盘一条，条目含完整选中树。
    reports, library = await _run_stream(_ExperienceProposer(), "lib-yes")
    assert all(r.ok for r in reports)
    assert "t1" in library.entries()
    exp_text = (library.entry_dir("t1") / "EXPERIENCE.md").read_text(encoding="utf-8")
    assert "cue" in exp_text and "lesson" in exp_text and "evidence" in exp_text
    tree = library.tree_of("t1")
    assert "harness2-h0a" in tree["tool_guidance.md"]

    # 无 EXPERIENCE 块（Deterministic 对 experience 会话回 NO_ENTRY）：不落盘。
    _reports2, library2 = await _run_stream(DeterministicOfflineProposer(), "lib-no")
    assert library2.entries() == []


@pytest.mark.asyncio
async def test_offline_task_stream_smoke_does_not_retain(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.task_stream import run_offline_task_stream

    prod = Path(default_harness_directory())
    catalog = [
        {"id": "s1", "prompt": "First multi-step site procedure"},
        {"id": "s2", "prompt": "Second multi-step site procedure"},
    ]
    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=prod,
        task_catalog=catalog,
    )
    library = _upstream_library(tmp_path)
    try:
        reports = await run_offline_task_stream(
            adapter,
            DeterministicOfflineProposer(),
            ["s1", "s2"],
            work_dir=tmp_path / "work",
            production_harness=prod,
            library=library,
            retain_library=True,
            k=1,
            smoke=True,
        )
    finally:
        adapter.async_runner.close()

    assert len(reports) == 2
    assert all(r.smoke for r in reports)
    assert library.entries() == []


@pytest.mark.asyncio
async def test_second_task_evidence_includes_first_experience(tmp_path: Path) -> None:
    """关键：两题串跑后，第二题模型证据含第一题 EXPERIENCE（官方 Library 闭环）。"""
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.async_bridge import PersistentAsyncRunner
    from agent_services.evals.harness2.proposer import ModelOfflineProposer
    from agent_services.evals.harness2.task_stream import run_offline_task_stream

    captured: list[str] = []

    def respond(messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        blob = ""
        for message in messages:
            for part in getattr(message, "parts", ()):
                content = getattr(part, "content", None)
                if isinstance(content, str):
                    blob += content
        # experience 透传会话：mission 要求 <experience> 块，原样回块。
        if "THE ONE LESSON THAT TRANSFERS" in blob:
            return ModelResponse(parts=[TextPart(_EXPERIENCE_TEXT)])
        if "KEEP_BASE" in blob and "<tool_guidance.md>" in blob:
            captured.append(blob)
            body = (
                "# Tool guidance\n\n"
                "Plan multi-step site work with todo tools before long chains.\n\n"
                f"{_H0B_MARKER}\n"
            )
            text = (
                f"<tool_guidance.md>\n{body}</tool_guidance.md>\n"
                "<notes>Strengthen todo-first guidance from base trajectory.</notes>"
            )
            return ModelResponse(parts=[TextPart(text)])
        return ModelResponse(parts=[TextPart("Plan with todos, then answer from tools.")])

    prod = Path(default_harness_directory())
    before = dir_sha256(prod)
    model = FunctionModel(respond)
    async_runner = PersistentAsyncRunner(name="harness2-lib-evidence")
    catalog = [
        {"id": "t1", "prompt": "First multi-step cafe procedure"},
        {"id": "t2", "prompt": "Second multi-step cafe procedure"},
    ]
    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=model,
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=prod,
        task_catalog=catalog,
        async_runner=async_runner,
    )
    library = _upstream_library(tmp_path)
    try:
        reports = await run_offline_task_stream(
            adapter,
            ModelOfflineProposer(model, async_runner=async_runner),
            ["t1", "t2"],
            work_dir=tmp_path / "work",
            production_harness=prod,
            library=library,
            retain_library=True,
            k=1,
        )
    finally:
        async_runner.close()

    assert len(reports) == 2
    assert dir_sha256(prod) == before
    assert "t1" in library.entries()
    # 第二题及之后的 propose 调用应装入 library 证据。
    assert any("library/INDEX.md" in blob for blob in captured)
    assert any(
        "t1" in blob and ("EXPERIENCE" in blob or "cue" in blob.lower()) for blob in captured
    )


def test_offline_library_module_removed() -> None:
    """自研 reflect_adoption_offline / OfflineLibrary 必须已移除（#266 UoW4/6）。"""
    import importlib.util

    try:
        spec = importlib.util.find_spec(
            "agent_services.evals.harness2.offline_library"
        )
    except ModuleNotFoundError:
        spec = None
    assert spec is None

    import agent_services.evals.harness2.task_stream as task_stream

    assert not hasattr(task_stream, "reflect_adoption_offline")
    assert not hasattr(task_stream, "OfflineLibrary")
    assert not hasattr(task_stream, "has_experience")


class _K2Proposer(DeterministicOfflineProposer):
    """k=2 假 proposer：compose 给每个 final 盖阶段标记；select 会话选 c2。

    Deterministic 的 compose 编辑对 c1/c2 会得到同一棵树（MARKER 已
    存在即不再追加），无法区分被选中者；这里给 compose 产物加 final
    专属标记，使 c1/c2 两棵 final 树内容不同。select 回复按上游
    ``assign_ids`` 的匿名映射，选 TARGET 对应的匿名 id。
    """

    TARGET = "c2"

    def _edit(self, mission, root, label):  # noqa: ANN001, ANN202 — 与基类签名一致
        if label.startswith("select."):
            from harness2.core.selection import assign_ids

            id_map = assign_ids(
                ["c1", "c2"], task_id="guidance-1", k=2, mode="seq"
            )
            anon = next(a for a, lbl in id_map.items() if lbl == self.TARGET)
            return (
                None,
                f"```choice\n{anon}\n```\n<why>k2 fixture picks {self.TARGET}</why>",
            )
        workspace, text = super()._edit(mission, root, label)
        head = label.split(".", 1)[0]
        if head in {"c1", "c2"} and workspace is not None:
            guidance = self.read_text(workspace, "tool_guidance.md")
            marker = f"\n<!-- final:{head} -->\n"
            if marker.strip() not in guidance:
                self.write_text(
                    workspace, "tool_guidance.md", guidance.rstrip() + marker
                )
        return workspace, text


def test_runner_k2_selection_uses_chosen_tree_diff(tmp_path: Path) -> None:
    """k=2 全链（#273 D2）：run_selection 真选，candidate_diff 取被选中者。

    此前全仓只有 k=1 用例（trivial_selection，不经 selector 会话）；
    本例让 selector 会话明确选 c2，断言报告的 chosen 与 diff 来源一致。
    """
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.runner import run_sequential_k1_sync

    prod = Path(default_harness_directory())
    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=prod,
    )
    try:
        report = run_sequential_k1_sync(
            adapter,
            _K2Proposer(),
            task_id="guidance-1",
            k=2,
            work_dir=tmp_path / "work",
            production_harness=prod,
        )
    finally:
        adapter.async_runner.close()

    assert report.ok
    assert report.finals == ["c1", "c2"]
    assert set(report.candidates) == {"c1", "c2"}
    assert report.selection_failed is False
    assert report.selection["ok"] is True
    # 真选择，而非 selector 失败后 _fallback 的兜底。
    assert report.selection["fallback"] is False
    assert report.chosen_label == "c2"
    assert report.selection["chosen_label"] == "c2"
    chosen_id = report.selection["chosen_id"]
    assert report.selection["id_map"][chosen_id] == "c2"
    # diff 必须来自 c2 的树：只有 c2 含 final:c2 标记（c1 树没有）；
    # c2 树以 c1 树为起点继续编辑，故 final:c1 亦在。
    diff = report.candidate_diff["tool_guidance.md"]
    assert "final:c1" in diff
    assert "final:c2" in diff
    assert report.chosen_tree is not None
    assert "final:c2" in report.chosen_tree["tool_guidance.md"]
    assert report.kept_base is False
