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
    import agent_services.evals.harness2.adapter as _adapter
    import agent_services.evals.harness2.offline_library as _offline_lib
    import agent_services.evals.harness2.runner as _runner
    import agent_services.evals.harness2.task_stream as _task_stream
    import harness2.core.context as _ctx
    import harness2.core.ledger as _ledger
    import harness2.core.prompts as _prompts
    import harness2.core.recursion as _recursion
    import harness2.core.spec as _spec
    import harness2.core.tree as _tree

    assert dict(os.environ) == before
    for name in HARNESS2_FORBIDDEN_MODULES:
        assert name not in sys.modules, f"forbidden module loaded: {name}"
    assert "litellm" not in sys.modules
    # 触及导入，避免未使用告警
    assert _adapter.OfflineChatAdapter is not None
    assert _offline_lib.OfflineLibrary is not None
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
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from harness2.core.proposer import ProposerError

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
    from agent_services.evals.harness2.proposer import ModelOfflineProposer
    from harness2.core.proposer import ProposerError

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
    assert "BLOCKED" in captured.out
    assert "AI_MODEL" in captured.out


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


def test_offline_library_add_and_materialize(tmp_path: Path) -> None:
    from agent_services.evals.harness2.offline_library import OfflineLibrary

    # import 自研库后不得加载上游 library。
    assert "harness2.core.library" not in sys.modules

    lib = OfflineLibrary(tmp_path / "lib")
    lib.add_entry(
        "task-a",
        guidance_body="# Tool guidance\nPrefer todos first.\n",
        lesson={"cue": "multi-step", "lesson": "plan first", "evidence": "traj"},
        adopted_label="c1",
    )
    assert lib.entry_count == 1
    assert lib.list_task_ids() == ["task-a"]
    assert "harness2.core.library" not in sys.modules

    dest = lib.materialize(tmp_path / "ctx-lib")
    assert (dest / "INDEX.md").is_file()
    index = (dest / "INDEX.md").read_text(encoding="utf-8")
    assert "task-a" in index
    guidance = dest / "harnesses" / "task-a" / "harness" / "tool_guidance.md"
    assert guidance.is_file()
    assert "Prefer todos first" in guidance.read_text(encoding="utf-8")
    assert (dest / "harnesses" / "task-a" / "EXPERIENCE.md").is_file()
    assert "harness2.core.library" not in sys.modules


@pytest.mark.asyncio
async def test_offline_task_stream_retains_library(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.offline_library import OfflineLibrary
    from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
    from agent_services.evals.harness2.task_stream import run_offline_task_stream

    prod = Path(default_harness_directory())
    before = dir_sha256(prod)
    catalog = [
        {"id": "t1", "prompt": "First multi-step site procedure"},
        {"id": "t2", "prompt": "Second multi-step site procedure"},
    ]
    adapter = OfflineChatAdapter(
        tmp_path / "offline",
        model=_echo_model(),
        budget=RunBudget(usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4)),
        source_harness=prod,
        task_catalog=catalog,
    )
    library = OfflineLibrary(tmp_path / "lib")
    try:
        reports = await run_offline_task_stream(
            adapter,
            DeterministicOfflineProposer(),
            ["t1", "t2"],
            work_dir=tmp_path / "work",
            production_harness=prod,
            library=library,
            retain_library=True,
            k=1,
        )
    finally:
        adapter.async_runner.close()

    assert len(reports) == 2
    assert all(r.ok for r in reports)
    assert all(r.production_harness_unchanged for r in reports)
    assert dir_sha256(prod) == before
    # 两题均有 tool_guidance diff → 串题后库含题1（题2 也会写入）。
    assert library.entry_count >= 1
    assert "t1" in library.list_task_ids()
    materialized = library.materialize(tmp_path / "after")
    body = (
        materialized / "harnesses" / "t1" / "harness" / "tool_guidance.md"
    ).read_text(encoding="utf-8")
    assert "harness2-h0a" in body or "tool" in body.lower()
    assert (materialized / "INDEX.md").is_file()
    assert (materialized / "harnesses" / "t1" / "EXPERIENCE.md").is_file()
    exp = (materialized / "harnesses" / "t1" / "EXPERIENCE.md").read_text(encoding="utf-8")
    assert "cue" in exp and "lesson" in exp and "evidence" in exp
    assert "harness2.core.library" not in sys.modules
    assert all(r.base_harness_hashes for r in reports)
    for r in reports:
        assert r.kept_base is (bool(r.ok) and not r.candidate_diff)
        assert r.smoke is False
        # Deterministic proposer 有 guidance 编辑 → 非 KEEP_BASE。
        assert r.ok and r.candidate_diff
        assert r.kept_base is False


