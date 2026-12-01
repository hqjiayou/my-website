"""Issue #257 H0a：Harness² 离线 Core 兼容（需 ``uv run --with`` 固定 SHA）。"""

from __future__ import annotations

import copy
import hashlib
import os
import sys
from pathlib import Path

import pytest
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.usage import UsageLimits

from agent_services.agent.harness import default_harness_directory
from agent_services.agent.runtime import RunBudget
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
    import agent_services.evals.harness2.runner as _runner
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
