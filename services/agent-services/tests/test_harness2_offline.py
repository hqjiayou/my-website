"""Issue #257 H0a / #258 H0b：Harness² 离线 Core 兼容（需 ``uv run --with`` 固定 SHA）。"""

from __future__ import annotations

import copy
import hashlib
import json
import os
import re
import sys
from pathlib import Path

import pytest
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.usage import UsageLimits

from agent_services.agent.harness import default_harness_directory
from agent_services.agent.runtime import RunBudget
from agent_services.config import Settings
from agent_services.evals.harness2.constants import (
    HARNESS2_FORBIDDEN_MODULES,
    HARNESS2_PINNED_SHA,
    HARNESS2_UV_WITH_SPEC,
)
from agent_services.evals.harness2.hashing import dir_sha256
from agent_services.evals.harness2.validate import (
    collect_tree_problems,
    normalize_tree_key,
)

harness2 = pytest.importorskip("harness2")
pytest.importorskip("harness2.core.recursion")
pytest.importorskip("harness2.core.tree")
pytest.importorskip("harness2.core.spec")
pytest.importorskip("harness2.core.proposer")
pytest.importorskip("harness2.core.ledger")
pytest.importorskip("harness2.core.context")
pytest.importorskip("harness2.core.prompts")


def _echo_model() -> FunctionModel:
    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[TextPart("Plan with todos, then answer from tools.")])

    return FunctionModel(respond)


def test_pinned_sha_and_uv_with_spec() -> None:
    assert HARNESS2_PINNED_SHA == "6868817518876de8fd170c6a8354daca273b6191"
    assert HARNESS2_PINNED_SHA in HARNESS2_UV_WITH_SPEC
    assert "litellm" not in HARNESS2_UV_WITH_SPEC
    assert ".[bridge]" not in HARNESS2_UV_WITH_SPEC


def test_import_does_not_mutate_environ_or_load_forbidden() -> None:
    before = copy.deepcopy(dict(os.environ))
    # 再导一次本仓模块 + 白名单 core；environ 必须不变。
    import harness2.core.context as _ctx
    import harness2.core.ledger as _ledger
    import harness2.core.library as _library
    import harness2.core.prompts as _prompts
    import harness2.core.recursion as _recursion
    import harness2.core.selection as _selection
    import harness2.core.spec as _spec
    import harness2.core.tree as _tree

    import agent_services.evals.harness2.adapter as _adapter
    import agent_services.evals.harness2.runner as _runner
    import agent_services.evals.harness2.task_stream as _task_stream

    assert dict(os.environ) == before
    for name in HARNESS2_FORBIDDEN_MODULES:
        assert name not in sys.modules, f"forbidden module loaded: {name}"
    assert "litellm" not in sys.modules
    # 触及导入，避免未使用告警
    assert _adapter.OfflineChatAdapter is not None
    assert _library.Library is not None
    assert _selection.run_selection is not None
    assert _task_stream.run_offline_task_stream is not None
    assert _runner.run_sequential_k1 is not None
    assert _recursion.run_sequential is not None
    assert _tree.SurfaceSpec is not None
    assert _spec.BenchSpec is not None
    assert _ledger.expected_rollouts(1) == 4
    assert _ctx.assert_no_leak_paths is not None
    assert _prompts.propose is not None


def test_normalize_tree_key_windows_and_traversal() -> None:
    assert normalize_tree_key(r"tool_guidance.md") == "tool_guidance.md"
    assert normalize_tree_key(r"foo\bar.md") == "foo/bar.md"
    with pytest.raises(ValueError, match="escapes"):
        normalize_tree_key("../secret.md")
    with pytest.raises(ValueError, match="escapes"):
        normalize_tree_key(r"..\secret.md")
    with pytest.raises(ValueError, match="escapes"):
        normalize_tree_key("/etc/passwd")


def test_validate_tree_rejects_unauthorized_paths() -> None:
    base = {
        "background.md": "bg",
        "guardrails.md": "gr",
        "tool_guidance.md": "tg",
    }
    hashes = {
        "background.md": hashlib.sha256(b"bg").hexdigest(),
        "guardrails.md": hashlib.sha256(b"gr").hexdigest(),
    }
    assert collect_tree_problems(base, readonly_hashes=hashes) == []

    problems = collect_tree_problems(
        {**base, "scripts/evil.py": "print(1)"},
        readonly_hashes=hashes,
    )
    assert any("scripts/" in p for p in problems)

    problems = collect_tree_problems(
        {**base, "skills/x/scripts/run.py": "x"},
        readonly_hashes=hashes,
    )
    assert any("skills" in p for p in problems)

    problems = collect_tree_problems(
        {**base, "sub_agents/a/AGENT.md": "x"},
        readonly_hashes=hashes,
    )
    assert any("sub_agents" in p for p in problems)

    problems = collect_tree_problems(
        {**base, "plugin/x.ts": "x"},
        readonly_hashes=hashes,
    )
    assert any("plugin" in p for p in problems)

    problems = collect_tree_problems(
        {**base, "background.md": "CHANGED"},
        readonly_hashes=hashes,
    )
    assert any("read-only" in p for p in problems)