@pytest.mark.asyncio
async def test_offline_task_stream_smoke_does_not_retain(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.offline_library import OfflineLibrary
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
    library = OfflineLibrary(tmp_path / "lib")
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
    assert all(r.ok and r.candidate_diff for r in reports)
    assert library.entry_count == 0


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


def test_offline_library_rejects_dotdot_rmtree(tmp_path: Path) -> None:
    from agent_services.evals.harness2.offline_library import OfflineLibrary

    lib = OfflineLibrary(tmp_path / "lib")
    with pytest.raises(ValueError, match="task_id|unsafe"):
        lib.entry_dir("..")
    with pytest.raises(ValueError, match="task_id|unsafe"):
        lib.add_entry(
            "..",
            guidance_body="# x\n",
            lesson={"cue": "c", "lesson": "l", "evidence": "e"},
            adopted_label="c1",
        )


def test_probe_external_blocked_not_delivered(tmp_path: Path) -> None:
    from agent_services.evals.harness2.adapter import OfflineChatAdapter, ProbeChatResult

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
        assert adapter.delivered(run_dir2) is True
        assert adapter.score(run_dir2, "guidance-1") is not None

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
    from agent_services.evals.harness2.adapter import OfflineChatAdapter, ProbeChatResult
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
        assert bases[0].delivered is True
    finally:
        adapter.async_runner.close()


@pytest.mark.asyncio
async def test_second_task_evidence_includes_first_experience(tmp_path: Path) -> None:
    """关键：两题串跑后，第二题模型证据含第一题 EXPERIENCE。"""
    from agent_services.evals.harness2.adapter import OfflineChatAdapter
    from agent_services.evals.harness2.async_bridge import PersistentAsyncRunner
    from agent_services.evals.harness2.offline_library import OfflineLibrary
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
    library = OfflineLibrary(tmp_path / "lib")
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
    assert library.entry_count >= 1
    assert "t1" in library.list_task_ids()
    # 第二题及之后的 propose 调用应装入 library 证据。
    assert any("library/INDEX.md" in blob for blob in captured)
    assert any(
        "t1" in blob and ("EXPERIENCE" in blob or "cue" in blob.lower()) for blob in captured
    )


def test_reflect_and_has_experience_gate(tmp_path: Path) -> None:
    from agent_services.evals.harness2.offline_library import (
        OfflineLibrary,
        has_experience,
        reflect_adoption_offline,
    )

    assert not has_experience(None)
    assert not has_experience({"cue": "a", "lesson": "b"})
    ok = reflect_adoption_offline(
        "task-x",
        guidance_body="# Tool guidance\nPrefer todos.\n",
        adopted_label="c1",
        task_prompt="Plan a multi-step site procedure",
    )
    assert ok is not None
    assert has_experience(ok)
    assert set(ok) >= {"cue", "lesson", "evidence", "confidence"}

    lib = OfflineLibrary(tmp_path / "lib")
    with pytest.raises(ValueError, match="experience"):
        lib.add_entry(
            "task-x",
            guidance_body="# g\n",
            lesson={"cue": "only"},
            adopted_label="c1",
        )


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
        "harness2.core.selection",
        "harness2.core.library",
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

