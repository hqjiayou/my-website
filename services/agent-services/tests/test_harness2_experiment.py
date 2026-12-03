"""Issue #271：三臂对照实验框架（假模型/确定性夹具，不跑真实验）。

需 ``uv run --with`` 固定 SHA（同 test_harness2_offline）。
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from pydantic_ai.messages import (
    ModelMessage,
    ModelResponse,
    SystemPromptPart,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)
from pydantic_ai.models.function import AgentInfo, FunctionModel

from agent_services.evals.harness2.experiment import (
    ExperimentError,
    extract_metrics,
    run_three_arm_experiment,
)
from agent_services.evals.harness2.hashing import platform_file_hashes
from agent_services.evals.harness2.proposer import DeterministicOfflineProposer
from agent_services.evals.run_answer_eval import CorpusDoc, GoldenCase

harness2 = pytest.importorskip("harness2")
pytest.importorskip("harness2.core.selection")
pytest.importorskip("harness2.core.library")

_MARKER = "harness2-h0a"  # DeterministicOfflineProposer 追加的 guidance 标记

_EXPERIENCE_TEXT = (
    "<experience>\n"
    "cue: multi-step site procedure where several tool calls must be sequenced\n"
    "lesson: in tool_guidance.md, require todo planning before long tool chains\n"
    "evidence: adopted candidate trajectory plans with todos first, base does not\n"
    "confidence: high\n"
    "</experience>"
)

_CATALOG = [
    {"id": "opt-1", "prompt": "First multi-step site procedure"},
    {"id": "opt-2", "prompt": "Second multi-step site procedure"},
]

_CORPUS = [
    CorpusDoc(
        source_id="doc-stable",
        title="Stable",
        content="The stable answer is alpha and holds every day.",
    ),
    CorpusDoc(
        source_id="doc-flip",
        title="Flip",
        content="The flip answer is beta and holds every day.",
    ),
]

_CASES = [
    GoldenCase(
        id="val-stable",
        question="What is the stable answer?",
        expected_sources=("doc-stable",),
        expected_keywords=("alpha",),
        category="general",
    ),
    GoldenCase(
        id="val-flip",
        question="What is the flip answer?",
        expected_sources=("doc-flip",),
        expected_keywords=("zebra",),
        category="general",
    ),
]


def _write_production_harness(root: Path) -> Path:
    root.mkdir(parents=True, exist_ok=True)
    (root / "background.md").write_text("bg\n", encoding="utf-8")
    (root / "guardrails.md").write_text("gr\n", encoding="utf-8")
    (root / "tool_guidance.md").write_text(
        "# Tool guidance\n\nBaseline guidance text.\n", encoding="utf-8"
    )
    return root


def _marker_aware_respond(
    messages: list[ModelMessage], _info: AgentInfo
) -> ModelResponse:
    """验证集题：先检索再作答；system 含优化标记时答案带 zebra。

    优化题（adapter rollout）走纯文本回声，与 _echo_model 同路径。
    val-flip 的期望关键词 zebra 只在标记在场时出现 → A 臂 fail、
    B/C 臂 pass，翻转由夹具构造决定，不靠模型随机性。
    """
    marker_present = any(
        isinstance(part, SystemPromptPart) and _MARKER in part.content
        for message in messages
        for part in getattr(message, "parts", [])
    )
    question = ""
    for message in messages:
        for part in getattr(message, "parts", []):
            if (
                isinstance(part, ToolReturnPart)
                and part.tool_name == "search_site_knowledge"
            ):
                content = part.content if isinstance(part.content, str) else ""
                if not content or content.startswith("No matching"):
                    return ModelResponse(parts=[TextPart("无法确认。没有相关信息。")])
                suffix = " zebra" if marker_present else ""
                return ModelResponse(parts=[TextPart(content + suffix)])
            if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                question = part.content
    if "stable answer" in question or "flip answer" in question:
        return ModelResponse(
            parts=[ToolCallPart("search_site_knowledge", {"query": question})]
        )
    return ModelResponse(parts=[TextPart("Plan with todos, then answer from tools.")])


class _ExperienceProposer(DeterministicOfflineProposer):
    """Deterministic 编辑 + experience 会话返回完整 EXPERIENCE 块。"""

    def _edit(self, mission, root, label):  # noqa: ANN001, ANN202 — 与基类签名一致
        if label.startswith("experience."):
            return None, _EXPERIENCE_TEXT
        return super()._edit(mission, root, label)


def _recording_factory(created: list):
    def factory(model, *, async_runner, optimization_budget):  # noqa: ANN001, ANN202
        del model, async_runner
        proposer = _ExperienceProposer(optimization_budget=optimization_budget)
        created.append(proposer)
        return proposer

    return factory


async def _run_experiment(tmp_path: Path, **overrides: Any):
    created: list = []
    prod = _write_production_harness(tmp_path / "prod")
    prod_hashes_before = platform_file_hashes(prod)
    kwargs: dict[str, Any] = {
        "model": FunctionModel(_marker_aware_respond),
        "model_name": "function:exp-271",
        "optimization_catalog": _CATALOG,
        "validation_cases": _CASES,
        "work_dir": tmp_path / "work",
        "out_dir": tmp_path / "out",
        "production_harness": prod,
        "k": 1,
        "eval_corpus": _CORPUS,
        "proposer_factory": _recording_factory(created),
    }
    kwargs.update(overrides)
    result = await run_three_arm_experiment(**kwargs)
    return result, created, prod, prod_hashes_before


@pytest.mark.asyncio
async def test_three_arm_experiment_end_to_end(tmp_path: Path) -> None:
    """三臂各跑 2 优化题＋2 验证题：产物结构、B 无库、C 有库、A 不碰 proposer。"""
    result, created, prod, prod_hashes_before = await _run_experiment(tmp_path)

    out = tmp_path / "out"
    assert (out / "experiment-summary.json").is_file()
    assert (out / "experiment-summary.md").is_file()
    summary = json.loads((out / "experiment-summary.json").read_text(encoding="utf-8"))
    assert summary["task_sets"] == {
        "optimization": ["opt-1", "opt-2"],
        "validation": ["val-stable", "val-flip"],
    }
    for arm in ("A", "B", "C"):
        entry = summary["arms"][arm]
        assert entry["metrics"]["pass_rate"] is not None
        for name in ("retrieval_hit", "citation_precision", "keyword_coverage"):
            assert name in entry["metrics"]
        assert (out / f"arm-{arm.lower()}" / "validation-eval.json").is_file()
        assert result.arms[arm].eval_report

    # 经验开关对照：B 不 retain → 0 条；C retain → 至少 opt-1 一条。
    assert summary["arms"]["B"]["library_entries"] == 0
    assert summary["arms"]["C"]["library_entries"] >= 1
    # A 臂不跑优化流：工厂只为 B、C 各构造一次 proposer。
    assert len(created) == 2
    assert all(proposer._calls for proposer in created)
    # B/C 两题都真正跑过优化（非 skipped）。
    for arm in ("B", "C"):
        assert summary["arms"][arm]["optimized_task_ids"] == ["opt-1", "opt-2"]
        assert summary["arms"][arm]["skipped_task_ids"] == []
    # 生产 harness 只读：哈希不变。
    assert platform_file_hashes(prod) == prod_hashes_before


@pytest.mark.asyncio
async def test_three_arm_flips_match_fixture(tmp_path: Path) -> None:
    """翻转清单与夹具预期一致：val-flip 在 B/C 相对 A 为 fail→pass，其余无翻转。"""
    result, _created, _prod, _before = await _run_experiment(tmp_path)
    summary = result.summary
    flips = summary["comparison"]["flips_vs_baseline"]
    for arm in ("B", "C"):
        assert flips[arm]["failToPass"] == ["val-flip"]
        assert flips[arm]["passToFail"] == []
    assert summary["comparison"]["pass_rate_delta_vs_baseline"]["B"] > 0
    assert summary["comparison"]["pass_rate_delta_vs_baseline"]["C"] > 0
    # val-flip 是 general 分类，不进关键题退化清单。
    assert summary["comparison"]["key_case_pass_to_fail_vs_baseline"] == {
        "B": [],
        "C": [],
    }


@pytest.mark.asyncio
async def test_three_arm_budget_exhaustion_marks_arms(tmp_path: Path) -> None:
    """极小预算：B/C 按预算语义整题停跑，摘要记 exhausted，评测仍以基线等价物完成。"""
    result, _created, _prod, _before = await _run_experiment(
        tmp_path, max_rollouts=0, max_proposer_calls=0
    )
    summary = result.summary
    for arm in ("B", "C"):
        entry = summary["arms"][arm]
        assert entry["optimized_task_ids"] == []
        assert entry["skipped_task_ids"] == ["opt-1", "opt-2"]
        assert entry["budget_exhausted_reason"] == "rollouts"
        assert entry["budget"]["exhausted_reason"] == "rollouts"
        assert entry["library_entries"] == 0
    # A 臂不受优化预算影响，照常评测。
    assert summary["arms"]["A"]["metrics"]["pass_rate"] is not None
    assert summary["arms"]["A"]["budget_exhausted_reason"] is None


@pytest.mark.asyncio
async def test_three_arm_rejects_overlapping_task_sets(tmp_path: Path) -> None:
    """验证集与优化集 id 重叠 → 启动前拒绝（防回流硬约束）。"""
    prod = _write_production_harness(tmp_path / "prod")
    overlapping = [
        GoldenCase(
            id="opt-1",
            question="What is the stable answer?",
            expected_sources=("doc-stable",),
            expected_keywords=("alpha",),
            category="general",
        )
    ]
    with pytest.raises(ExperimentError, match="overlap"):
        await run_three_arm_experiment(
            model=FunctionModel(_marker_aware_respond),
            model_name="function:exp-271",
            optimization_catalog=_CATALOG,
            validation_cases=overlapping,
            work_dir=tmp_path / "work",
            out_dir=tmp_path / "out",
            production_harness=prod,
            k=1,
            eval_corpus=_CORPUS,
            proposer_factory=_recording_factory([]),
        )
    # 拒绝发生在任何臂开跑前：不产出汇总。
    assert not (tmp_path / "out" / "experiment-summary.json").exists()


def test_extract_metrics_pass_rate_counts_unjudged_rows_in_denominator() -> None:
    """pass_rate 与 release_judge 同口径（#277 M4 / #275 L-07）：未判行入分母。

    三行 pass/fail/未判各一：新口径 1/3（旧口径排除未判行为 1/2）。
    """
    report = {
        "cases": [
            {"id": "c-pass", "scores": {"passed": True}},
            {"id": "c-fail", "scores": {"passed": False}},
            {"id": "c-unjudged", "scores": {}},
        ],
        "summary": {"overall": {}},
    }
    metrics = extract_metrics(report)
    assert metrics["pass_rate"] == pytest.approx(1 / 3)


def test_experiment_cli_rejects_out_dir_inside_production_harness(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """--out-dir 防呆（#275 L-22）：产物目录落进生产 harness 内先于模型解析拒绝。"""
    from agent_services.evals.harness2.experiment_run import main

    tasks = tmp_path / "tasks.jsonl"
    tasks.write_text(
        json.dumps({"id": "opt-1", "question": "First multi-step site procedure"}) + "\n",
        encoding="utf-8",
    )
    validation = tmp_path / "validation.jsonl"
    validation.write_text(
        json.dumps(
            {
                "id": "val-1",
                "question": "北窗咖啡每周哪一天公休？",
                "expected_sources": ["cafe-hours"],
                "expected_keywords": ["周二"],
                "category": "hours",
            }
        )
        + "\n",
        encoding="utf-8",
    )
    prod = tmp_path / "harness"
    prod.mkdir()

    code = main(
        [
            "--tasks-file",
            str(tasks),
            "--validation-cases",
            str(validation),
            "--production-harness",
            str(prod),
            "--out-dir",
            str(prod / "experiment-out"),
        ]
    )
    captured = capsys.readouterr()
    assert code == 1
    assert "--out-dir" in captured.err
