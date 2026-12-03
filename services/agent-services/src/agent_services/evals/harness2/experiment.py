"""Harness² 三臂对照实验（Issue #271 / U07）：递归 × 经验的消融对照。

三臂定义（同一优化题集、同一验证集、同一模型、每臂独立且上限相同的
``OptimizationBudget``）：

- **A 基线**：递归关 / 经验关——生产基线 harness 直接评测验证集，
  不跑任何优化、不构造 proposer。
- **B 任务级**：递归开 / 经验关——逐题独立跑 ``run_sequential``
  （``library=None``、不 retain），每题 candidate_diff 按题序累计进
  scratch harness，全部题跑完后以最终 scratch 评测验证集。
- **C 双层**：递归开 / 经验开——串流＋retain 上游 Library（跨题经验
  回注），末题后以最终 scratch 评测验证集。

隔离硬约束：验证集与优化题集 **id 重叠直接拒绝启动**
（``ExperimentError``）；验证集只被评测消费，代码层面没有任何路径把
验证集 task 喂进优化流——B/C 只消费 ``optimization_catalog``。验证
结果只用于对照判读，绝不回流。

候选累计口径：candidate_diff 的值是相对基线树的**整文件正文**
（runner 以 chosen tree 与 base tree 对比生成），逐题 apply 到同一
scratch 时后题覆盖先题的同名文件（last-writer-wins），与串流里每题
都从基线树出发的事实一致。apply 走 H1 的 ``build_plan`` /
``apply_plan`` 白名单校验（skip_adoption_gates：实验内累计不是生产
采纳，不要求 eval_binding）。
"""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pydantic_ai.models import Model

from agent_services.evals.harness2 import run_offline as run_offline_mod
from agent_services.evals.harness2.adapter import seed_base_harness
from agent_services.evals.harness2.apply_candidate import apply_plan, build_plan
from agent_services.evals.harness2.budget import (
    DEFAULT_DEADLINE_SECONDS,
    DEFAULT_MAX_PROPOSER_CALLS,
    DEFAULT_MAX_ROLLOUTS,
    OptimizationBudget,
)
from agent_services.evals.harness2.release_judge import DEFAULT_KEY_CATEGORIES
from agent_services.evals.harness2.runner import OfflineSequentialReport
from agent_services.evals.run_answer_eval import (
    CorpusDoc,
    GoldenCase,
    load_corpus,
    run_answer_eval,
)

ARM_A = "A"
ARM_B = "B"
ARM_C = "C"
ALL_ARMS: tuple[str, ...] = (ARM_A, ARM_B, ARM_C)

_ARM_DESCRIPTIONS = {
    ARM_A: "baseline: no recursion, no library; production harness evaluated as-is",
    ARM_B: "task-level recursion only: per-task optimization, library disabled",
    ARM_C: "two-level: recursion + retained Library experience across tasks",
}

# 对照主指标：总 pass 率（逐题 scores.passed 口径，同 release_judge）
# ＋ summary.overall 的三项均值（评测报告实际字段）。
_METRIC_NAMES: tuple[str, ...] = (
    "retrieval_hit",
    "citation_precision",
    "keyword_coverage",
)

_USAGE_KEYS: tuple[str, ...] = ("requests", "toolCalls", "inputTokens", "outputTokens")


class ExperimentError(ValueError):
    """实验输入非法（题集重叠等）：拒绝启动，不产出任何臂结果。"""


def assert_disjoint_task_sets(
    optimization_ids: Sequence[str],
    validation_ids: Sequence[str],
) -> None:
    """验证集 ∩ 优化集非空 → 抛错。防回流的第一道闸，先于任何臂开跑。"""
    overlap = sorted(set(optimization_ids) & set(validation_ids))
    if overlap:
        raise ExperimentError(
            "validation cases overlap optimization tasks; refusing to start "
            "(validation results must never flow into optimization): "
            f"{overlap}"
        )


def _case_pass_map(report: Mapping[str, Any]) -> dict[str, bool | None]:
    """逐题 pass：行 ``scores.passed``（与 release_judge._row_passed 同口径）。"""
    out: dict[str, bool | None] = {}
    cases = report.get("cases")
    if not isinstance(cases, list):
        return out
    for row in cases:
        if not isinstance(row, Mapping):
            continue
        scores = row.get("scores")
        passed = scores.get("passed") if isinstance(scores, Mapping) else None
        out[str(row.get("id"))] = passed if isinstance(passed, bool) else None
    return out


