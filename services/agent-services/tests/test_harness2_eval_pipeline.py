"""Issue #260：Harness²→eval 沙箱联跑（夹具 + 假模型，不写生产 harness/）。"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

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

from agent_services.agent.harness import default_harness_directory
from agent_services.evals.harness2.apply_candidate import (
    ApplyCandidateError,
    base_hashes_sha256,
    candidate_diff_sha256,
    canonical_mapping_sha256,
)
from agent_services.evals.harness2.constants import EDITABLE_PLATFORM_FILE
from agent_services.evals.harness2.eval_pipeline import (
    EvalPipelineError,
    assert_scratch_is_not_production,
    main,
    materialize_candidate_to_scratch,
    run_eval_pipeline,
    stamp_eval_binding,
)
from agent_services.evals.harness2.hashing import platform_file_hashes
from agent_services.evals.run_answer_eval import (
    REGRESSION_EXIT,
    harness_content_sha256,
    load_cases,
    run_answer_eval,
)

POISON = "POISON-GUIDANCE-260"


def _write_source_harness(root: Path, *, guidance: str = "baseline guidance\n") -> Path:
    root.mkdir(parents=True, exist_ok=True)
    (root / "background.md").write_text("bg\n", encoding="utf-8")
    (root / "guardrails.md").write_text("gr\n", encoding="utf-8")
    (root / "tool_guidance.md").write_text(guidance, encoding="utf-8")
    return root


def _h0b_report(
    tmp_path: Path,
    candidate_diff: dict[str, str],
    name: str = "h0b.json",
    *,
    smoke: bool = False,
) -> Path:
    path = tmp_path / name
    path.write_text(
        json.dumps(
            {
                "task_id": "guidance-1",
                "k": 1,
                "ok": True,
                "smoke": smoke,
                "candidate_diff": candidate_diff,
                "production_harness_unchanged": True,
                "base_harness_hashes": {
                    "background.md": "bg",
                    "guardrails.md": "gr",
                    "tool_guidance.md": "tg",
                },
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )
    return path


class _SearchThenAnswer:
    """先检索再据工具返回作答（与 baseline 测同路径）。"""

    def respond(self, messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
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
                    return ModelResponse(parts=[TextPart(content)])
                if isinstance(part, UserPromptPart) and isinstance(part.content, str):
                    question = part.content
        return ModelResponse(parts=[ToolCallPart("search_site_knowledge", {"query": question})])


class _PoisonAware(_SearchThenAnswer):
    """系统提示含毒 guidance 时故意答错，制造 pass→fail 翻转。"""

    def respond(self, messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        for message in messages:
            for part in getattr(message, "parts", []):
                if isinstance(part, SystemPromptPart) and POISON in part.content:
                    return ModelResponse(parts=[TextPart("编造答案，不含期望关键词。")])
        return super().respond(messages, info)


def test_refuse_scratch_equal_to_production() -> None:
    prod = Path(default_harness_directory())
    with pytest.raises(EvalPipelineError, match="must not be the production"):
        assert_scratch_is_not_production(prod)


def test_materialize_writes_scratch_only(tmp_path: Path) -> None:
    source = _write_source_harness(tmp_path / "source")
    # 用独立「伪生产」目录作安全闸对照，避免动真生产。
    fake_prod = _write_source_harness(tmp_path / "fake-prod", guidance="prod guidance\n")
    prod_before = platform_file_hashes(fake_prod)
    scratch = tmp_path / "scratch"
    report = _h0b_report(
        tmp_path, {EDITABLE_PLATFORM_FILE: f"# Tool guidance\n{POISON}\n"}
    )

    result = materialize_candidate_to_scratch(
        report,
        scratch,
        source_harness=source,
        production_harness=fake_prod,
    )
    assert result.applied
    assert POISON in (scratch / "tool_guidance.md").read_text(encoding="utf-8")
    assert (scratch / "background.md").read_text(encoding="utf-8") == "bg\n"
    assert platform_file_hashes(fake_prod) == prod_before
    assert "prod guidance" in (fake_prod / "tool_guidance.md").read_text(encoding="utf-8")


def test_materialize_rejects_readonly_paths(tmp_path: Path) -> None:
    source = _write_source_harness(tmp_path / "source")
    scratch = tmp_path / "scratch"
    report = _h0b_report(
        tmp_path,
        {
            EDITABLE_PLATFORM_FILE: "# ok\n",
            "background.md": "evil\n",
        },
    )
    with pytest.raises(ApplyCandidateError, match="read-only|allowlist"):
        materialize_candidate_to_scratch(
            report,
            scratch,
            source_harness=source,
            production_harness=tmp_path / "unused-prod",
        )


@pytest.mark.asyncio
async def test_pipeline_keeps_real_production_unchanged(tmp_path: Path) -> None:
    prod = Path(default_harness_directory())
    before = platform_file_hashes(prod)
    source = _write_source_harness(tmp_path / "source")
    scratch = tmp_path / "scratch"
    report = _h0b_report(
        tmp_path, {EDITABLE_PLATFORM_FILE: "# Tool guidance\ncandidate body\n"}
    )
    case = {item.id: item for item in load_cases()}["zh-proper-hours"]

    pipeline = await run_eval_pipeline(
        report,
        FunctionModel(_SearchThenAnswer().respond),
        model_name="function:pipe-260",
        cases=[case],
        cases_file="evals/golden_qa.jsonl",
        scratch_dir=scratch,
        source_harness=source,
    )
    assert pipeline.production_unchanged
    assert platform_file_hashes(prod) == before
    assert pipeline.eval_run.report["harnessDir"] == str(scratch)
    assert "candidate body" in (scratch / "tool_guidance.md").read_text(encoding="utf-8")
    assert pipeline.exit_code == 0
    stamped = json.loads(report.read_text(encoding="utf-8"))
    assert stamped["eval_binding"]["exit_code"] == pipeline.exit_code
    assert stamped["eval_binding"]["scratch_harness"] == str(scratch)
    # 强绑定（#267）：内容哈希与报告现内容重算一致。
    binding = stamped["eval_binding"]
    assert binding["candidate_sha256"] == candidate_diff_sha256(
        stamped["candidate_diff"]
    )
    assert binding["base_sha256"] == base_hashes_sha256(
        stamped["base_harness_hashes"]
    )
    # 发布判定器（#270）：真实评测报告无延迟/用量字段（⑦ unknown），且
    # 本轮只跑 1 题、基线关键题未覆盖（⑤ failed）→ fail-closed 不采纳。
    assert binding["acceptance"] is False
    assert binding["judge"]["passed"] is False
    assert binding["case_coverage"]["unscored"] == []
    assert binding["case_coverage"]["blocked"] == []
    assert binding["case_coverage"]["scored"] == binding["case_coverage"]["total"] == 1
    assert binding["config_fingerprint"]["harnessContentSha256"]


@pytest.mark.asyncio
async def test_poison_guidance_flips_baseline(tmp_path: Path) -> None:
    source = _write_source_harness(tmp_path / "source", guidance="clean guidance\n")
    case = {item.id: item for item in load_cases()}["zh-proper-hours"]
    model = FunctionModel(_PoisonAware().respond)

    baseline = await run_answer_eval(
        model,
        model_name="function:pipe-260",
        cases=[case],
        harness_dir=str(source),
        cases_file="evals/golden_qa.jsonl",
    )
    assert baseline.report["cases"][0]["scores"]["passed"] is True  # type: ignore[index]

    report = _h0b_report(
        tmp_path, {EDITABLE_PLATFORM_FILE: f"# Tool guidance\n{POISON}\n"}
    )
    scratch = tmp_path / "scratch"
    pipeline = await run_eval_pipeline(
        report,
        model,
        model_name="function:pipe-260",
        cases=[case],
        cases_file="evals/golden_qa.jsonl",
        baseline_report=baseline.report,
        scratch_dir=scratch,
        source_harness=source,
    )
    assert POISON in (scratch / "tool_guidance.md").read_text(encoding="utf-8")
    diff = pipeline.eval_run.report["baselineDiff"]
    assert isinstance(diff, dict)
    flips = diff["flips"]
    assert isinstance(flips, dict)
    assert "zh-proper-hours" in flips["passToFail"]
    assert pipeline.exit_code == REGRESSION_EXIT
    assert pipeline.production_unchanged


def _fake_eval_report(scratch: Path, cases: list[dict]) -> dict:
    return {
        "fingerprint": {
            "model": "function:stamp",
            "passRule": "fixture",
            "casesFile": {"path": "evals/golden_qa.jsonl", "count": len(cases)},
            "casesContentSha256": "c" * 64,
            "corpus": {"documents": 1, "sha256": "a" * 64},
            "harnessDir": str(scratch),
            "skills": [],
            "lessons": {"file": None, "count": 0},
        },
        "cases": cases,
    }


def _stamp_payload(scratch: Path) -> dict:
    return {
        "candidate_diff": {EDITABLE_PLATFORM_FILE: "# Tool guidance\nstamped\n"},
        "base_harness_hashes": platform_file_hashes(scratch),
    }


def test_stamp_binding_unscored_case_blocks_acceptance(tmp_path: Path) -> None:
    """#267：评测含 unscored 题 → stamp 出的 acceptance 为 False 并单列题 id。"""
    scratch = _write_source_harness(tmp_path / "scratch")
    eval_report = _fake_eval_report(
        scratch,
        [
            {"id": "case-ok", "passed": True},
            {"id": "case-unscored", "unscored": True, "passed": None},
        ],
    )
    eval_report_path = tmp_path / "answer-eval.json"
    eval_report_path.write_text(
        json.dumps(eval_report, indent=2) + "\n", encoding="utf-8"
    )
    payload = _stamp_payload(scratch)

    binding = stamp_eval_binding(
        payload,
        exit_code=0,
        scratch_harness=scratch,
        eval_report=eval_report,
        eval_report_path=eval_report_path,
    )

    assert binding["acceptance"] is False
    assert binding["case_coverage"] == {
        "total": 2,
        "scored": 1,
        "unscored": ["case-unscored"],
        "blocked": [],
        "cases_content_sha256": "c" * 64,
    }
    assert binding["candidate_sha256"] == candidate_diff_sha256(
        payload["candidate_diff"]
    )
    assert binding["base_sha256"] == base_hashes_sha256(
        payload["base_harness_hashes"]
    )
    assert binding["eval_report_sha256"] == hashlib.sha256(
        eval_report_path.read_bytes()
    ).hexdigest()
    assert binding["config_fingerprint"]["harnessDir"] == str(scratch)
    assert binding["config_fingerprint"]["harnessContentSha256"]
    assert payload["eval_binding"] is binding


