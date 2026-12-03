"""Issue #270 / U06：发布判定器七条件（最小 dict 夹具驱动，不跑真评测）。"""

from __future__ import annotations

from typing import Any

from agent_services.evals.harness2.apply_candidate import (
    base_hashes_sha256,
    candidate_diff_sha256,
    canonical_mapping_sha256,
)
from agent_services.evals.harness2.constants import EDITABLE_PLATFORM_FILE
from agent_services.evals.harness2.release_judge import JudgeConfig, judge_release


def _row(
    case_id: str,
    category: str,
    passed: bool | None,
    **extra: Any,
) -> dict[str, Any]:
    row: dict[str, Any] = {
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
    row.update(extra)
    return row


# 题集内容哈希夹具值（#274）：报告指纹与 binding coverage 同值，②才
# 能核对通过；改一侧即模拟「换了一套题集」。
_CASES_SHA = "e" * 64


def _report(
    rows: list[dict[str, Any]],
    *,
    overall: dict[str, Any] | None = None,
    usage: bool = True,
    latency: bool = True,
) -> dict[str, Any]:
    report: dict[str, Any] = {
        "model": "function:judge",
        "fingerprint": {"casesContentSha256": _CASES_SHA},
        "summary": {
            "overall": overall
            or {
                "count": len(rows),
                "retrieval_hit": 0.95,
                "citation_precision": 0.97,
                "keyword_coverage": 0.86,
                "refusal_correct": None,
                "passed": None,
            },
            "byCategory": {},
        },
        "cases": rows,
    }
    if usage:
        report["usage"] = {"inputTokens": 1000, "outputTokens": 500}
    if latency:
        report["meanLatencyMs"] = 1500.0
    return report


def _source() -> dict[str, Any]:
    return {
        "candidate_diff": {EDITABLE_PLATFORM_FILE: "# Tool guidance\njudge\n"},
        "base_harness_hashes": {
            "background.md": "bg",
            "guardrails.md": "gr",
            "tool_guidance.md": "tg",
        },
    }


def _binding(
    source: dict[str, Any],
    candidate_report: dict[str, Any],
    *,
    coverage_total: int | None = None,
    fingerprint: dict[str, Any] | None = None,
) -> dict[str, Any]:
    rows = candidate_report["cases"]
    return {
        "exit_code": 0,
        "scratch_harness": "fixture",
        "candidate_sha256": candidate_diff_sha256(source["candidate_diff"]),
        "base_sha256": base_hashes_sha256(source["base_harness_hashes"]),
        "eval_report_sha256": canonical_mapping_sha256(candidate_report),
        "config_fingerprint": fingerprint
        if fingerprint is not None
        else {"model": "function:judge", "harnessContentSha256": "a" * 64},
        "case_coverage": {
            "total": len(rows) if coverage_total is None else coverage_total,
            "scored": len(rows),
            "unscored": [],
            "blocked": [],
            "cases_content_sha256": _CASES_SHA,
        },
    }


def _baseline() -> dict[str, Any]:
    return _report(
        [
            _row("key-1", "unanswerable", True),
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", False),
        ],
        overall={
            "count": 3,
            "retrieval_hit": 0.94,
            "citation_precision": 0.97,
            "keyword_coverage": 0.85,
            "refusal_correct": 1.0,
            "passed": 2 / 3,
        },
    )


def _candidate() -> dict[str, Any]:
    return _report(
        [
            _row("key-1", "unanswerable", True),
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", True),
        ]
    )


def _by_name(verdict: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {item["name"]: item for item in verdict["conditions"]}


def test_all_seven_conditions_pass() -> None:
    source = _source()
    candidate = _candidate()
    verdict = judge_release(
        candidate,
        _baseline(),
        _binding(source, candidate),
        source_report=source,
    )
    assert verdict["passed"] is True
    assert [item["status"] for item in verdict["conditions"]] == ["passed"] * 7
    assert [item["name"] for item in verdict["conditions"]] == [
        "binding_hashes_consistent",
        "case_set_complete",
        "fingerprint_harness_content",
        "no_unscored_or_blocked",
        "key_cases_no_regression",
        "verifiable_improvement",
        "latency_cost_within_limits",
    ]


def test_key_case_regression_fails_condition5() -> None:
    source = _source()
    candidate = _report(
        [
            _row("key-1", "unanswerable", False),
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", True),
            _row("ans-3", "access", True),
        ]
    )
    verdict = judge_release(
        candidate,
        _baseline(),
        _binding(source, candidate),
        source_report=source,
    )
    conditions = _by_name(verdict)
    assert conditions["key_cases_no_regression"]["status"] == "failed"
    assert "key-1" in conditions["key_cases_no_regression"]["detail"]
    # 其余可比条件不受影响：pass 率 3/4 仍高于基线 2/3。
    assert conditions["verifiable_improvement"]["status"] == "passed"
    assert verdict["passed"] is False


def test_key_case_missing_in_candidate_fails_condition5() -> None:
    source = _source()
    candidate = _report(
        [
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", True),
        ]
    )
    verdict = judge_release(
        candidate,
        _baseline(),
        _binding(source, candidate),
        source_report=source,
    )
    condition = _by_name(verdict)["key_cases_no_regression"]
    assert condition["status"] == "failed"
    assert "key-1" in condition["detail"]
    assert "missing" in condition["detail"]
    assert verdict["passed"] is False


def test_rescore_override_unmasks_refusal_regression() -> None:
    """基线拒答题原判 False（旧词表）；rescore 覆盖后真实退化现形。"""
    source = _source()
    baseline = _baseline()
    baseline["cases"][0] = _row("key-1", "unanswerable", False)
    candidate = _report(
        [
            _row("key-1", "unanswerable", False),
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", True),
        ]
    )
    binding = _binding(source, candidate)

    naive = judge_release(candidate, baseline, binding, source_report=source)
    # 无覆盖时基线关键题原判全灭、compared=0：#275 L-08 起真空结论记
    # unknown 不放行（旧口径为 passed，正是本用例要揭的掩盖面之一）。
    assert _by_name(naive)["key_cases_no_regression"]["status"] == "unknown"

    rescored = judge_release(
        candidate,
        baseline,
        binding,
        source_report=source,
        config=JudgeConfig(baseline_rescore_passed={"key-1": True}),
    )
    condition = _by_name(rescored)["key_cases_no_regression"]
    assert condition["status"] == "failed"
    assert "key-1" in condition["detail"]
    assert rescored["passed"] is False


def test_fingerprint_without_harness_content_sha_fails_condition3() -> None:
    source = _source()
    candidate = _candidate()
    binding = _binding(source, candidate, fingerprint={"model": "function:judge"})
    verdict = judge_release(candidate, _baseline(), binding, source_report=source)
    assert _by_name(verdict)["fingerprint_harness_content"]["status"] == "failed"
    assert verdict["passed"] is False


def test_coverage_total_mismatch_fails_condition2() -> None:
    source = _source()
    candidate = _candidate()
    binding = _binding(source, candidate, coverage_total=99)
    verdict = judge_release(candidate, _baseline(), binding, source_report=source)
    condition = _by_name(verdict)["case_set_complete"]
    assert condition["status"] == "failed"
    assert "99" in condition["detail"]
    assert verdict["passed"] is False


def test_missing_latency_and_usage_is_unknown_and_blocks_verdict() -> None:
    source = _source()
    candidate = _report(
        [
            _row("key-1", "unanswerable", True),
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", True),
        ],
        usage=False,
        latency=False,
    )
    verdict = judge_release(
        candidate,
        _baseline(),
        _binding(source, candidate),
        source_report=source,
    )
    conditions = _by_name(verdict)
    assert conditions["latency_cost_within_limits"]["status"] == "unknown"
    for name, item in conditions.items():
        if name != "latency_cost_within_limits":
            assert item["status"] == "passed", (name, item)
    assert verdict["passed"] is False


def test_latency_over_threshold_fails_condition7() -> None:
    source = _source()
    candidate = _report(
        [
            _row("key-1", "unanswerable", True, durationMs=200_000),
            _row("ans-1", "hours", True, durationMs=200_000),
            _row("ans-2", "menu", True, durationMs=200_000),
        ],
        latency=False,
    )
    verdict = judge_release(
        candidate,
        _baseline(),
        _binding(source, candidate),
        source_report=source,
    )
    condition = _by_name(verdict)["latency_cost_within_limits"]
    assert condition["status"] == "failed"
    assert "latency" in condition["detail"]
    assert verdict["passed"] is False


def test_tampered_source_fails_condition1() -> None:
    source = _source()
    candidate = _candidate()
    binding = _binding(source, candidate)
    tampered = _source()
    tampered["candidate_diff"] = {EDITABLE_PLATFORM_FILE: "# Tool guidance\nevil\n"}
    verdict = judge_release(candidate, _baseline(), binding, source_report=tampered)
    condition = _by_name(verdict)["binding_hashes_consistent"]
    assert condition["status"] == "failed"
    assert "candidate_sha256" in condition["detail"]
    assert verdict["passed"] is False


def test_unscored_case_fails_condition4() -> None:
    source = _source()
    candidate = _report(
        [
            _row("key-1", "unanswerable", True),
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", None, unscored=True),
        ]
    )
    binding = _binding(source, candidate)
    binding["case_coverage"]["unscored"] = ["ans-2"]
    binding["case_coverage"]["scored"] = 2
    verdict = judge_release(candidate, _baseline(), binding, source_report=source)
    condition = _by_name(verdict)["no_unscored_or_blocked"]
    assert condition["status"] == "failed"
    assert "ans-2" in condition["detail"]
    assert verdict["passed"] is False


def test_no_improvement_fails_condition6() -> None:
    source = _source()
    candidate = _report(
        [
            _row("key-1", "unanswerable", True),
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", False),
        ]
    )
    verdict = judge_release(
        candidate,
        _baseline(),
        _binding(source, candidate),
        source_report=source,
    )
    condition = _by_name(verdict)["verifiable_improvement"]
    assert condition["status"] == "failed"
    assert "did not improve" in condition["detail"]
    assert verdict["passed"] is False


def test_metric_degradation_beyond_tolerance_fails_condition6() -> None:
    source = _source()
    candidate = _candidate()
    candidate["summary"]["overall"]["citation_precision"] = 0.90  # 基线 0.97，跌 0.07
    verdict = judge_release(
        candidate,
        _baseline(),
        _binding(source, candidate),
        source_report=source,
    )
    condition = _by_name(verdict)["verifiable_improvement"]
    assert condition["status"] == "failed"
    assert "citation_precision" in condition["detail"]
    assert verdict["passed"] is False


def test_missing_baseline_marks_compare_conditions_unknown() -> None:
    source = _source()
    candidate = _candidate()
    verdict = judge_release(
        candidate,
        None,
        _binding(source, candidate),
        source_report=source,
    )
    conditions = _by_name(verdict)
    assert conditions["key_cases_no_regression"]["status"] == "unknown"
    assert conditions["verifiable_improvement"]["status"] == "unknown"
    assert verdict["passed"] is False


def test_case_set_hash_mismatch_fails_condition2() -> None:
    """#274：题数对得上但题集内容哈希不同（换了一套题集评测）→ ② failed。"""
    source = _source()
    candidate = _candidate()
    binding = _binding(source, candidate)
    binding["case_coverage"]["cases_content_sha256"] = "f" * 64
    verdict = judge_release(candidate, _baseline(), binding, source_report=source)
    condition = _by_name(verdict)["case_set_complete"]
    assert condition["status"] == "failed"
    assert "cases_content_sha256" in condition["detail"]
    assert verdict["passed"] is False


def test_case_set_hash_missing_on_either_side_is_unknown_condition2() -> None:
    """#274：旧盖章（binding 无题集哈希）或旧报告（指纹无题集哈希）→
    ② unknown：题数虽对得上，题集身份无从验证，fail-closed。"""
    source = _source()
    candidate = _candidate()
    binding = _binding(source, candidate)
    del binding["case_coverage"]["cases_content_sha256"]
    verdict = judge_release(candidate, _baseline(), binding, source_report=source)
    condition = _by_name(verdict)["case_set_complete"]
    assert condition["status"] == "unknown"
    assert "identity unverified" in condition["detail"]
    assert verdict["passed"] is False

    candidate_no_fp = _candidate()
    del candidate_no_fp["fingerprint"]
    binding2 = _binding(source, candidate_no_fp)
    verdict2 = judge_release(
        candidate_no_fp, _baseline(), binding2, source_report=source
    )
    assert _by_name(verdict2)["case_set_complete"]["status"] == "unknown"
    assert verdict2["passed"] is False


def test_file_stamped_binding_without_path_is_unknown_condition1() -> None:
    """#274：binding 的 eval_report_sha256 是文件级哈希（kind=file）但
    判定未给落盘路径 → ① unknown，不拿 dict 哈希冒充核对通过。"""
    source = _source()
    candidate = _candidate()
    binding = _binding(source, candidate)
    binding["eval_report_sha256"] = "f" * 64
    binding["eval_report_hash_kind"] = "file"
    verdict = judge_release(candidate, _baseline(), binding, source_report=source)
    condition = _by_name(verdict)["binding_hashes_consistent"]
    assert condition["status"] == "unknown"
    assert "file-stamped" in condition["detail"]
    assert verdict["passed"] is False


# ---------------------------------------------------------------------------
# Issue #275：⑥ fail-closed 化（M-09）/ pass 率分母（L-07）/ ⑤真空拒绝（L-08）
# ---------------------------------------------------------------------------


def test_missing_aggregate_metric_on_candidate_fails_condition6() -> None:
    """⑥（#275 M-09）：候选缺一个聚合指标 → failed，不再 skipped 豁免。"""
    source = _source()
    candidate = _candidate()
    del candidate["summary"]["overall"]["keyword_coverage"]
    verdict = judge_release(
        candidate, _baseline(), _binding(source, candidate), source_report=source
    )
    condition = _by_name(verdict)["verifiable_improvement"]
    assert condition["status"] == "failed"
    assert "keyword_coverage" in condition["detail"]
    assert "not verifiable" in condition["detail"]
    assert verdict["passed"] is False


def test_non_numeric_aggregate_metric_on_baseline_fails_condition6() -> None:
    """⑥（#275 M-09）：基线侧指标写成字符串（非数值）同样记 failed。"""
    source = _source()
    candidate = _candidate()
    baseline = _baseline()
    baseline["summary"]["overall"]["retrieval_hit"] = "n/a"
    verdict = judge_release(
        candidate, baseline, _binding(source, candidate), source_report=source
    )
    condition = _by_name(verdict)["verifiable_improvement"]
    assert condition["status"] == "failed"
    assert "retrieval_hit" in condition["detail"]
    assert verdict["passed"] is False


def test_pass_rate_denominator_includes_unjudged_rows() -> None:
    """⑥ pass 率分母（#275 L-07）：缺 passed 的行进分母不算 pass。

    候选 3 题中 ans-2 无 scores.passed：旧口径分母剔除它得 2/2=1.0
    （相对基线 2/3 有改善）；新口径 2/3，与基线持平 → 无改善 failed。
    """
    source = _source()
    candidate = _report(
        [
            _row("key-1", "unanswerable", True),
            _row("ans-1", "hours", True),
            {"id": "ans-2", "category": "menu", "scores": {}},
        ]
    )
    verdict = judge_release(
        candidate, _baseline(), _binding(source, candidate), source_report=source
    )
    condition = _by_name(verdict)["verifiable_improvement"]
    assert condition["status"] == "failed"
    assert "did not improve" in condition["detail"]
    assert verdict["passed"] is False


def test_key_cases_vacuous_when_no_baseline_key_case_passed() -> None:
    """⑤（#275 L-08）：基线关键题无一 pass → compared=0 记 unknown，不真空放行。"""
    source = _source()
    candidate = _candidate()
    baseline = _report(
        [
            _row("key-1", "unanswerable", False),
            _row("ans-1", "hours", True),
            _row("ans-2", "menu", True),
        ],
        overall={
            "count": 3,
            "retrieval_hit": 0.94,
            "citation_precision": 0.97,
            "keyword_coverage": 0.85,
            "refusal_correct": 1.0,
            "passed": 2 / 3,
        },
    )
    verdict = judge_release(
        candidate, baseline, _binding(source, candidate), source_report=source
    )
    condition = _by_name(verdict)["key_cases_no_regression"]
    assert condition["status"] == "unknown"
    assert "compared=0" in condition["detail"]
    assert verdict["passed"] is False