def _pass_rate(report: Mapping[str, Any]) -> float | None:
    """pass 率：与 release_judge._pass_rate 同口径（#275 L-07）——分母为
    全部行、未判行（passed 为 None）计入分母且不算 pass；空 map 返回 None。"""
    pass_map = _case_pass_map(report)
    if not pass_map:
        return None
    return sum(1 for value in pass_map.values() if value is True) / len(pass_map)


def _overall_metric(report: Mapping[str, Any], name: str) -> float | None:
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


def extract_metrics(report: Mapping[str, Any]) -> dict[str, float | None]:
    """臂主指标：pass_rate（逐题重算）＋三项 overall 均值（报告原值）。"""
    metrics: dict[str, float | None] = {"pass_rate": _pass_rate(report)}
    for name in _METRIC_NAMES:
        metrics[name] = _overall_metric(report, name)
    return metrics


def case_flips(
    baseline_report: Mapping[str, Any],
    arm_report: Mapping[str, Any],
) -> dict[str, list[str]]:
    """相对基线报告的逐题 pass 翻转（与 release_judge ⑤的缺失口径一致：
    基线 pass 而候选缺题记 passToFail）。"""
    base = _case_pass_map(baseline_report)
    arm = _case_pass_map(arm_report)
    pass_to_fail = sorted(
        case_id
        for case_id, passed in base.items()
        if passed is True and arm.get(case_id) is not True
    )
    fail_to_pass = sorted(
        case_id
        for case_id, passed in base.items()
        if passed is False and arm.get(case_id) is True
    )
    return {"passToFail": pass_to_fail, "failToPass": fail_to_pass}


@dataclass
class ArmResult:
    """单臂产物：验证集评测报告＋臂摘要要素。"""

    arm: str
    harness_dir: Path
    eval_report: dict[str, Any]
    eval_report_path: Path | None
    metrics: dict[str, float | None]
    optimized_task_ids: list[str] = field(default_factory=list)
    skipped_task_ids: list[str] = field(default_factory=list)
    task_report_paths: list[str] = field(default_factory=list)
    library_entries: int = 0
    optimization_usage: dict[str, int] = field(
        default_factory=lambda: {key: 0 for key in _USAGE_KEYS}
    )
    proposer_calls: int = 0
    budget_snapshot: dict[str, Any] = field(default_factory=dict)
    budget_exhausted_reason: str | None = None

    def summary(self) -> dict[str, Any]:
        return {
            "arm": self.arm,
            "description": _ARM_DESCRIPTIONS.get(self.arm, ""),
            "harness_dir": str(self.harness_dir),
            "eval_report": (
                str(self.eval_report_path) if self.eval_report_path else None
            ),
            "metrics": dict(self.metrics),
            "optimized_task_ids": list(self.optimized_task_ids),
            "skipped_task_ids": list(self.skipped_task_ids),
            "task_reports": list(self.task_report_paths),
            "library_entries": self.library_entries,
            "optimization_usage": dict(self.optimization_usage),
            "proposer_calls": self.proposer_calls,
            "budget": dict(self.budget_snapshot),
            "budget_exhausted_reason": self.budget_exhausted_reason,
        }


@dataclass
class ExperimentResult:
    arms: dict[str, ArmResult]
    summary: dict[str, Any]
    summary_json_path: Path
    summary_markdown_path: Path


def _apply_reports_to_scratch(
    scratch: Path,
    reports: Sequence[OfflineSequentialReport],
    *,
    production_harness: Path,
) -> None:
    """种子基线三文件到 scratch，再逐题 apply candidate_diff（题序累计）。

    空 diff（KEEP_BASE / selection_failed）跳过：``load_candidate_diff``
    对空 diff 抛错，且无可应用内容。生产目录只作安全对照，永不写。
    """
    seed_base_harness(scratch, source=production_harness)
    for report in reports:
        if not report.candidate_diff:
            continue
        payload: dict[str, Any] = {
            "task_id": report.task_id,
            "smoke": False,
            "candidate_diff": dict(report.candidate_diff),
            "base_harness_hashes": dict(report.base_harness_hashes),
        }
        plan = build_plan(
            payload,
            harness_dir=scratch,
            skip_adoption_gates=True,
        )
        apply_plan(plan, dry_run=False)


def _count_library_entries(library_base: Path | None) -> int:
    """上游 Library 条目数：库根下 EXPERIENCE.md 的个数（每条目一份）。

    条目布局是 ``<root>/<domain>/harnesses/<task_id>/`` ＋条目根的
    EXPERIENCE.md（见 harness2.core.library）；按文件计数与布局细节
    解耦，root_for 多出的层级不影响。
    """
    if library_base is None or not Path(library_base).is_dir():
        return 0
    return len(list(Path(library_base).rglob("EXPERIENCE.md")))