def test_stamp_binding_blocked_case_blocks_acceptance(tmp_path: Path) -> None:
    scratch = _write_source_harness(tmp_path / "scratch")
    eval_report = _fake_eval_report(
        scratch,
        [
            {"id": "case-ok", "passed": True},
            {"id": "case-blocked", "blocked": True, "passed": None},
        ],
    )
    binding = stamp_eval_binding(
        _stamp_payload(scratch),
        exit_code=0,
        scratch_harness=scratch,
        eval_report=eval_report,
    )
    assert binding["acceptance"] is False
    assert binding["case_coverage"]["blocked"] == ["case-blocked"]
    assert binding["case_coverage"]["scored"] == 1


def _scored_row(case_id: str, category: str, passed: bool) -> dict:
    return {
        "id": case_id,
        "category": category,
        "scores": {
            "retrieval_hit": True,
            "citation_precision": 1.0,
            "keyword_coverage": 1.0,
            "refusal_correct": None,
            "passed": passed,
        },
    }


def _fake_baseline_report() -> dict:
    """判定器对照基线：pass 率 1/2，关键题（不可答）基线 pass。"""
    return {
        "summary": {
            "overall": {
                "count": 2,
                "retrieval_hit": 0.9,
                "citation_precision": 0.99,
                "keyword_coverage": 0.9,
                "refusal_correct": 1.0,
                "passed": 0.5,
            },
            "byCategory": {},
        },
        "cases": [
            _scored_row("case-a", "hours", False),
            _scored_row("case-b", "unanswerable", True),
        ],
    }


