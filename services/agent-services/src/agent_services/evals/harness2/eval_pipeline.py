"""Harness²→eval 沙箱联跑（Issue #260）。

把 H0b ``candidate_diff`` materialize 到**临时** harness（复用 H1
``apply_candidate`` 的校验/白名单），再同进程调用 ``run_answer_eval``。

沙箱对照 ≠ H1 ``apply_candidate --apply --yes`` 生产采纳。默认**不**写
生产 ``harness/``；跑后核对生产平台文件哈希不变。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

from pydantic_ai.models import Model

from agent_services.agent.harness import default_harness_directory
from agent_services.agent.skills import default_skills_directory
from agent_services.config import Settings
from agent_services.evals.harness2.adapter import seed_base_harness
from agent_services.evals.harness2.apply_candidate import (
    ApplyCandidateError,
    ApplyResult,
    apply_plan,
    base_hashes_sha256,
    build_plan,
    candidate_diff_sha256,
    canonical_mapping_sha256,
    load_report,
)
from agent_services.evals.harness2.hashing import file_sha256, platform_file_hashes
from agent_services.evals.harness2.release_judge import JudgeConfig, judge_release
from agent_services.evals.run_answer_eval import (
    BLOCKED_EXIT,
    REGRESSION_EXIT,
    AnswerEvalRun,
    GoldenCase,
    _run_exit_code,
    configured_model_block,
    evals_root,
    load_any_cases,
    load_baseline_report,
    load_corpus,
    load_distractors,
    load_lessons_file,
    run_answer_eval,
)
from agent_services.schemas.chat import ExperienceLessonItem

FAIL_EXIT = 1
OK_EXIT = 0


class EvalPipelineError(ValueError):
    """沙箱路径 / 安全闸非法时的可打印错误。"""


@dataclass(frozen=True)
class EvalPipelineResult:
    scratch_harness: Path
    apply_result: ApplyResult
    eval_run: AnswerEvalRun
    production_hashes_before: dict[str, str]
    production_hashes_after: dict[str, str]
    production_unchanged: bool
    exit_code: int
    scratch_kept: bool


def _production_root(production_harness: Path | str | None = None) -> Path:
    return (
        Path(production_harness)
        if production_harness is not None
        else Path(default_harness_directory())
    )


def assert_scratch_is_not_production(
    scratch_dir: Path | str,
    *,
    production_harness: Path | str | None = None,
) -> None:
    """拒绝把生产 ``harness/`` 当作 scratch 目标。"""
    scratch = Path(scratch_dir).resolve()
    production = _production_root(production_harness).resolve()
    if scratch == production:
        raise EvalPipelineError(
            f"scratch harness must not be the production harness directory: {production}"
        )


def assert_report_not_smoke(report: Mapping[str, Any] | Path | str) -> None:
    """沙箱 / 采纳均拒绝 ``smoke: true`` 报告。"""
    payload = load_report(report)
    if payload.get("smoke") is True:
        raise ApplyCandidateError(
            "refusing smoke report in eval_pipeline (re-run H0b without --smoke)"
        )


def _case_coverage(eval_report: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """从评测报告 ``cases`` 行统计覆盖（#267）：scored/total＋unscored/blocked 题 id。

    口径与 run_answer_eval 一致：行带 ``unscored`` 真值记 unscored、带
    ``blocked`` 真值记 blocked，其余为 scored。
    """
    if eval_report is None:
        return None
    cases = eval_report.get("cases")
    rows = (
        [row for row in cases if isinstance(row, Mapping)]
        if isinstance(cases, list)
        else []
    )
    unscored = [str(row.get("id")) for row in rows if row.get("unscored")]
    blocked = [str(row.get("id")) for row in rows if row.get("blocked")]
    coverage: dict[str, Any] = {
        "total": len(rows),
        "scored": len(rows) - len(unscored) - len(blocked),
        "unscored": unscored,
        "blocked": blocked,
    }
    # 题集身份（#274）：把评测报告指纹里的题集内容哈希抄进 coverage，
    # 判定器②据此核对「被评测的就是这套题集」，不只核题数。旧报告
    # 指纹无此项时不写，判定器②记 unknown（fail-closed）。
    fingerprint = eval_report.get("fingerprint")
    if isinstance(fingerprint, Mapping):
        digest = fingerprint.get("casesContentSha256")
        if isinstance(digest, str) and digest:
            coverage["cases_content_sha256"] = digest
    return coverage


def _config_fingerprint(
    eval_report: Mapping[str, Any] | None,
    scratch_harness: Path,
) -> dict[str, Any] | None:
    """配置指纹（#267）：``build_fingerprint`` 结果＋scratch harness 内容哈希。

    评测报告的 ``fingerprint`` 只记 harnessDir 路径；这里补上三平台文件
    的规范化内容哈希，路径同名但内容被换也能被发现。
    """
    if eval_report is None:
        return None
    raw = eval_report.get("fingerprint")
    fingerprint: dict[str, Any] = dict(raw) if isinstance(raw, Mapping) else {}
    fingerprint["harnessContentSha256"] = canonical_mapping_sha256(
        platform_file_hashes(scratch_harness)
    )
    return fingerprint


# 发布判定器（#270）的默认对照物：现行基线报告与 #268 的 rescore 留痕。
# 显式 --baseline 优先；缺省读这两份归档，读不到则判定器⑤⑥为 unknown、
# acceptance=False（fail-closed），缺失原因记在 verdict detail 里。
_DEFAULT_BASELINE_NAME = "baseline.json"
_DEFAULT_RESCORE_NAME = "baseline-rescore-2026-12-02.json"


def _load_default_judge_baseline() -> dict[str, Any] | None:
    path = evals_root() / "reports" / _DEFAULT_BASELINE_NAME
    if not path.is_file():
        return None
    try:
        return dict(load_baseline_report(path))
    except ValueError:
        return None


def _load_baseline_rescore_passed() -> dict[str, bool] | None:
    """rescore 留痕 → {题 id: current_passed}，供判定器覆盖基线拒答口径。"""
    path = evals_root() / "reports" / _DEFAULT_RESCORE_NAME
    if not path.is_file():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    cases = payload.get("cases") if isinstance(payload, Mapping) else None
    if not isinstance(cases, list):
        return None
    overrides: dict[str, bool] = {}
    for row in cases:
        if isinstance(row, Mapping) and isinstance(row.get("current_passed"), bool):
            overrides[str(row.get("id"))] = bool(row["current_passed"])
    return overrides or None


def stamp_eval_binding(
    report: Mapping[str, Any] | Path | str,
    *,
    exit_code: int,
    scratch_harness: Path,
    eval_report: Mapping[str, Any] | None = None,
    eval_report_path: Path | None = None,
    baseline_report: Mapping[str, Any] | None = None,
    baseline_rescore_passed: Mapping[str, bool] | None = None,
) -> dict[str, Any]:
    """写入 / 返回强绑定 ``eval_binding``（#267），供 H1 默认门禁消费。

    旧字段 ``exit_code`` / ``scratch_harness`` 保留；新增内容绑定：
    ``candidate_sha256`` / ``base_sha256``（对报告现内容规范化哈希，盖章
    后篡改必被 H1 重算发现）、``eval_report_sha256``（评测报告文件字节
    哈希，恒为文件级，见下）、``config_fingerprint``、``case_coverage``
    （含题集内容哈希 ``cases_content_sha256``，#274），以及发布判定器
    （#270）的完整 ``judge`` verdict——``acceptance`` 即 ``judge.passed``
    （七条件全过；基线/延迟数据缺失等无法验证的情形一律不通过，
    fail-closed）。``baseline_report`` 缺省为 None 时判定器⑤⑥为
    unknown；管线入口会兜底加载归档基线（见 ``run_eval_pipeline``）。

    ``eval_report_sha256``（#274 收口）：有落盘文件时直接算其字节哈希；
    未落盘（编程调用 ``out=None``）时按 ``run_answer_eval`` 的写盘格式
    （``json.dumps(..., ensure_ascii=False, indent=2)``＋尾换行）把报告
    dict 序列化到临时文件再算文件哈希——与 dict 规范化哈希相比，文件
    哈希锚定的是报告的字节形态，事后持报告文件者可逐字重算核对。
    binding 以 ``eval_report_hash_kind: "file"`` 留痕。临时文件同时作
    本轮 ``judge_release`` 的 ``eval_report_path``，使判定器①在盖章
    时刻能真实重算；判定后即删——外部复核时无路径可达，①记 unknown。
    apply 侧不接收评测报告路径、无从重算该哈希（现行防线即盖章时刻
    的文件哈希＋判定器①，见 #274 报告）。
    """
    payload = load_report(report)
    raw_diff = payload.get("candidate_diff")
    raw_base = payload.get("base_harness_hashes")
    coverage = _case_coverage(eval_report)
    fingerprint = _config_fingerprint(eval_report, scratch_harness)
    eval_report_sha256: str | None = None
    judge_eval_path: Path | None = eval_report_path
    tmp_eval_path: Path | None = None
    if eval_report_path is not None and Path(eval_report_path).is_file():
        eval_report_sha256 = file_sha256(eval_report_path)
    elif eval_report is not None:
        serialized = json.dumps(eval_report, ensure_ascii=False, indent=2) + "\n"
        with tempfile.NamedTemporaryFile(
            "w", suffix=".json", delete=False, encoding="utf-8"
        ) as handle:
            handle.write(serialized)
            tmp_eval_path = Path(handle.name)
        eval_report_sha256 = file_sha256(tmp_eval_path)
        if judge_eval_path is None:
            judge_eval_path = tmp_eval_path
    binding = {
        "exit_code": int(exit_code),
        "scratch_harness": str(scratch_harness),
        "candidate_sha256": (
            candidate_diff_sha256(raw_diff) if isinstance(raw_diff, Mapping) else None
        ),
        "base_sha256": (
            base_hashes_sha256(raw_base) if isinstance(raw_base, Mapping) else None
        ),
        "eval_report_sha256": eval_report_sha256,
        "eval_report_hash_kind": (
            "file" if eval_report_sha256 is not None else None
        ),
        "config_fingerprint": fingerprint,
        "case_coverage": coverage,
    }
    try:
        if eval_report is None:
            verdict: dict[str, Any] = {
                "passed": False,
                "conditions": [],
                "error": "eval report unavailable; release judge not run",
            }
        else:
            verdict = judge_release(
                eval_report,
                baseline_report,
                binding,
                source_report=payload,
                eval_report_path=judge_eval_path,
                config=JudgeConfig(baseline_rescore_passed=baseline_rescore_passed),
            )
    finally:
        if tmp_eval_path is not None:
            tmp_eval_path.unlink(missing_ok=True)
    binding["judge"] = verdict
    binding["acceptance"] = bool(verdict["passed"])
    if isinstance(report, dict):
        report["eval_binding"] = binding
        return binding
    if isinstance(report, (str, Path)):
        path = Path(report)
        payload["eval_binding"] = binding
        path.write_text(
            json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
    return binding


def materialize_candidate_to_scratch(
    report: Mapping[str, Any] | Path | str,
    scratch_dir: Path | str,
    *,
    source_harness: Path | str | None = None,
    production_harness: Path | str | None = None,
    allowed_files: frozenset[str] | None = None,
) -> ApplyResult:
    """种子平台三文件到 scratch，再按 H1 白名单写入 ``candidate_diff``。

    只写 ``scratch_dir``；生产目录仅作安全对照，永不作为 apply 目标。
    拒绝 smoke；沙箱本身不要求 eval_binding（本管线产出绑定）。
    """
    assert_report_not_smoke(report)
    scratch = Path(scratch_dir)
    assert_scratch_is_not_production(scratch, production_harness=production_harness)
    source = Path(source_harness) if source_harness is not None else _production_root(
        production_harness
    )
    seed_base_harness(scratch, source=source)
    plan = build_plan(
        report,
        harness_dir=scratch,
        allowed_files=allowed_files,
        skip_adoption_gates=True,
    )
    return apply_plan(plan, dry_run=False)


async def run_eval_pipeline(
    report: Mapping[str, Any] | Path | str,
    model: Model,
    *,
    model_name: str,
    cases: Sequence[GoldenCase] | None = None,
    cases_file: str | None = None,
    baseline_report: dict[str, object] | None = None,
    out: Path | None = None,
    scratch_dir: Path | str | None = None,
    source_harness: Path | str | None = None,
    production_harness: Path | str | None = None,
    keep_scratch: bool = False,
    corpus: Sequence[Any] | None = None,
    skills: Sequence[str] | None = None,
    experience_lessons: Sequence[ExperienceLessonItem] | None = None,
    lessons_file: str | None = None,
    skills_dir: str | None = None,
    skills_max_instruction_chars: int | None = None,
    skills_self_select_enabled: bool = False,
    pace_seconds: float = 0.0,
) -> EvalPipelineResult:
    """沙箱 materialize → ``run_answer_eval(..., harness_dir=scratch)``。"""
    production = _production_root(production_harness)
    hashes_before = platform_file_hashes(production)

    owned_tmpdir: tempfile.TemporaryDirectory | None = None
    scratch_kept = False
    if scratch_dir is not None:
        scratch = Path(scratch_dir)
        scratch_kept = True
    elif keep_scratch:
        scratch = Path(tempfile.mkdtemp(prefix="harness2-eval-")) / "harness"
        scratch_kept = True
    else:
        owned_tmpdir = tempfile.TemporaryDirectory(prefix="harness2-eval-")
        scratch = Path(owned_tmpdir.name) / "harness"

    try:
        apply_result = materialize_candidate_to_scratch(
            report,
            scratch,
            source_harness=source_harness,
            production_harness=production,
        )
        eval_run = await run_answer_eval(
            model,
            model_name=model_name,
            corpus=corpus,
            cases=cases,
            out=out,
            skills=skills,
            harness_dir=str(scratch),
            experience_lessons=experience_lessons,
            skills_dir=skills_dir,
            skills_max_instruction_chars=skills_max_instruction_chars,
            skills_self_select_enabled=skills_self_select_enabled,
            cases_file=cases_file,
            lessons_file=lessons_file,
            baseline_report=baseline_report,
            pace_seconds=pace_seconds,
        )
        hashes_after = platform_file_hashes(production)
        production_unchanged = hashes_before == hashes_after
        exit_code = _run_exit_code(eval_run.report)
        if not production_unchanged:
            exit_code = FAIL_EXIT
        # 发布判定器（#270）的基线：显式 baseline 优先（与 baselineDiff
        # 同一份），未给时兜底读归档基线；再缺则判定器⑤⑥ unknown、
        # acceptance=False。rescore 覆盖同理兜底读 #268 留痕。
        judge_baseline = (
            baseline_report
            if baseline_report is not None
            else _load_default_judge_baseline()
        )
        stamp_eval_binding(
            report,
            exit_code=exit_code,
            scratch_harness=scratch,
            eval_report=eval_run.report,
            eval_report_path=eval_run.json_path,
            baseline_report=judge_baseline,
            baseline_rescore_passed=_load_baseline_rescore_passed(),
        )
        return EvalPipelineResult(
            scratch_harness=scratch,
            apply_result=apply_result,
            eval_run=eval_run,
            production_hashes_before=hashes_before,
            production_hashes_after=hashes_after,
            production_unchanged=production_unchanged,
            exit_code=exit_code,
            scratch_kept=scratch_kept,
        )
    finally:
        if owned_tmpdir is not None:
            owned_tmpdir.cleanup()


def _parse_skills_arg(raw: str | None) -> list[str]:
    if not raw:
        return []
    return [part.strip() for part in raw.split(",") if part.strip()]


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Sandbox pipeline: materialize H0b candidate_diff into a temporary "
            "harness, then run answer-eval against it. Does NOT write production "
            "harness/ (unlike H1 apply_candidate --apply --yes)."
        )
    )
    parser.add_argument(
        "report",
        type=Path,
        help="H0b JSON report path (must contain candidate_diff).",
    )
    parser.add_argument(
        "--cases",
        type=Path,
        default=None,
        help="Case file (.jsonl). Default: evals/golden_qa.jsonl.",
    )
    parser.add_argument(
        "--baseline",
        type=Path,
        default=None,
        help="Baseline answer-eval report JSON for pass-flip diff (exit 3 on "
        "pass→fail). Also feeds the release judge (#270); when omitted, "
        "the judge falls back to evals/reports/baseline.json.",
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="Eval report output directory or .json/.md path. "
        "Default: evals/reports/answer-eval-<utc>.json and .md",
    )
    parser.add_argument(
        "--scratch-dir",
        type=Path,
        default=None,
        help="Scratch harness directory to materialize into. "
        "Default: a temporary directory (deleted after the run unless --keep-scratch).",
    )
    parser.add_argument(
        "--keep-scratch",
        action="store_true",
        help="Keep the auto-created temporary scratch directory (prints its path).",
    )
    parser.add_argument(
        "--source-harness",
        type=Path,
        default=None,
        help="Platform files to seed the scratch from. Default: production harness/.",
    )
    parser.add_argument(
        "--skills",
        default=None,
        help="Comma-separated skill ids (same as run_answer_eval --skills).",
    )
    parser.add_argument(
        "--lessons-file",
        type=Path,
        default=None,
        help="Experience lessons JSON (same as run_answer_eval --lessons-file).",
    )
    parser.add_argument(
        "--distractors",
        action="store_true",
        help="Also index evals/distractors.json (same as run_answer_eval).",
    )
    parser.add_argument(
        "--pace-seconds",
        type=float,
        default=0.0,
        help="Seconds between cases (same as run_answer_eval --pace-seconds).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)

    # 输入文件加载失败一律归 FAIL_EXIT(1)（#275 M-11）：旧口径归
    # BLOCKED_EXIT(2)，与 run_offline 对同类错误归 1 相反；2 只留给
    # 「跑了但无任何已计分题」的业务 BLOCKED（_run_exit_code）。
    cases: list[GoldenCase] | None = None
    cases_file: str | None = None
    if args.cases is not None:
        try:
            cases = load_any_cases(args.cases)
        except (OSError, ValueError) as exc:
            print(f"ERROR: --cases could not be loaded: {exc}", file=sys.stderr, flush=True)
            return FAIL_EXIT
        cases_file = str(args.cases)
    else:
        cases_file = str(evals_root() / "golden_qa.jsonl")

    lessons: list[ExperienceLessonItem] | None = None
    lessons_file: str | None = None
    if args.lessons_file is not None:
        try:
            lessons = load_lessons_file(args.lessons_file)
        except ValueError as exc:
            print(f"ERROR: {exc}", file=sys.stderr, flush=True)
            return FAIL_EXIT
        lessons_file = str(args.lessons_file)

    baseline_report: dict[str, object] | None = None
    if args.baseline is not None:
        try:
            baseline_report = load_baseline_report(args.baseline)
        except ValueError as exc:
            print(f"ERROR: {exc}", file=sys.stderr, flush=True)
            return FAIL_EXIT

    if args.source_harness is not None and not args.source_harness.is_dir():
        print(
            f"ERROR: --source-harness is not a directory: {args.source_harness}",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT

    settings = Settings()
    model, spec, blocked = configured_model_block(settings)
    if blocked or model is None:
        # BLOCKED 横幅走 stderr（#275 M-11），与 run_offline 同口径。
        print(
            blocked or "BLOCKED: AI model is not configured (missing AI_MODEL).",
            file=sys.stderr,
            flush=True,
        )
        return BLOCKED_EXIT

    destination = args.out if args.out is not None else evals_root() / "reports"
    corpus = load_corpus() + load_distractors() if args.distractors else None

    try:
        result = asyncio.run(
            run_eval_pipeline(
                args.report,
                model,
                model_name=spec,
                cases=cases,
                cases_file=cases_file,
                baseline_report=baseline_report,
                out=destination,
                scratch_dir=args.scratch_dir,
                source_harness=args.source_harness,
                keep_scratch=args.keep_scratch,
                corpus=corpus,
                skills=_parse_skills_arg(args.skills),
                experience_lessons=lessons,
                lessons_file=lessons_file,
                skills_dir=settings.agent_skills_dir.strip() or default_skills_directory(),
                skills_max_instruction_chars=settings.agent_skills_max_instruction_chars,
                skills_self_select_enabled=settings.agent_skills_self_select_enabled,
                pace_seconds=args.pace_seconds,
            )
        )
    except (ApplyCandidateError, EvalPipelineError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        return BLOCKED_EXIT

    if result.eval_run.json_path is not None:
        print(result.eval_run.json_path, flush=True)
    if result.eval_run.markdown_path is not None:
        print(result.eval_run.markdown_path, flush=True)

    print(
        f"sandbox scratch={result.scratch_harness} "
        f"applied={sorted(result.apply_result.writes)} "
        f"production_unchanged={result.production_unchanged}",
        flush=True,
    )
    if result.scratch_kept and args.scratch_dir is None:
        print(f"scratch kept at: {result.scratch_harness}", flush=True)

    if not result.production_unchanged:
        print(
            "ERROR: production harness/ hashes changed during sandbox pipeline; "
            "refusing success.",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT

    diff = result.eval_run.report.get("baselineDiff")
    if isinstance(diff, dict):
        warnings = diff.get("fingerprintWarnings")
        if isinstance(warnings, list):
            for warning in warnings:
                print(f"WARNING: {warning}", file=sys.stderr, flush=True)

    code = result.exit_code
    if code == BLOCKED_EXIT:
        report_cases = result.eval_run.report.get("cases")
        total = len(report_cases) if isinstance(report_cases, list) else 0
        print(
            "BLOCKED: no case produced a scored result "
            f"(all {total} cases were blocked or unscored).",
            file=sys.stderr,
            flush=True,
        )
    elif code == REGRESSION_EXIT:
        flips = diff.get("flips") if isinstance(diff, dict) else None
        flipped = flips.get("passToFail") if isinstance(flips, dict) else None
        print(
            "REGRESSION: cases flipped pass→fail vs baseline: "
            f"{', '.join(str(item) for item in flipped) if isinstance(flipped, list) else '?'}",
            file=sys.stderr,
            flush=True,
        )
    return code


if __name__ == "__main__":
    sys.exit(main())