async def _evaluate_harness(
    model: Model,
    *,
    model_name: str,
    harness_dir: Path,
    validation_cases: Sequence[GoldenCase],
    validation_cases_file: str | None,
    eval_corpus: Sequence[CorpusDoc] | None,
    out_path: Path,
) -> tuple[dict[str, Any], Path | None]:
    eval_run = await run_answer_eval(
        model,
        model_name=model_name,
        corpus=eval_corpus,
        cases=list(validation_cases),
        out=out_path,
        harness_dir=str(harness_dir),
        cases_file=validation_cases_file,
    )
    report = eval_run.report if isinstance(eval_run.report, dict) else {}
    return report, eval_run.json_path


async def run_three_arm_experiment(
    *,
    model: Model,
    model_name: str,
    optimization_catalog: Sequence[Mapping[str, Any]],
    validation_cases: Sequence[GoldenCase],
    work_dir: Path,
    out_dir: Path,
    production_harness: Path,
    k: int = 1,
    corpus_path: Path | None = None,
    eval_corpus: Sequence[CorpusDoc] | None = None,
    validation_cases_file: str | None = None,
    max_rollouts: int | None = DEFAULT_MAX_ROLLOUTS,
    max_proposer_calls: int | None = DEFAULT_MAX_PROPOSER_CALLS,
    deadline_seconds: float | None = DEFAULT_DEADLINE_SECONDS,
    arms: Sequence[str] = ALL_ARMS,
    proposer_factory: Callable[..., Any] | None = None,
) -> ExperimentResult:
    """跑三臂对照并落盘汇总（JSON＋Markdown）。真跑须真模型，见 CLI。

    ``proposer_factory`` 透传给 ``run_offline._run``（测试注入确定性
    proposer）；A 臂不跑优化流，工厂在 A 臂不会被调用。
    """
    optimization_ids = [str(entry["id"]) for entry in optimization_catalog]
    validation_ids = [case.id for case in validation_cases]
    # 隔离硬约束先于任何臂开跑执行。
    assert_disjoint_task_sets(optimization_ids, validation_ids)

    selected = [str(arm).upper() for arm in arms]
    unknown = [arm for arm in selected if arm not in ALL_ARMS]
    if unknown:
        raise ExperimentError(f"unknown arm(s): {unknown}; expected subset of {ALL_ARMS}")
    if not selected:
        raise ExperimentError("no arms selected")

    work = Path(work_dir)
    out = Path(out_dir)
    work.mkdir(parents=True, exist_ok=True)
    out.mkdir(parents=True, exist_ok=True)
    production = Path(production_harness)

    if eval_corpus is None and corpus_path is not None:
        eval_corpus = load_corpus(Path(corpus_path))

    results: dict[str, ArmResult] = {}
    for arm in selected:
        arm_work = work / f"arm-{arm.lower()}"
        arm_out = out / f"arm-{arm.lower()}"
        arm_work.mkdir(parents=True, exist_ok=True)
        arm_out.mkdir(parents=True, exist_ok=True)
        # 每臂独立预算实例、上限相同；构造即 deadline 起算，故在臂开始处建。
        budget = OptimizationBudget(
            max_rollouts=max_rollouts,
            max_proposer_calls=max_proposer_calls,
            deadline_seconds=deadline_seconds,
        )

        if arm == ARM_A:
            eval_report, json_path = await _evaluate_harness(
                model,
                model_name=model_name,
                harness_dir=production,
                validation_cases=validation_cases,
                validation_cases_file=validation_cases_file,
                eval_corpus=eval_corpus,
                out_path=arm_out / "validation-eval.json",
            )
            results[arm] = ArmResult(
                arm=arm,
                harness_dir=production,
                eval_report=eval_report,
                eval_report_path=json_path,
                metrics=extract_metrics(eval_report),
                budget_snapshot=budget.snapshot(),
                budget_exhausted_reason=None,
            )
            continue

        retain = arm == ARM_C
        library_base = arm_work / "library" if retain else None
        skipped: list[str] = []

        def _write_task_report(
            report: OfflineSequentialReport, _arm_out: Path = arm_out
        ) -> None:
            # 逐题落盘（#277 M3）：与下方整批写出同路径同名，串流中途
            # 异常时本臂已完成题的 h0b 报告不丢；_arm_out 以默认参数
            # 绑定当前臂目录，避免闭包捕获循环变量的迟绑定。
            report.write_json(_arm_out / f"h0b-{report.task_id}.json")

        reports = await run_offline_mod._run(
            model=model,
            work_dir=arm_work / "run",
            task_ids=optimization_ids,
            task_catalog=[dict(entry) for entry in optimization_catalog],
            k=k,
            production_harness=production,
            corpus_path=corpus_path,
            library_base=library_base,
            retain_library=retain,
            smoke=False,
            budget=budget,
            skipped_out=skipped,
            proposer_factory=proposer_factory,
            on_task_complete=_write_task_report,
        )
        task_report_paths: list[str] = []
        for report in reports:
            path = arm_out / f"h0b-{report.task_id}.json"
            report.write_json(path)
            task_report_paths.append(str(path))

        scratch = arm_work / "scratch-harness"
        _apply_reports_to_scratch(
            scratch, reports, production_harness=production
        )
        eval_report, json_path = await _evaluate_harness(
            model,
            model_name=model_name,
            harness_dir=scratch,
            validation_cases=validation_cases,
            validation_cases_file=validation_cases_file,
            eval_corpus=eval_corpus,
            out_path=arm_out / "validation-eval.json",
        )
        usage_totals = {key: 0 for key in _USAGE_KEYS}
        for report in reports:
            for key in _USAGE_KEYS:
                usage_totals[key] += int(report.usage_summary.get(key, 0) or 0)
        results[arm] = ArmResult(
            arm=arm,
            harness_dir=scratch,
            eval_report=eval_report,
            eval_report_path=json_path,
            metrics=extract_metrics(eval_report),
            optimized_task_ids=[report.task_id for report in reports],
            skipped_task_ids=list(skipped),
            task_report_paths=task_report_paths,
            library_entries=_count_library_entries(library_base),
            optimization_usage=usage_totals,
            proposer_calls=sum(report.proposer_calls for report in reports),
            budget_snapshot=budget.snapshot(),
            budget_exhausted_reason=budget.exhausted_reason(),
        )

    summary = build_experiment_summary(
        results,
        optimization_ids=optimization_ids,
        validation_cases=validation_cases,
        k=k,
    )
    summary_json_path = out / "experiment-summary.json"
    summary_json_path.write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    summary_markdown_path = out / "experiment-summary.md"
    summary_markdown_path.write_text(
        render_summary_markdown(summary), encoding="utf-8"
    )
    return ExperimentResult(
        arms=results,
        summary=summary,
        summary_json_path=summary_json_path,
        summary_markdown_path=summary_markdown_path,
    )