def test_stamp_binding_clean_run_is_accepted(tmp_path: Path) -> None:
    """#270：判定器七条件全过（相对基线有改善、关键题无退化、延迟/用量
    字段齐全）→ binding.judge.passed 且 acceptance True。"""
    scratch = _write_source_harness(tmp_path / "scratch")
    eval_report = _fake_eval_report(
        scratch,
        [
            _scored_row("case-a", "hours", True),
            _scored_row("case-b", "unanswerable", True),
        ],
    )
    eval_report["summary"] = {
        "overall": {
            "count": 2,
            "retrieval_hit": 1.0,
            "citation_precision": 1.0,
            "keyword_coverage": 1.0,
            "refusal_correct": 1.0,
            "passed": 1.0,
        },
        "byCategory": {},
    }
    eval_report["usage"] = {"inputTokens": 100, "outputTokens": 50}
    eval_report["meanLatencyMs"] = 120.0
    binding = stamp_eval_binding(
        _stamp_payload(scratch),
        exit_code=0,
        scratch_harness=scratch,
        eval_report=eval_report,
        baseline_report=_fake_baseline_report(),
    )
    assert binding["judge"]["passed"] is True
    assert binding["acceptance"] is True
    assert binding["case_coverage"] == {
        "total": 2,
        "scored": 2,
        "unscored": [],
        "blocked": [],
        "cases_content_sha256": "c" * 64,
    }
    # 未落盘时 eval_report_sha256 恒为文件级（#274）：按 run_answer_eval
    # 写盘格式序列化报告 dict 后的字节哈希，可逐字手算核对。
    expected_file_sha = hashlib.sha256(
        (json.dumps(eval_report, ensure_ascii=False, indent=2) + "\n").encode(
            "utf-8"
        )
    ).hexdigest()
    assert binding["eval_report_sha256"] == expected_file_sha
    assert binding["eval_report_hash_kind"] == "file"