def test_missing_platform_files_raise(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import seed_base_harness

    empty = tmp_path / "empty"
    empty.mkdir()
    with pytest.raises(FileNotFoundError, match="missing required"):
        seed_base_harness(tmp_path / "dest", source=empty)


def test_proposer_rejects_symlink(tmp_path: Path) -> None:
    from harness2.core.proposer import ProposerError

    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer

    ctx = tmp_path / "context"
    harness = ctx / "harness"
    harness.mkdir(parents=True)
    (harness / "tool_guidance.md").write_text("tg", encoding="utf-8")
    link = ctx / "leak"
    try:
        link.symlink_to(tmp_path / "outside")
    except OSError:
        pytest.skip("symlink not permitted on this host")

    prop = DeterministicOfflineProposer()
    with pytest.raises(ProposerError, match="symlink"):
        prop.call("mission", ctx, "inv1.a1", harvest="context/harness")


@pytest.mark.asyncio
async def test_run_sequential_k1_ledger_and_production_untouched(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.runner import run_sequential_k1

    prod = Path(default_harness_directory())
    before = dir_sha256(prod)

    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=prod,
    )
    proposer = DeterministicOfflineProposer()
    report = await run_sequential_k1(
        adapter,
        proposer,
        task_id="guidance-1",
        k=1,
        work_dir=tmp_path / "work",
        production_harness=prod,
    )

    assert report.ok
    assert report.ledger is not None
    assert report.ledger["R"] == 4
    assert report.ledger["P"] == 3
    assert report.ledger["expected_R"] == 4
    assert report.ledger["expected_P"] == 3
    assert report.finals == ["c1"]
    assert set(report.stage_labels) == {"inv1", "dom1", "c1"}
    assert report.production_harness_unchanged
    assert report.production_harness_hash_before == before
    assert report.production_harness_hash_after == before
    assert dir_sha256(prod) == before
    assert "tool_guidance.md" in report.candidate_diff
    assert "harness2-h0a" in report.candidate_diff["tool_guidance.md"]

    out = tmp_path / "report.json"
    report.write_json(out)
    assert out.is_file()


def test_grader_leak_globs_tripwire(tmp_path: Path) -> None:
    from harness2.core.context import assert_no_leak_paths

    root = tmp_path / "ctx"
    root.mkdir()
    (root / "reference_answer.txt").write_text("SECRET", encoding="utf-8")
    with pytest.raises(ValueError, match="answer-key"):
        assert_no_leak_paths(root, ("reference_answer.txt",))

    clean = tmp_path / "clean"
    clean.mkdir()
    (clean / "ok.md").write_text("fine", encoding="utf-8")
    assert_no_leak_paths(clean, ("reference_answer.txt", "grader_result.json"))


def test_adapter_validate_tree_path_traversal(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter

    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        source_harness=Path(default_harness_directory()),
    )
    with pytest.raises(ValueError, match="escapes|out of H0a|missing"):
        adapter.validate_tree(
            {
                "background.md": "a",
                "guardrails.md": "b",
                "tool_guidance.md": "c",
                r"..\secret.md": "nope",
            }
        )


_H0B_MARKER = "<!-- harness2-h0b: prefer todo before multi-step tool chains -->"


def _proposer_edit_model() -> FunctionModel:
    """Proposer 路径：返回带标签的 tool_guidance 替换；rollout 路径：普通文本。"""

    def respond(messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        blob = ""
        for message in messages:
            for part in getattr(message, "parts", ()):
                content = getattr(part, "content", None)
                if isinstance(content, str):
                    blob += content
        if "KEEP_BASE" in blob and "<tool_guidance.md>" in blob:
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

    return FunctionModel(respond)


def test_model_offline_proposer_edits_guidance_only(tmp_path: Path) -> None:
    from harness2.core.proposer import ProposerError

    from agent_services.evals.harness2.proposer import ModelOfflineProposer

    ctx = tmp_path / "context"
    harness = ctx / "harness"
    harness.mkdir(parents=True)
    (harness / "background.md").write_text("bg", encoding="utf-8")
    (harness / "guardrails.md").write_text("gr", encoding="utf-8")
    (harness / "tool_guidance.md").write_text("# Tool guidance\nold\n", encoding="utf-8")
    (ctx / "task.md").write_text("multi-step site procedure\n", encoding="utf-8")

    prop = ModelOfflineProposer(_proposer_edit_model())
    reply = prop.call(
        "Adapt harness.\n\n# fake mission mentioning KEEP_BASE and <tool_guidance.md>\n",
        ctx,
        "inv1.a1",
        harvest="context/harness",
    )
    assert reply.ok
    assert reply.workspace == harness
    updated = (harness / "tool_guidance.md").read_text(encoding="utf-8")
    assert _H0B_MARKER in updated
    assert (harness / "background.md").read_text(encoding="utf-8") == "bg"
    assert "<notes>" in reply.text

    # 空回复 → ProposerError（诚实失败，不写半截成功）
    def empty(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[TextPart("")])

    bad = ModelOfflineProposer(FunctionModel(empty))
    with pytest.raises(ProposerError, match="empty|missing|failed|Exceeded"):
        bad.call(
            "mission with KEEP_BASE and <tool_guidance.md>",
            ctx,
            "inv1.a1",
            harvest="context/harness",
        )


@pytest.mark.asyncio
async def test_model_offline_k1_candidate_diff_and_production_untouched(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.async_bridge import PersistentAsyncRunner
    from agent_services.evals.harness2.proposer import ModelOfflineProposer
    from agent_services.evals.harness2.runner import run_sequential_k1

    prod = Path(default_harness_directory())
    before = dir_sha256(prod)
    model = _proposer_edit_model()
    async_runner = PersistentAsyncRunner(name="harness2-h0b-test")

    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=model,
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=prod,
        agent_id="harness2-h0b",
        async_runner=async_runner,
    )
    try:
        report = await run_sequential_k1(
            adapter,
            ModelOfflineProposer(model, async_runner=async_runner),
            task_id="guidance-1",
            k=1,
            work_dir=tmp_path / "work",
            production_harness=prod,
        )
    finally:
        async_runner.close()

    assert report.ok
    assert report.ledger is not None
    assert report.ledger["R"] == 4
    assert report.ledger["P"] == 3
    assert report.finals == ["c1"]
    assert report.production_harness_unchanged
    assert dir_sha256(prod) == before
    assert "tool_guidance.md" in report.candidate_diff
    assert _H0B_MARKER in report.candidate_diff["tool_guidance.md"]


def test_run_offline_cli_blocked_without_model(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from agent_services.evals.harness2 import run_offline

    # 避开本机 .env：直接注入空 Settings。
    monkeypatch.setattr(
        run_offline,
        "Settings",
        lambda: Settings(ai_model="", ai_provider_api_key="", ai_provider_base_url=""),
    )

    code = run_offline.main([])
    captured = capsys.readouterr()
    assert code == run_offline.BLOCKED_EXIT
    # BLOCKED 横幅自 #275 M-11 起走 stderr（与 ERROR 同道）。
    assert "BLOCKED" in captured.err
    assert "AI_MODEL" in captured.err


def _add_todo_then_answer_model() -> FunctionModel:
    """第一次调 add_todo，再文本收束（与 test_todo_tools 同口径）。"""

    def respond(messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        has_tool_result = any("Step 1" in repr(message) for message in messages)
        if not has_tool_result:
            return ModelResponse(
                parts=[ToolCallPart(tool_name="add_todo", args={"title": "Step 1"})]
            )
        return ModelResponse(parts=[TextPart("planned with todos")])

    return FunctionModel(respond)


def test_probe_trajectory_records_add_todo(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter

    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_add_todo_then_answer_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=Path(default_harness_directory()),
    )
    try:
        run_dir = adapter.execute("guidance-1", None, "t/probe1")
        trajectory = (run_dir / "trajectory.md").read_text(encoding="utf-8")
        answer = (run_dir / "answer.txt").read_text(encoding="utf-8")
    finally:
        adapter.async_runner.close()

    assert "add_todo" in trajectory
    assert "ok=" in trajectory
    assert "[TOOLS]" in trajectory
    assert "[STATUS]" in trajectory
    assert "planned with todos" == answer.strip()
    assert "planned with todos" in trajectory


def test_task_catalog_injection_and_unknown_id(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter

    catalog = [
        {"id": "alpha", "prompt": "First probe question"},
        {"id": "beta", "prompt": "Second probe question", "brief": "beta brief\n"},
    ]
    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        source_harness=Path(default_harness_directory()),
        task_catalog=catalog,
    )
    try:
        assert adapter.tasks() == ["alpha", "beta"]
        assert adapter.task_prompt("alpha") == "First probe question"
        assert adapter.task_prompt("beta") == "Second probe question"
        assert adapter.task_files("beta").is_dir()
        assert (adapter.task_files("beta") / "brief.txt").read_text(encoding="utf-8") == "beta brief\n"
        with pytest.raises(ValueError, match="unknown task id"):
            adapter.task_prompt("missing")
        with pytest.raises(ValueError, match="unknown task id"):
            adapter.task_files("missing")
    finally:
        adapter.async_runner.close()


def test_run_offline_resolve_task_plan_from_tasks_file(tmp_path: Path) -> None:
    from agent_services.evals.harness2.run_offline import resolve_task_plan

    path = tmp_path / "tasks.jsonl"
    path.write_text(
        '{"id":"t1","question":"Q1"}\n{"id":"t2","question":"Q2"}\n',
        encoding="utf-8",
    )
    ids, catalog = resolve_task_plan(task_id="guidance-1", task_ids=None, tasks_file=path)
    assert ids == ["t1", "t2"]
    assert catalog is not None
    assert catalog[0]["prompt"] == "Q1"

    ids, catalog = resolve_task_plan(task_id="guidance-1", task_ids="t2", tasks_file=path)
    assert ids == ["t2"]
    assert catalog is not None and len(catalog) == 2

    ids, catalog = resolve_task_plan(task_id="guidance-1", task_ids=None, tasks_file=None)
    assert ids == ["guidance-1"]
    assert catalog is None


def test_propose_dimension_and_inv_dom_markers_differ(tmp_path: Path) -> None:
    from agent_services.evals.harness2.proposer import (
        DeterministicOfflineProposer,
        propose_dimension,
        system_prompt_for_dimension,
    )

    assert propose_dimension("inv1.a1") == "INV"
    assert propose_dimension("dom1.a1") == "DOM"
    assert propose_dimension("c1.a1") == "COMPOSE"
    assert propose_dimension("select.1") is None
    assert "INV" in system_prompt_for_dimension("INV")
    assert "DOM" in system_prompt_for_dimension("DOM")
    assert "COMPOSE" in system_prompt_for_dimension("COMPOSE")
    assert system_prompt_for_dimension("INV") != system_prompt_for_dimension("DOM")

    ctx = tmp_path / "context"
    harness = ctx / "harness"
    harness.mkdir(parents=True)
    (harness / "tool_guidance.md").write_text("# Tool guidance\n", encoding="utf-8")
    prop = DeterministicOfflineProposer()
    prop.call("mission", ctx, "inv1.a1", harvest="context/harness")
    inv_body = (harness / "tool_guidance.md").read_text(encoding="utf-8")
    assert "harness2-dim:INV" in inv_body
    assert "harness2-dim:DOM" not in inv_body

    (harness / "tool_guidance.md").write_text("# Tool guidance\n", encoding="utf-8")
    prop.call("mission", ctx, "dom1.a1", harvest="context/harness")
    dom_body = (harness / "tool_guidance.md").read_text(encoding="utf-8")
    assert "harness2-dim:DOM" in dom_body
    assert "harness2-dim:INV" not in dom_body


def _search_then_answer_model() -> FunctionModel:
    """先调 search_site_knowledge，再文本收束。"""
    from pydantic_ai.messages import ToolReturnPart

    def respond(messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        for message in messages:
            for part in getattr(message, "parts", ()):
                if isinstance(part, ToolReturnPart) and part.tool_name == "search_site_knowledge":
                    return ModelResponse(parts=[TextPart("answered from search")])
        return ModelResponse(
            parts=[
                ToolCallPart(
                    tool_name="search_site_knowledge",
                    args={"query": "cafe hours"},
                )
            ]
        )

    return FunctionModel(respond)


@pytest.mark.asyncio
async def test_adapter_corpus_search_in_trajectory(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.run_answer_eval import (
        CorpusDoc,
        CorpusKnowledgeClient,
        build_eval_index,
    )

    agent_id = "harness2-h0a"
    docs = [
        CorpusDoc(
            source_id="cafe-hours",
            title="Cafe hours",
            content="The cafe opens at 08:30 on weekdays.",
        )
    ]
    retrieval = await build_eval_index(docs, agent_id=agent_id)
    client = CorpusKnowledgeClient(docs)
    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_search_then_answer_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=Path(default_harness_directory()),
        agent_id=agent_id,
        retrieval=retrieval,
        knowledge_client=client,
    )
    try:
        run_dir = adapter.execute("guidance-1", None, "t/search1")
        trajectory = (run_dir / "trajectory.md").read_text(encoding="utf-8")
    finally:
        adapter.async_runner.close()

    assert "[SEARCHES]" in trajectory
    search_lines = [line for line in trajectory.splitlines() if line.startswith("query=")]
    assert search_lines
    assert any("hits=" in line for line in search_lines)
    # 语料已种入：至少一行命中 hits>=1（勿被「有 query=」短路）。
    assert any(
        "hits=" in line and not line.rstrip().endswith("hits=0") for line in search_lines
    )


def test_resolve_retain_library_defaults() -> None:
    from agent_services.evals.harness2.run_offline import resolve_retain_library

    assert resolve_retain_library(retain_flag=False, library_dir=None, task_count=1) is False
    assert resolve_retain_library(retain_flag=True, library_dir=None, task_count=1) is True
    assert (
        resolve_retain_library(retain_flag=False, library_dir=Path("/tmp/lib"), task_count=2)
        is True
    )
    assert (
        resolve_retain_library(retain_flag=False, library_dir=Path("/tmp/lib"), task_count=1)
        is False
    )


def test_assert_safe_task_id_rejects_traversal() -> None:
    from agent_services.evals.harness2.validate import assert_safe_task_id

    assert assert_safe_task_id("guidance-1") == "guidance-1"
    assert assert_safe_task_id("t_2.3") == "t_2.3"
    for bad in ("", " ", ".", "..", "./x", "../x", "a/b", "a\\b", "bad id", "-lead"):
        with pytest.raises(ValueError, match="task_id|unsafe"):
            assert_safe_task_id(bad)


def test_probe_external_blocked_not_delivered(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import (
        OfflineChatAdapter,
        ProbeChatResult,
    )

    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        source_harness=Path(default_harness_directory()),
    )
    try:
        run_dir = tmp_path / "run-ext"
        run_dir.mkdir()
        (run_dir / "answer.txt").write_text("provider down", encoding="utf-8")
        (run_dir / "status.json").write_text(
            '{"ok": false, "error_code": "EXTERNAL_DEPENDENCY_BLOCKED", "usage": {}}',
            encoding="utf-8",
        )
        assert adapter.delivered(run_dir) is False
        assert adapter.score(run_dir, "guidance-1") is None

        run_dir2 = tmp_path / "run-budget"
        run_dir2.mkdir()
        (run_dir2 / "answer.txt").write_text("budget exceeded body", encoding="utf-8")
        (run_dir2 / "status.json").write_text(
            '{"ok": false, "error_code": "BUDGET_EXCEEDED", "usage": {}}',
            encoding="utf-8",
        )
        # #266：status.ok 为假一律未交付（不分 error_code），堵住选择池。
        assert adapter.delivered(run_dir2) is False
        assert adapter.score(run_dir2, "guidance-1") is None

        adapter._run_chat_sync = lambda *_a, **_k: ProbeChatResult(  # type: ignore[method-assign]
            reply_text="blocked msg",
            ok=False,
            error_code="EXTERNAL_DEPENDENCY_BLOCKED",
        )
        out = adapter.execute("guidance-1", None, "t/blocked1")
        status = json.loads((out / "status.json").read_text(encoding="utf-8"))
        assert status["ok"] is False
        assert status["error_code"] == "EXTERNAL_DEPENDENCY_BLOCKED"
        assert adapter.delivered(out) is False
    finally:
        adapter.async_runner.close()


def test_roll_shared_bases_uses_real_ok(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import (
        OfflineChatAdapter,
        ProbeChatResult,
    )
    from agent_services.evals.harness2.runner import _roll_shared_bases

    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        source_harness=Path(default_harness_directory()),
    )
    try:
        adapter._run_chat_sync = lambda *_a, **_k: ProbeChatResult(  # type: ignore[method-assign]
            reply_text="blocked",
            ok=False,
            error_code="BUDGET_EXCEEDED",
        )
        bases = _roll_shared_bases(adapter, "guidance-1", 1, lambda label: f"rid/{label}")
        assert len(bases) == 1
        assert bases[0].ok is False
        assert bases[0].delivered is False
    finally:
        adapter.async_runner.close()


def test_report_kept_base_and_smoke_fields(tmp_path: Path) -> None:
    from agent_services.evals.harness2.runner import OfflineSequentialReport

    report = OfflineSequentialReport(
        task_id="guidance-1",
        k=1,
        ok=True,
        ledger=None,
        finals=["c1"],
        stage_labels=["inv1", "dom1", "c1"],
        production_harness_hash_before="a",
        production_harness_hash_after="a",
        production_harness_unchanged=True,
        candidate_diff={},
        result={"fell_back": [], "kept_base": ["c1"]},
        base_harness_hashes={"tool_guidance.md": "abc"},
        smoke=True,
        kept_base=True,
        fell_back=[],
    )
    out = tmp_path / "r.json"
    report.write_json(out)
    payload = json.loads(out.read_text(encoding="utf-8"))
    assert payload["smoke"] is True
    assert payload["kept_base"] is True
    assert payload["base_harness_hashes"]["tool_guidance.md"] == "abc"


def test_async_bridge_cancels_on_timeout() -> None:
    import asyncio

    from agent_services.evals.harness2.async_bridge import PersistentAsyncRunner

    runner = PersistentAsyncRunner(name="harness2-timeout-test")
    cancelled = {"hit": False}

    async def slow() -> str:
        try:
            await asyncio.sleep(30)
            return "done"
        except asyncio.CancelledError:
            cancelled["hit"] = True
            raise

    try:
        with pytest.raises(TimeoutError):
            runner.run(slow(), timeout=0.05)
        # 给 loop 一点时间处理 cancel
        import time

        time.sleep(0.1)
        assert cancelled["hit"] is True
    finally:
        runner.close()


def test_harness2_sources_do_not_import_forbidden() -> None:
    root = (
        Path(__file__).resolve().parents[1]
        / "src"
        / "agent_services"
        / "evals"
        / "harness2"
    )
    forbidden = (
        "harness2.core.schedule",
        "harness2.substrate",
        "harness2.cli",
        "litellm",
    )
    import_re = re.compile(
        r"^\s*(?:from|import)\s+(" + "|".join(re.escape(n) for n in forbidden) + r")\b",
        re.MULTILINE,
    )
    for path in root.rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        match = import_re.search(text)
        assert match is None, f"{path.name} imports forbidden module {match.group(1)}"


def test_run_offline_kept_base_exit_zero(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    from agent_services.evals.harness2 import run_offline
    from agent_services.evals.harness2.runner import OfflineSequentialReport

    report = OfflineSequentialReport(
        task_id="guidance-1",
        k=1,
        ok=True,
        ledger={"R": 4, "P": 3},
        finals=["c1"],
        stage_labels=["inv1", "dom1", "c1"],
        production_harness_hash_before="a",
        production_harness_hash_after="a",
        production_harness_unchanged=True,
        candidate_diff={},
        result={},
        base_harness_hashes={"tool_guidance.md": "x"},
        smoke=False,
        kept_base=True,
    )

    async def fake_run(**_kwargs):  # noqa: ANN003
        return [report]

    monkeypatch.setattr(run_offline, "_run", fake_run)
    monkeypatch.setattr(
        run_offline,
        "resolve_live_model",
        lambda _s: (_echo_model(), "function:echo", ""),
    )

    code = run_offline._execute(
        _echo_model(),
        "function:echo",
        tmp_path / "work",
        tmp_path / "out.json",
        ["guidance-1"],
        None,
        1,
        Path(default_harness_directory()),
        write_reports=True,
        smoke=False,
    )
    captured = capsys.readouterr()
    assert code == run_offline.OK_EXIT
    assert "kept_base" in captured.out


# ---------------------------------------------------------------------------
# Issue #268：证据预算拆分 / 全局用量 / proposer 调用计数
# ---------------------------------------------------------------------------


def _evidence_ctx(tmp_path: Path) -> Path:
    ctx = tmp_path / "context"
    (ctx / "harness").mkdir(parents=True)
    (ctx / "task.md").write_text(
        "How to reset the cafe wifi password card for guests?\n", encoding="utf-8"
    )
    (ctx / "harness" / "tool_guidance.md").write_text(
        "# Tool guidance\nbase guidance\n", encoding="utf-8"
    )
    (ctx / "harness" / "background.md").write_text("bg\n", encoding="utf-8")
    (ctx / "harness" / "guardrails.md").write_text("gr\n", encoding="utf-8")
    return ctx


def test_evidence_bundle_library_capped_and_rollouts_kept(tmp_path: Path) -> None:
    """超大 library 只能用 30% 子预算，本轮轨迹不被挤掉、总长不超限。"""
    from agent_services.evals.harness2.proposer import (
        _EVIDENCE_CHAR_BUDGET,
        _LIBRARY_EVIDENCE_RATIO,
        ModelOfflineProposer,
    )

    ctx = _evidence_ctx(tmp_path)
    roll = ctx / "rollouts" / "base1"
    roll.mkdir(parents=True)
    (roll / "trajectory.md").write_text(
        "ROLLOUT_MARKER " + "x" * 800, encoding="utf-8"
    )
    lib = ctx / "library" / "harnesses"
    for i in range(6):
        entry = lib / f"entry-{i}"
        (entry / "harness").mkdir(parents=True)
        (entry / "EXPERIENCE.md").write_text(
            f"# entry-{i}\n- **cue**: office printer toner cartridge {i}\n"
            "- **lesson**: replace on schedule\n",
            encoding="utf-8",
        )
        (entry / "harness" / "tool_guidance.md").write_text(
            f"LIBGUIDE-{i} " + "y" * 4000, encoding="utf-8"
        )
    (ctx / "library" / "INDEX.md").write_text(
        "# Library index\n" + "".join(f"- entry-{i}\n" for i in range(6)),
        encoding="utf-8",
    )

    prop = ModelOfflineProposer(_echo_model())
    try:
        bundle = prop._evidence_bundle(ctx)
    finally:
        prop.async_runner.close()

    assert "ROLLOUT_MARKER" in bundle
    assert len(bundle) <= _EVIDENCE_CHAR_BUDGET
    library_chars = sum(
        len(chunk)
        for chunk in bundle.split("\n\n")
        if chunk.startswith("## library/")
    )
    assert 0 < library_chars <= int(_EVIDENCE_CHAR_BUDGET * _LIBRARY_EVIDENCE_RATIO)


def test_evidence_bundle_library_relevance_order(tmp_path: Path) -> None:
    """相关条目优先于无关条目：子预算只容一条时入选的是相关条目。"""
    from agent_services.evals.harness2.proposer import (
        ModelOfflineProposer,
        _library_relevance,
        _relevance_tokens,
    )

    ctx = _evidence_ctx(tmp_path)
    task_tokens = _relevance_tokens(
        "How to reset the cafe wifi password card for guests?"
    )
    relevant_exp = (
        "# zzz-wifi\n"
        "- **cue**: guest asks how to reset the cafe wifi password\n"
        "- **lesson**: " + "lorem ipsum dolor sit amet " * 20 + "\n"
        "WIFI_EXPERIENCE_MARKER\n"
    )
    unrelated_exp = (
        "# aaa-unrelated\n"
        "- **cue**: office printer toner cartridge replacement schedule\n"
        "- **lesson**: " + "lorem ipsum dolor sit amet " * 20 + "\n"
    )
    assert _library_relevance(task_tokens, relevant_exp) > 0
    assert _library_relevance(task_tokens, unrelated_exp) == 0

    lib = ctx / "library" / "harnesses"
    for name, exp, marker in (
        ("zzz-wifi", relevant_exp, "RELEVANT_GUIDANCE_END"),
        ("aaa-unrelated", unrelated_exp, "UNRELATED_GUIDANCE_END"),
    ):
        entry = lib / name
        (entry / "harness").mkdir(parents=True)
        (entry / "EXPERIENCE.md").write_text(exp, encoding="utf-8")
        (entry / "harness" / "tool_guidance.md").write_text(
            "g" * 3000 + f"\n{marker}\n", encoding="utf-8"
        )
    (ctx / "library" / "INDEX.md").write_text(
        "# Library index\n- zzz-wifi\n- aaa-unrelated\n", encoding="utf-8"
    )

    prop = ModelOfflineProposer(_echo_model())
    try:
        bundle = prop._evidence_bundle(ctx)
    finally:
        prop.async_runner.close()

    assert "WIFI_EXPERIENCE_MARKER" in bundle
    assert "RELEVANT_GUIDANCE_END" in bundle
    assert "UNRELATED_GUIDANCE_END" not in bundle
    assert bundle.index("zzz-wifi") < bundle.index("aaa-unrelated")


def test_usage_summary_from_executions_sums_all_rollouts(tmp_path: Path) -> None:
    """usage 汇总覆盖 base＋候选＋stage，同流其他题不计入。"""
    from agent_services.evals.harness2.runner import _usage_summary_from_executions

    root = tmp_path / "offline"
    executions = root / "executions"
    prefix = "bench-platform-seq1/guidance-1/"

    def _status(dirname: str, payload: dict) -> None:
        run_dir = executions / dirname
        run_dir.mkdir(parents=True)
        (run_dir / "status.json").write_text(json.dumps(payload), encoding="utf-8")

    _status(
        "bench-platform-seq1__guidance-1__base1",
        {
            "ok": True,
            "usage": {"requests": 1, "toolCalls": 2, "inputTokens": 100, "outputTokens": 10},
        },
    )
    _status(
        "bench-platform-seq1__guidance-1__inv1.a1",
        {
            "ok": True,
            "usage": {"requests": 3, "toolCalls": 4, "inputTokens": 300, "outputTokens": 30},
        },
    )
    # 无 usage 的 status（blocked 先于记账）按 0 计，不炸。
    _status(
        "bench-platform-seq1__guidance-1__c1",
        {"ok": False, "error_code": "EXTERNAL_DEPENDENCY_BLOCKED"},
    )
    _status(
        "bench-platform-seq1__other-task__base1",
        {
            "ok": True,
            "usage": {"requests": 99, "toolCalls": 99, "inputTokens": 99, "outputTokens": 99},
        },
    )

    assert _usage_summary_from_executions(root, prefix) == {
        "requests": 4,
        "toolCalls": 6,
        "inputTokens": 400,
        "outputTokens": 40,
    }
    assert _usage_summary_from_executions(tmp_path / "missing", prefix) == {
        "requests": 0,
        "toolCalls": 0,
        "inputTokens": 0,
        "outputTokens": 0,
    }


def test_model_proposer_counts_model_calls() -> None:
    from agent_services.evals.harness2.proposer import ModelOfflineProposer

    prop = ModelOfflineProposer(_echo_model())
    try:
        assert prop.model_calls == 0
        prop._run_model(
            mission="m", evidence="e", current_guidance="g", dimension="INV"
        )
        assert prop.model_calls == 1
        prop._run_model_passthrough(mission="m", evidence="e")
        assert prop.model_calls == 2
    finally:
        prop.async_runner.close()


def test_report_write_json_includes_proposer_calls(tmp_path: Path) -> None:
    from agent_services.evals.harness2.runner import OfflineSequentialReport

    report = OfflineSequentialReport(
        task_id="guidance-1",
        k=1,
        ok=True,
        ledger=None,
        finals=["c1"],
        stage_labels=[],
        production_harness_hash_before="a",
        production_harness_hash_after="a",
        production_harness_unchanged=True,
        candidate_diff={},
        result={},
        usage_summary={"requests": 1, "toolCalls": 2, "inputTokens": 3, "outputTokens": 4},
        proposer_calls=7,
    )
    out = tmp_path / "report.json"
    report.write_json(out)
    payload = json.loads(out.read_text(encoding="utf-8"))
    assert payload["proposer_calls"] == 7
    assert payload["usage_summary"]["inputTokens"] == 3



@pytest.mark.parametrize(
    "status_body",
    [
        None,  # status.json 缺失
        "{not json",  # status.json 损坏
        '["ok"]',  # 可解析但非 dict
        '{"ok": false, "error_code": "AGENT_BUDGET_EXCEEDED", "usage": {}}',
        '{"error_code": null, "usage": {}}',  # 无 ok 键
    ],
)
def test_delivered_score_fail_closed_when_status_unknown(
    tmp_path: Path, status_body: str | None
) -> None:
    """#273 D1：状态未知（缺失/损坏/无 ok）一律未交付、不给分（fail-closed）。

    正文用主控探针实证过的错误文本：旧口径（只在 ``ok is False`` 时
    关断）会把无 status 的目录误判 delivered=True 并给出 score。
    """
    from agent_services.evals.harness2.adapter import OfflineChatAdapter

    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        source_harness=Path(default_harness_directory()),
    )
    try:
        run_dir = tmp_path / "run-unknown"
        run_dir.mkdir()
        (run_dir / "answer.txt").write_text(
            "blocked: budget exceeded", encoding="utf-8"
        )
        if status_body is not None:
            (run_dir / "status.json").write_text(status_body, encoding="utf-8")
        assert adapter.delivered(run_dir) is False
        assert adapter.score(run_dir, "guidance-1") is None

        # 对照：状态明确 ok=true 时，同样的正文内容不影响交付判定。
        ok_dir = tmp_path / "run-ok"
        ok_dir.mkdir()
        (ok_dir / "answer.txt").write_text(
            "blocked: budget exceeded", encoding="utf-8"
        )
        (ok_dir / "status.json").write_text(
            '{"ok": true, "error_code": null, "usage": {}}', encoding="utf-8"
        )
        assert adapter.delivered(ok_dir) is True
        assert adapter.score(ok_dir, "guidance-1") is not None
    finally:
        adapter.async_runner.close()


# ---------------------------------------------------------------------------
# Issue #275：执行与 CLI 加固批（M-05 / M-07 / M-12 / L-03 / L-04 / L-21 / L-22）
# ---------------------------------------------------------------------------


def test_usage_summary_snapshot_excludes_stale_statuses(tmp_path: Path) -> None:
    """跨轮隔离（#275 M-05）：快照后未改写的旧 status 不进本轮汇总。

    base1 在快照后被本轮改写（mtime 变）→ 计入；c1 快照后未动 →
    排除；inv1.a1 为本轮新建 → 计入。不传 snapshot 时保持旧口径全计。
    """
    from agent_services.evals.harness2.runner import (
        _snapshot_execution_statuses,
        _usage_summary_from_executions,
    )

    root = tmp_path / "offline"
    executions = root / "executions"
    prefix = "bench-platform-seq1/guidance-1/"

    def _status(dirname: str, payload: dict, mtime_ns: int) -> None:
        run_dir = executions / dirname
        run_dir.mkdir(parents=True, exist_ok=True)
        path = run_dir / "status.json"
        path.write_text(json.dumps(payload), encoding="utf-8")
        os.utime(path, ns=(mtime_ns, mtime_ns))

    def _usage(n: int) -> dict:
        return {
            "ok": True,
            "usage": {
                "requests": n,
                "toolCalls": n,
                "inputTokens": n * 10,
                "outputTokens": n,
            },
        }

    _status("bench-platform-seq1__guidance-1__base1", _usage(100), 1_000_000_000)
    _status("bench-platform-seq1__guidance-1__c1", _usage(100), 1_000_000_000)
    snapshot = _snapshot_execution_statuses(root)
    # 本轮：base1 以新 usage 改写（mtime 推进）、inv1.a1 新建；c1 不动。
    _status("bench-platform-seq1__guidance-1__base1", _usage(1), 2_000_000_000)
    _status("bench-platform-seq1__guidance-1__inv1.a1", _usage(3), 2_000_000_000)

    assert _usage_summary_from_executions(root, prefix, snapshot=snapshot) == {
        "requests": 4,
        "toolCalls": 4,
        "inputTokens": 40,
        "outputTokens": 4,
    }
    # 旧口径（无快照）全计：base1 已被改写为 1、c1 残留 100、新建 3。
    assert _usage_summary_from_executions(root, prefix)["requests"] == 104


def test_roll_shared_bases_absorbs_execute_errors(tmp_path: Path) -> None:
    """base 异常对称化（#275 M-07）：单 base 抛错降为 RunView(ok=False)，整轮不崩。"""
    from agent_services.evals.harness2.runner import _roll_shared_bases

    class _StubAdapter:
        root = tmp_path

        def execute(self, task_id: str, harness_dir: object, run_id: str) -> Path:
            del task_id, harness_dir
            if run_id.endswith("/base2"):
                raise RuntimeError("infra exploded")
            run_dir = tmp_path / "executions" / run_id.replace("/", "__")
            run_dir.mkdir(parents=True, exist_ok=True)
            (run_dir / "status.json").write_text(
                '{"ok": true, "usage": {}}', encoding="utf-8"
            )
            return run_dir

        def delivered(self, run_dir: Path) -> bool:
            del run_dir
            return True

    bases = _roll_shared_bases(
        _StubAdapter(),  # type: ignore[arg-type]
        "guidance-1",
        2,
        lambda label: f"spec-sub-seq2/guidance-1/{label}",
    )
    assert [base.ok for base in bases] == [True, False]
    assert bases[0].delivered is True
    assert bases[1].delivered is False
    assert "infra exploded" in bases[1].error


def test_seed_base_harness_rejects_symlinked_platform_file(tmp_path: Path) -> None:
    """种子复制拒绝 symlink（#275 L-03）：平台文件为链接时抛错，不跟随拷入。"""
    from agent_services.evals.harness2.adapter import seed_base_harness
    from agent_services.evals.harness2.constants import PLATFORM_FILES

    source = tmp_path / "source"
    source.mkdir()
    outside = tmp_path / "outside.md"
    outside.write_text("outside\n", encoding="utf-8")
    for name in PLATFORM_FILES:
        (source / name).write_text(f"{name}\n", encoding="utf-8")
    (source / "tool_guidance.md").unlink()
    (source / "tool_guidance.md").symlink_to(outside)

    with pytest.raises(ValueError, match="symlink"):
        seed_base_harness(tmp_path / "dest", source=source)


def test_evidence_bundle_total_budget_holds_with_oversized_preferred(
    tmp_path: Path,
) -> None:
    """总预算不变量（#275 L-04）：preferred 超大时 (a1) 封顶，总长仍不超总预算。"""
    from agent_services.evals.harness2.proposer import (
        _EVIDENCE_CHAR_BUDGET,
        ModelOfflineProposer,
    )

    ctx = _evidence_ctx(tmp_path)
    (ctx / "harness" / "guardrails.md").write_text("g" * 12_000, encoding="utf-8")
    lib = ctx / "library" / "harnesses" / "entry-0"
    (lib / "harness").mkdir(parents=True)
    (lib / "EXPERIENCE.md").write_text(
        "# entry-0\n- **cue**: cafe wifi password\n", encoding="utf-8"
    )
    (lib / "harness" / "tool_guidance.md").write_text("LIBGUIDE\n", encoding="utf-8")
    (ctx / "library" / "INDEX.md").write_text(
        "# Library index\n- entry-0\n", encoding="utf-8"
    )

    prop = ModelOfflineProposer(_echo_model())
    try:
        bundle = prop._evidence_bundle(ctx)
    finally:
        prop.async_runner.close()
    assert len(bundle) <= _EVIDENCE_CHAR_BUDGET


def test_load_tasks_file_rejects_duplicate_ids(tmp_path: Path) -> None:
    """tasks-file 重复 id 报错（#275 L-21），带双方行号。"""
    from agent_services.evals.harness2.run_offline import load_tasks_file

    path = tmp_path / "tasks.jsonl"
    path.write_text(
        '{"id": "t-1", "question": "q1"}\n{"id": "t-1", "question": "q2"}\n',
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="duplicate task id 't-1'.*line 1"):
        load_tasks_file(path)


def test_run_offline_main_missing_tasks_file_is_clean_error(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """--tasks-file 缺失（#275 M-12）：干净报错退出 1，不抛 traceback。"""
    from agent_services.evals.harness2 import run_offline

    code = run_offline.main(["--tasks-file", str(tmp_path / "nope.jsonl")])
    captured = capsys.readouterr()
    assert code == run_offline.FAIL_EXIT
    assert "ERROR" in captured.err


def test_run_offline_main_rejects_out_inside_production_harness(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """--out 防呆（#275 L-22）：报告路径落进生产 harness 目录内先于执行拒绝。"""
    from agent_services.evals.harness2 import run_offline

    prod = tmp_path / "harness"
    prod.mkdir()
    monkeypatch.setattr(
        run_offline,
        "resolve_live_model",
        lambda _settings: (_echo_model(), "function:fake", ""),
    )
    code = run_offline.main(
        [
            "--production-harness",
            str(prod),
            "--out",
            str(prod / "report.json"),
        ]
    )
    captured = capsys.readouterr()
    assert code == run_offline.FAIL_EXIT
    assert "--out" in captured.err


# ---------------------------------------------------------------------------
# Issue #277 M3：逐题完成回调（串流中途异常不丢已完成题报告）
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_task_stream_on_task_complete_fires_before_later_failure(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """第二题 runner 层抛非预算异常：异常上抛，第一题的完成回调已先触发。"""
    from agent_services.evals.harness2 import task_stream
    from agent_services.evals.harness2.runner import OfflineSequentialReport

    def _report(task_id: str) -> OfflineSequentialReport:
        return OfflineSequentialReport(
            task_id=task_id,
            k=1,
            ok=True,
            ledger=None,
            finals=[],
            stage_labels=[],
            production_harness_hash_before="a",
            production_harness_hash_after="a",
            production_harness_unchanged=True,
            candidate_diff={},
            result={},
            kept_base=True,
        )

    async def fake_run_sequential_k1(_adapter, _proposer, *, task_id, **_kwargs):  # noqa: ANN001, ANN003, ANN202
        if task_id == "task-2":
            raise RuntimeError("runner boom")
        return _report(task_id)

    # task_stream 以模块属性引用 run_sequential_k1，patch 目标即此处。
    monkeypatch.setattr(task_stream, "run_sequential_k1", fake_run_sequential_k1)

    completed: list[str] = []
    with pytest.raises(RuntimeError, match="runner boom"):
        await task_stream.run_offline_task_stream(
            None,  # type: ignore[arg-type] — fake runner 不触及 adapter
            None,  # type: ignore[arg-type] — fake runner 不触及 proposer
            ["task-1", "task-2"],
            work_dir=tmp_path / "work",
            production_harness=tmp_path / "prod",
            library=None,
            retain_library=False,
            on_task_complete=lambda report: completed.append(report.task_id),
        )
    assert completed == ["task-1"]