def build_experiment_summary(
    results: Mapping[str, ArmResult],
    *,
    optimization_ids: Sequence[str],
    validation_cases: Sequence[GoldenCase],
    k: int,
) -> dict[str, Any]:
    """三臂汇总：臂摘要＋相对 A 的翻转/增量（A 缺席时对照段为空）。"""
    validation_ids = [case.id for case in validation_cases]
    category_by_id = {case.id: case.category for case in validation_cases}
    key_ids = {
        case_id
        for case_id, category in category_by_id.items()
        if category in DEFAULT_KEY_CATEGORIES
    }
    summary: dict[str, Any] = {
        "experiment": "harness2-three-arm",
        "issue": 271,
        "k": k,
        "task_sets": {
            "optimization": list(optimization_ids),
            "validation": validation_ids,
        },
        "arms": {arm: results[arm].summary() for arm in results},
        "comparison": {
            "baseline_arm": None,
            "flips_vs_baseline": {},
            "key_case_pass_to_fail_vs_baseline": {},
            "pass_rate_delta_vs_baseline": {},
        },
    }
    baseline = results.get(ARM_A)
    if baseline is None:
        return summary
    comparison = summary["comparison"]
    comparison["baseline_arm"] = ARM_A
    base_rate = baseline.metrics.get("pass_rate")
    for arm, result in results.items():
        if arm == ARM_A:
            continue
        flips = case_flips(baseline.eval_report, result.eval_report)
        comparison["flips_vs_baseline"][arm] = flips
        comparison["key_case_pass_to_fail_vs_baseline"][arm] = [
            case_id for case_id in flips["passToFail"] if case_id in key_ids
        ]
        rate = result.metrics.get("pass_rate")
        comparison["pass_rate_delta_vs_baseline"][arm] = (
            rate - base_rate if rate is not None and base_rate is not None else None
        )
    return summary


def _fmt(value: float | None) -> str:
    return "n/a" if value is None else f"{value:.4f}"