def test_harness_content_hash_matches_harness2_fingerprint(tmp_path: Path) -> None:
    """#274：run_answer_eval.harness_content_sha256 与 harness2 侧
    _config_fingerprint 的 harnessContentSha256 口径逐字一致——两处
    实现互不 import（依赖方向），靠本断言锁口径不漂移。"""
    scratch = _write_source_harness(tmp_path / "scratch")
    assert harness_content_sha256(str(scratch)) == canonical_mapping_sha256(
        platform_file_hashes(scratch)
    )
    assert harness_content_sha256(str(tmp_path / "missing")) is None


def test_stamp_binding_legacy_report_without_cases_hash_not_accepted(
    tmp_path: Path,
) -> None:
    """#274：评测报告指纹无 casesContentSha256（旧报告）→ coverage 不带
    题集哈希、判定器② unknown → acceptance False（fail-closed）。"""
    scratch = _write_source_harness(tmp_path / "scratch")
    eval_report = _fake_eval_report(
        scratch,
        [
            _scored_row("case-a", "hours", True),
            _scored_row("case-b", "unanswerable", True),
        ],
    )
    del eval_report["fingerprint"]["casesContentSha256"]
    eval_report["summary"] = {
        "overall": {
            "count": 2,
            "retrieval_hit": 1.0,
            "citation_precision": 1.0,
            "keyword_coverage": 1.0,
            "refusal_correct": 1.0,
            "passed": 1.0,
        },
        "byCategory": {},
    }
    eval_report["usage"] = {"inputTokens": 100, "outputTokens": 50}
    eval_report["meanLatencyMs"] = 120.0
    binding = stamp_eval_binding(
        _stamp_payload(scratch),
        exit_code=0,
        scratch_harness=scratch,
        eval_report=eval_report,
        baseline_report=_fake_baseline_report(),
    )
    assert "cases_content_sha256" not in binding["case_coverage"]
    conditions = {item["name"]: item for item in binding["judge"]["conditions"]}
    assert conditions["case_set_complete"]["status"] == "unknown"
    assert binding["acceptance"] is False


def test_stamp_binding_nonzero_exit_or_missing_fingerprint_not_accepted(
    tmp_path: Path,
) -> None:
    scratch = _write_source_harness(tmp_path / "scratch")
    clean = _fake_eval_report(scratch, [{"id": "case-a", "passed": True}])
    binding = stamp_eval_binding(
        _stamp_payload(scratch),
        exit_code=3,
        scratch_harness=scratch,
        eval_report=clean,
    )
    assert binding["acceptance"] is False

    no_fingerprint = _fake_eval_report(scratch, [{"id": "case-a", "passed": True}])
    del no_fingerprint["fingerprint"]
    binding = stamp_eval_binding(
        _stamp_payload(scratch),
        exit_code=0,
        scratch_harness=scratch,
        eval_report=no_fingerprint,
    )
    assert binding["acceptance"] is False


def test_refuse_smoke_report(tmp_path: Path) -> None:
    source = _write_source_harness(tmp_path / "source")
    scratch = tmp_path / "scratch"
    report = _h0b_report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nsmoke\n"},
        smoke=True,
    )
    with pytest.raises(ApplyCandidateError, match="smoke"):
        materialize_candidate_to_scratch(
            report,
            scratch,
            source_harness=source,
            production_harness=tmp_path / "unused-prod",
        )


def test_cli_rejects_bad_report(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    source = _write_source_harness(tmp_path / "source")
    scratch = tmp_path / "scratch"
    report = _h0b_report(tmp_path, {"background.md": "nope\n"})
    # CLI 真模型路径：无模型时 BLOCKED；这里用坏 candidate 在 materialize
    # 前就会 FAIL——但 main 先查模型。用 monkeypatch 测 materialize 错误路径
    # 更稳：直接调 materialize。
    with pytest.raises(ApplyCandidateError):
        materialize_candidate_to_scratch(
            report,
            scratch,
            source_harness=source,
            production_harness=tmp_path / "prod-sentinel",
        )
    # CLI 对缺失基线先于跑分报错
    code = main(
        [
            str(_h0b_report(tmp_path, {EDITABLE_PLATFORM_FILE: "# x\n"}, name="ok.json")),
            "--baseline",
            str(tmp_path / "missing-baseline.json"),
            "--scratch-dir",
            str(scratch),
            "--source-harness",
            str(source),
        ]
    )
    captured = capsys.readouterr()
    # 输入文件加载失败自 #275 M-11 起归 FAIL_EXIT(1)（旧口径为 2）。
    assert code == 1
    assert "ERROR" in captured.err
