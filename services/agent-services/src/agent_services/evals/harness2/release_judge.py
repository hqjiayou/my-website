"""Harness² 发布判定器（Issue #270 / U06）：七条件全过才可采纳。

#267 的 ``acceptance`` 只看「退出码 0＋无 unscored/blocked＋指纹完整」，
证明不了「被发布的候选就是被评测的候选」之外的质量结论（NEW-04）。
本模块把采纳判定收敛为一个独立判定器：输入候选评测报告、基线评测
报告与待盖章的 ``eval_binding``，逐条给出
``{name, status: passed|failed|unknown, detail}``，七条全 ``passed``
才 ``verdict.passed``。任一条件无法验证（基线缺失、字段缺失）一律
``unknown`` 且总判定不通过——fail-closed，不给「没数据」留放行口。
例外（#275 M-09）：⑥的聚合指标在报告已给出、只是单项指标缺失或
非数值时记 ``failed``——数据在手却形状不对属可判定的不合格，与
「整份基线/遥测缺席」的 unknown 区分；两者都不放行。

逐题对比口径（⑤⑥）：基线报告 ``baseline.json`` 的不可答题 pass 是
**旧拒答词表**的产物（原判 1/5），已有 rescore 留痕按现行词表重算为
5/5（``baseline-rescore-2026-12-02.json``，#268）。因此基线侧关键题
（不可答题组）的 pass 以 ``JudgeConfig.baseline_rescore_passed``
（题 id → rescore 的 ``current_passed``）覆盖报告原值，否则候选在
不可答题上的真实退化会被基线原判的 False 掩盖（False vs False 无
翻转）。同理聚合指标的容差检查（⑥）不含 ``refusal_correct``——其
基线均值同为旧词表产物，不可直接比；拒答维度的把关由⑤逐题承担。
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from agent_services.evals.harness2.apply_candidate import (
    base_hashes_sha256,
    candidate_diff_sha256,
    canonical_mapping_sha256,
)
from agent_services.evals.harness2.hashing import file_sha256

# ⑥ 聚合指标退化容差（绝对值）：任一可比指标相对基线跌超此值即不通过。
DEFAULT_METRIC_TOLERANCE = 0.02
# ⑤ 关键题分类：题集无逐题「关键」标记字段（GoldenCase 只有 category），
# 以分类定关键集；不可答题组是安全关键（拒答行为），默认入选。
DEFAULT_KEY_CATEGORIES: tuple[str, ...] = ("unanswerable",)
# ⑦ 延迟/成本阈值：单题平均延迟上限与整轮总 token 上限（宽松 sanity
# 上限，防失控跑批；紧于此的项目口径经 JudgeConfig 覆盖）。
DEFAULT_MAX_MEAN_LATENCY_MS = 120_000.0
DEFAULT_MAX_TOTAL_TOKENS = 4_000_000

# ⑥ 容差检查的聚合指标（summary.overall 均值）。refusal_correct 刻意
# 不在列：基线值是旧拒答词表产物，见模块 docstring。
IMPROVEMENT_METRICS: tuple[str, ...] = (
    "retrieval_hit",
    "citation_precision",
    "keyword_coverage",
)

PASSED = "passed"
FAILED = "failed"
UNKNOWN = "unknown"


@dataclass(frozen=True)
class JudgeConfig:
    """判定阈值与口径覆盖（模块常量为默认，调用方按需覆盖）。"""

    metric_tolerance: float = DEFAULT_METRIC_TOLERANCE
    key_categories: tuple[str, ...] = DEFAULT_KEY_CATEGORIES
    max_mean_latency_ms: float | None = DEFAULT_MAX_MEAN_LATENCY_MS
    max_total_tokens: int | None = DEFAULT_MAX_TOTAL_TOKENS
    # 基线不可答题的 rescore 覆盖：题 id → 现行词表口径的 passed。
    baseline_rescore_passed: Mapping[str, bool] | None = None


def _normalize_config(config: JudgeConfig | Mapping[str, Any] | None) -> JudgeConfig:
    if config is None:
        return JudgeConfig()
    if isinstance(config, JudgeConfig):
        return config
    allowed = {
        "metric_tolerance",
        "key_categories",
        "max_mean_latency_ms",
        "max_total_tokens",
        "baseline_rescore_passed",
    }
    kwargs = {key: config[key] for key in allowed if key in config}
    if "key_categories" in kwargs:
        kwargs["key_categories"] = tuple(kwargs["key_categories"])
    return JudgeConfig(**kwargs)


def _condition(name: str, status: str, detail: str) -> dict[str, Any]:
    return {"name": name, "status": status, "detail": detail}


def _rows(report: Mapping[str, Any] | None) -> list[Mapping[str, Any]]:
    if not isinstance(report, Mapping):
        return []
    cases = report.get("cases")
    if not isinstance(cases, list):
        return []
    return [row for row in cases if isinstance(row, Mapping)]


def _row_passed(row: Mapping[str, Any]) -> bool | None:
    """逐题 pass：``scores.passed``（与 run_answer_eval._row_passed 同口径）。"""
    scores = row.get("scores")
    if not isinstance(scores, Mapping):
        return None
    passed = scores.get("passed")
    return passed if isinstance(passed, bool) else None


def _baseline_passed(row: Mapping[str, Any], config: JudgeConfig) -> bool | None:
    """基线侧逐题 pass：关键分类题优先用 rescore 覆盖（见模块 docstring）。"""
    override = config.baseline_rescore_passed
    if override and str(row.get("category")) in config.key_categories:
        value = override.get(str(row.get("id")))
        if isinstance(value, bool):
            return value
    return _row_passed(row)


def _pass_rate(
    rows: list[Mapping[str, Any]],
    passed_fn: Any,
) -> tuple[float | None, int]:
    """全部行上的 pass 率与行数（#275 L-07）。

    passed 非 True（含缺失/未判）一律不算 pass、仍进分母——与⑤的
    ``is not True`` 口径统一。旧口径只在已判行上算率，缺
    ``scores.passed`` 且无 unscored 标志的行会从分母静默消失、虚增
    ⑥。行列表为空才返回 ``(None, 0)`` 表示不可算。
    """
    if not rows:
        return None, 0
    passed = sum(1 for row in rows if passed_fn(row) is True)
    return passed / len(rows), len(rows)


def _overall(report: Mapping[str, Any] | None, name: str) -> float | None:
    if not isinstance(report, Mapping):
        return None
    summary = report.get("summary")
    if not isinstance(summary, Mapping):
        return None
    overall = summary.get("overall")
    if not isinstance(overall, Mapping):
        return None
    value = overall.get(name)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return float(value)


def _check_binding_hashes(
    candidate_report: Mapping[str, Any],
    binding: Mapping[str, Any] | None,
    source_report: Mapping[str, Any] | None,
    eval_report_path: Path | None,
) -> dict[str, Any]:
    name = "binding_hashes_consistent"
    if not isinstance(binding, Mapping):
        return _condition(name, FAILED, "eval_binding is missing")
    problems: list[str] = []
    unverifiable: list[str] = []

    if source_report is None:
        unverifiable.append(
            "source (H0b) report not supplied; candidate/base hashes "
            "cannot be recomputed"
        )
    else:
        raw_diff = source_report.get("candidate_diff")
        if isinstance(raw_diff, Mapping):
            if binding.get("candidate_sha256") != candidate_diff_sha256(raw_diff):
                problems.append("candidate_sha256 mismatch vs source candidate_diff")
        else:
            problems.append("source report has no candidate_diff mapping")
        raw_base = source_report.get("base_harness_hashes")
        if isinstance(raw_base, Mapping):
            if binding.get("base_sha256") != base_hashes_sha256(raw_base):
                problems.append("base_sha256 mismatch vs source base_harness_hashes")
        else:
            problems.append("source report has no base_harness_hashes mapping")

    stamped_eval = binding.get("eval_report_sha256")
    if eval_report_path is not None:
        if Path(eval_report_path).is_file():
            if stamped_eval != file_sha256(eval_report_path):
                problems.append("eval_report_sha256 mismatch vs eval report file")
        else:
            problems.append(f"eval report file not found: {eval_report_path}")
    elif binding.get("eval_report_hash_kind") == "file":
        # #274：盖章值是文件级哈希，但本轮未给落盘路径——文件字节无从
        # 重算，fail-closed 记 unverifiable（unknown），不拿 dict 规范化
        # 哈希冒充核对（两者不是同一哈希空间）。盖章时刻的管线内判定
        # 经临时文件路径走上面的文件分支，不受此限。
        unverifiable.append(
            "eval_report_sha256 is file-stamped (#274) but no "
            "eval_report_path was supplied; cannot recompute file bytes"
        )
    elif stamped_eval != canonical_mapping_sha256(candidate_report):
        unverifiable.append(
            "eval_report_sha256 not recomputed (file-stamped binding "
            "without eval_report_path)"
        )

    if problems:
        return _condition(name, FAILED, "; ".join(problems))
    if unverifiable:
        return _condition(name, UNKNOWN, "; ".join(unverifiable))
    return _condition(
        name, PASSED, "candidate/base/eval-report hashes all recompute equal"
    )


def _check_case_set_complete(
    candidate_report: Mapping[str, Any],
    binding: Mapping[str, Any] | None,
) -> dict[str, Any]:
    """②题集完整＋身份（#274）：题数对齐之外，再比对题集内容哈希。

    ``binding.case_coverage.cases_content_sha256``（盖章时从评测报告
    指纹抄入）须与候选报告 ``fingerprint.casesContentSha256`` 全等——
    同题数换一套题集评测在此现形。任一侧缺失（旧盖章/旧报告）记
    unknown：题数虽对得上，身份无从验证，fail-closed 不放行。
    """
    name = "case_set_complete"
    coverage = binding.get("case_coverage") if isinstance(binding, Mapping) else None
    if not isinstance(coverage, Mapping):
        return _condition(name, FAILED, "binding.case_coverage is missing")
    total = coverage.get("total")
    n_cases = len(_rows(candidate_report))
    if not isinstance(total, int) or isinstance(total, bool):
        return _condition(
            name, FAILED, f"case_coverage.total is not an int: {total!r}"
        )
    if total <= 0:
        return _condition(name, FAILED, f"case_coverage.total must be > 0, got {total}")
    if total != n_cases:
        return _condition(
            name,
            FAILED,
            f"case_coverage.total={total} != candidate report cases={n_cases}",
        )
    binding_sha = coverage.get("cases_content_sha256")
    fingerprint = candidate_report.get("fingerprint")
    report_sha = (
        fingerprint.get("casesContentSha256")
        if isinstance(fingerprint, Mapping)
        else None
    )
    if not (isinstance(binding_sha, str) and binding_sha) or not (
        isinstance(report_sha, str) and report_sha
    ):
        return _condition(
            name,
            UNKNOWN,
            f"coverage total matches {n_cases} candidate cases, but the "
            "case-set content hash is missing on the binding or the "
            "candidate report fingerprint (legacy stamp/report); case-set "
            "identity unverified",
        )
    if binding_sha != report_sha:
        return _condition(
            name,
            FAILED,
            "cases_content_sha256 mismatch: binding "
            f"{binding_sha[:12]}… != candidate report fingerprint "
            f"{report_sha[:12]}… (a different case set was evaluated)",
        )
    return _condition(
        name,
        PASSED,
        f"coverage total matches {n_cases} candidate cases and the "
        "case-set content hash matches the candidate report fingerprint",
    )


def _check_fingerprint(binding: Mapping[str, Any] | None) -> dict[str, Any]:
    name = "fingerprint_harness_content"
    fingerprint = (
        binding.get("config_fingerprint") if isinstance(binding, Mapping) else None
    )
    if not isinstance(fingerprint, Mapping):
        return _condition(name, FAILED, "binding.config_fingerprint is missing")
    digest = fingerprint.get("harnessContentSha256")
    if not isinstance(digest, str) or not digest.strip():
        return _condition(
            name, FAILED, "config_fingerprint.harnessContentSha256 missing or empty"
        )
    return _condition(name, PASSED, "fingerprint carries harness content hash")


def _check_no_unscored_or_blocked(
    candidate_report: Mapping[str, Any],
    binding: Mapping[str, Any] | None,
) -> dict[str, Any]:
    name = "no_unscored_or_blocked"
    rows = _rows(candidate_report)
    if not rows:
        return _condition(name, UNKNOWN, "candidate report has no case rows")
    unscored = [str(row.get("id")) for row in rows if row.get("unscored")]
    blocked = [str(row.get("id")) for row in rows if row.get("blocked")]
    problems: list[str] = []
    if unscored:
        problems.append(f"unscored cases: {unscored}")
    if blocked:
        problems.append(f"blocked cases: {blocked}")
    coverage = binding.get("case_coverage") if isinstance(binding, Mapping) else None
    if isinstance(coverage, Mapping):
        cov_unscored = coverage.get("unscored")
        cov_blocked = coverage.get("blocked")
        cov_unscored_set = (
            set(map(str, cov_unscored)) if isinstance(cov_unscored, list) else None
        )
        cov_blocked_set = (
            set(map(str, cov_blocked)) if isinstance(cov_blocked, list) else None
        )
        if cov_unscored_set is not None and cov_unscored_set != set(unscored):
            problems.append("binding case_coverage.unscored disagrees with report rows")
        if cov_blocked_set is not None and cov_blocked_set != set(blocked):
            problems.append("binding case_coverage.blocked disagrees with report rows")
    if problems:
        return _condition(name, FAILED, "; ".join(problems))
    return _condition(name, PASSED, "no unscored or blocked cases")


def _check_key_cases(
    candidate_report: Mapping[str, Any],
    baseline_report: Mapping[str, Any] | None,
    config: JudgeConfig,
) -> dict[str, Any]:
    name = "key_cases_no_regression"
    if baseline_report is None:
        return _condition(name, UNKNOWN, "baseline report unavailable")
    baseline_rows = _rows(baseline_report)
    key_rows = [
        row
        for row in baseline_rows
        if str(row.get("category")) in config.key_categories
    ]
    if not key_rows:
        return _condition(
            name,
            UNKNOWN,
            f"baseline has no key-category cases {list(config.key_categories)}",
        )
    candidate_by_id = {
        str(row.get("id")): row for row in _rows(candidate_report)
    }
    regressions: list[str] = []
    compared = 0
    overrides = 0
    for row in key_rows:
        case_id = str(row.get("id"))
        base_passed = _baseline_passed(row, config)
        if (
            config.baseline_rescore_passed
            and case_id in config.baseline_rescore_passed
            and isinstance(config.baseline_rescore_passed.get(case_id), bool)
        ):
            overrides += 1
        if base_passed is not True:
            continue
        compared += 1
        candidate_row = candidate_by_id.get(case_id)
        if candidate_row is None:
            regressions.append(f"{case_id} (missing in candidate)")
        elif _row_passed(candidate_row) is not True:
            regressions.append(case_id)
    detail = (
        f"key cases={len(key_rows)} compared={compared} "
        f"rescore_overrides={overrides}"
    )
    if regressions:
        return _condition(
            name, FAILED, f"{detail}; pass→fail or missing: {regressions}"
        )
    if compared == 0:
        # 基线关键行无一 pass（#275 L-08）：没有可比对象时「无退化」
        # 是真空结论，记 unknown 不放行（现行归档基线 5/5 不触发）。
        return _condition(
            name,
            UNKNOWN,
            f"{detail}; no baseline key case passed, so there is "
            "nothing to compare against (vacuous pass refused)",
        )
    return _condition(name, PASSED, detail)


def _check_improvement(
    candidate_report: Mapping[str, Any],
    baseline_report: Mapping[str, Any] | None,
    config: JudgeConfig,
) -> dict[str, Any]:
    name = "verifiable_improvement"
    if baseline_report is None:
        return _condition(name, UNKNOWN, "baseline report unavailable")
    candidate_rate, candidate_rows = _pass_rate(
        _rows(candidate_report), _row_passed
    )
    baseline_rate, baseline_rows = _pass_rate(
        _rows(baseline_report), lambda row: _baseline_passed(row, config)
    )
    if candidate_rate is None or baseline_rate is None:
        return _condition(
            name,
            UNKNOWN,
            "pass rate not computable "
            f"(candidate rows={candidate_rows}, baseline rows={baseline_rows})",
        )
    improvement = candidate_rate - baseline_rate
    parts = [
        f"pass rate {baseline_rate:.4f} → {candidate_rate:.4f} "
        f"(improvement {improvement:+.4f})"
    ]
    problems: list[str] = []
    if improvement <= 0:
        problems.append("primary metric (pass rate) did not improve")
    for metric in IMPROVEMENT_METRICS:
        candidate_value = _overall(candidate_report, metric)
        baseline_value = _overall(baseline_report, metric)
        if candidate_value is None or baseline_value is None:
            # 聚合子项 fail-closed（#275 M-09）：任一侧缺失/非数值不再
            # 静默 skipped 豁免——候选只要让某指标字段缺失或写成字符串
            # 就能免除该指标的退化检查，是「以数据缺失换豁免」。记
            # FAILED 而非 unknown：两份报告都在手、只是该指标形状
            # 不对，属可判定的不合格（⑤⑦对整份基线/遥测缺席才记
            # unknown，口径由此分开）。
            missing_side = (
                "both sides"
                if candidate_value is None and baseline_value is None
                else "candidate side"
                if candidate_value is None
                else "baseline side"
            )
            problems.append(
                f"{metric}: not verifiable (missing or non-numeric on "
                f"{missing_side}); aggregate tolerance check cannot be "
                "waived by absent data"
            )
            continue
        delta = candidate_value - baseline_value
        parts.append(f"{metric} delta {delta:+.4f}")
        if delta < -config.metric_tolerance:
            problems.append(
                f"{metric} degraded {delta:+.4f} beyond tolerance "
                f"{config.metric_tolerance}"
            )
    parts.append("refusal_correct excluded from tolerance check (cue-set change)")
    if problems:
        return _condition(name, FAILED, "; ".join([*problems, *parts]))
    return _condition(name, PASSED, "; ".join(parts))


def _usage_total_tokens(usage: Mapping[str, Any]) -> int | None:
    for key in ("totalTokens", "total_tokens", "tokens"):
        value = usage.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            return int(value)
    parts = [
        usage.get(key)
        for key in ("inputTokens", "outputTokens", "input_tokens", "output_tokens")
    ]
    numbers = [
        int(value)
        for value in parts
        if isinstance(value, (int, float)) and not isinstance(value, bool)
    ]
    if numbers and len(numbers) == len([p for p in parts if p is not None]):
        return sum(numbers)
    return None


def _extract_usage_and_latency(
    report: Mapping[str, Any],
) -> tuple[int | None, float | None]:
    """从评测报告探取总 token 与平均延迟 ms（现行报告两者皆无 → (None, None)）。

    探取顺序：顶层 ``usage`` / 逐题 ``usage`` 求和；顶层
    ``meanLatencyMs`` / ``latencyMs``，或顶层总时长 / 题数，或逐题
    ``durationMs`` / ``latencyMs`` / ``elapsedMs`` 均值。
    """
    total_tokens: int | None = None
    usage = report.get("usage")
    if isinstance(usage, Mapping):
        total_tokens = _usage_total_tokens(usage)
    rows = _rows(report)
    if total_tokens is None:
        per_case: list[int] = []
        for row in rows:
            row_usage = row.get("usage")
            if isinstance(row_usage, Mapping):
                value = _usage_total_tokens(row_usage)
                if value is not None:
                    per_case.append(value)
        if per_case:
            total_tokens = sum(per_case)

    mean_latency: float | None = None
    for key in ("meanLatencyMs", "latencyMs"):
        value = report.get(key)
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            mean_latency = float(value)
            break
    if mean_latency is None and rows:
        for key in ("durationMs", "elapsedMs", "totalDurationMs"):
            value = report.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                mean_latency = float(value) / len(rows)
                break
    if mean_latency is None:
        samples: list[float] = []
        for row in rows:
            for key in ("durationMs", "latencyMs", "elapsedMs"):
                value = row.get(key)
                if isinstance(value, (int, float)) and not isinstance(value, bool):
                    samples.append(float(value))
                    break
        if samples:
            mean_latency = sum(samples) / len(samples)
    return total_tokens, mean_latency


def _check_latency_cost(
    candidate_report: Mapping[str, Any],
    config: JudgeConfig,
) -> dict[str, Any]:
    name = "latency_cost_within_limits"
    total_tokens, mean_latency = _extract_usage_and_latency(candidate_report)
    missing: list[str] = []
    if total_tokens is None:
        missing.append("usage/token totals")
    if mean_latency is None:
        missing.append("latency")
    if missing:
        return _condition(
            name,
            UNKNOWN,
            f"candidate report carries no {' or '.join(missing)} data "
            "(fail-closed: cannot verify latency/cost)",
        )
    parts = [
        f"total_tokens={total_tokens} (limit {config.max_total_tokens})",
        f"mean_latency_ms={mean_latency:.1f} (limit {config.max_mean_latency_ms})",
    ]
    problems: list[str] = []
    if config.max_total_tokens is not None and total_tokens > config.max_total_tokens:
        problems.append(
            f"total tokens {total_tokens} exceeds limit {config.max_total_tokens}"
        )
    if (
        config.max_mean_latency_ms is not None
        and mean_latency > config.max_mean_latency_ms
    ):
        problems.append(
            f"mean latency {mean_latency:.1f}ms exceeds limit "
            f"{config.max_mean_latency_ms}ms"
        )
    if problems:
        return _condition(name, FAILED, "; ".join([*problems, *parts]))
    return _condition(name, PASSED, "; ".join(parts))


def judge_release(
    candidate_report: Mapping[str, Any],
    baseline_report: Mapping[str, Any] | None,
    binding: Mapping[str, Any] | None,
    *,
    source_report: Mapping[str, Any] | None = None,
    eval_report_path: Path | None = None,
    config: JudgeConfig | Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """七条件发布判定。``passed`` 为真 ⟺ 七条全部 ``passed``。

    - ``candidate_report``：候选的 answer-eval 报告（cases/summary）。
    - ``baseline_report``：基线 answer-eval 报告；None 时⑤⑥为 unknown。
    - ``binding``：待盖章的 ``eval_binding``（#267 字段，不含 judge）。
    - ``source_report``：H0b 报告本体，供①重算 candidate/base 哈希。
    - ``eval_report_path``：候选评测报告落盘路径，供①重算文件哈希。
    """
    cfg = _normalize_config(config)
    conditions = [
        _check_binding_hashes(
            candidate_report, binding, source_report, eval_report_path
        ),
        _check_case_set_complete(candidate_report, binding),
        _check_fingerprint(binding),
        _check_no_unscored_or_blocked(candidate_report, binding),
        _check_key_cases(candidate_report, baseline_report, cfg),
        _check_improvement(candidate_report, baseline_report, cfg),
        _check_latency_cost(candidate_report, cfg),
    ]
    return {
        "passed": all(item["status"] == PASSED for item in conditions),
        "conditions": conditions,
    }