def render_summary_markdown(summary: Mapping[str, Any]) -> str:
    """人读对照摘要：指标表＋翻转清单＋成本＋判读口径（口径是模板正文，
    结论行由汇总数据机械生成，不代替人工判读）。"""
    arms = summary.get("arms") if isinstance(summary.get("arms"), Mapping) else {}
    comparison = (
        summary.get("comparison")
        if isinstance(summary.get("comparison"), Mapping)
        else {}
    )
    task_sets = (
        summary.get("task_sets")
        if isinstance(summary.get("task_sets"), Mapping)
        else {}
    )
    lines: list[str] = [
        "# Harness² 三臂对照实验摘要（#271）",
        "",
        f"- 优化题集（{len(task_sets.get('optimization', []))} 题）："
        f"{task_sets.get('optimization', [])}",
        f"- 验证集（{len(task_sets.get('validation', []))} 题）："
        f"{task_sets.get('validation', [])}",
        "- 验证集只用于评测对照，未进入任何优化流（id 重叠在启动时被拒绝）。",
        "",
        "## 主指标（验证集）",
        "",
        "| 臂 | pass_rate | retrieval_hit | citation_precision | keyword_coverage |",
        "|---|---|---|---|---|",
    ]
    for arm in ALL_ARMS:
        entry = arms.get(arm) if isinstance(arms, Mapping) else None
        if not isinstance(entry, Mapping):
            continue
        metrics = entry.get("metrics") if isinstance(entry.get("metrics"), Mapping) else {}
        lines.append(
            f"| {arm} | {_fmt(metrics.get('pass_rate'))} | "
            f"{_fmt(metrics.get('retrieval_hit'))} | "
            f"{_fmt(metrics.get('citation_precision'))} | "
            f"{_fmt(metrics.get('keyword_coverage'))} |"
        )
    lines += [
        "",
        "## 逐题翻转（相对 A 臂）",
        "",
    ]
    flips_map = comparison.get("flips_vs_baseline")
    if isinstance(flips_map, Mapping) and flips_map:
        for arm, flips in flips_map.items():
            if not isinstance(flips, Mapping):
                continue
            lines.append(
                f"- {arm}：pass→fail {flips.get('passToFail', [])}；"
                f"fail→pass {flips.get('failToPass', [])}"
            )
    else:
        lines.append("- （无 A 臂基线，未做翻转对照）")
    key_map = comparison.get("key_case_pass_to_fail_vs_baseline")
    lines += ["", "## 关键题退化（category ∈ " + ", ".join(DEFAULT_KEY_CATEGORIES) + "）", ""]
    if isinstance(key_map, Mapping) and key_map:
        for arm, ids in key_map.items():
            lines.append(f"- {arm}：{ids if ids else '无'}")
    else:
        lines.append("- （无 A 臂基线，未做关键题对照）")
    lines += [
        "",
        "## 每臂成本（优化侧）",
        "",
        "| 臂 | proposer_calls | rollouts(requests) | inputTokens | outputTokens | library 条目 | 预算耗尽 |",
        "|---|---|---|---|---|---|---|",
    ]
    for arm in ALL_ARMS:
        entry = arms.get(arm) if isinstance(arms, Mapping) else None
        if not isinstance(entry, Mapping):
            continue
        usage = (
            entry.get("optimization_usage")
            if isinstance(entry.get("optimization_usage"), Mapping)
            else {}
        )
        lines.append(
            f"| {arm} | {entry.get('proposer_calls', 0)} | "
            f"{usage.get('requests', 0)} | {usage.get('inputTokens', 0)} | "
            f"{usage.get('outputTokens', 0)} | {entry.get('library_entries', 0)} | "
            f"{entry.get('budget_exhausted_reason') or '—'} |"
        )
    lines += [
        "",
        "## 判读口径",
        "",
        "- 任务级增益成立：B 的 pass_rate 高于 A，且 B 关键题无 pass→fail 退化。",
        "- 双层增益成立：C 的 pass_rate 高于 B，且 C 关键题无 pass→fail 退化；"
        "仅 C 高于 A 不足以证明经验层的增益（须胜过 B）。",
        "- 任一臂出现关键题 pass→fail，该臂一律记「有退化」，总分增益不抵退化。",
        "- pass_rate 持平或下降时不得宣称增益；成本（proposer_calls / token）"
        "须与增益一并判读，成本上升而指标持平记为负收益。",
        "- 本摘要的指标与翻转由评测报告机械汇总；最终判读以人工复核为准。",
        "",
    ]
    return "\n".join(lines)
