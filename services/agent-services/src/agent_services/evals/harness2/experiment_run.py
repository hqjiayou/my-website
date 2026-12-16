"""Harness² 三臂对照实验 CLI（Issue #271 / U07）。

用法见 ``evals/README.md``。真模型运行：无模型/凭证时诚实 BLOCKED，
不伪造结果；不写生产 ``harness/``（A 臂只读评测，B/C 只写各自
work-dir 下的 scratch）。

三臂与隔离约束见 ``experiment.py`` 模块 docstring；验证集与优化题集
id 重叠在本 CLI 加载题集后、解析模型前即拒绝（exit 1）。
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from agent_services.agent.harness import default_harness_directory
from agent_services.config import Settings
from agent_services.evals.harness2.budget import (
    DEFAULT_DEADLINE_SECONDS,
    DEFAULT_MAX_PROPOSER_CALLS,
    DEFAULT_MAX_ROLLOUTS,
)
from agent_services.evals.harness2.constants import (
    HARNESS2_PINNED_SHA,
    HARNESS2_UV_WITH_SPEC,
)
from agent_services.evals.harness2.experiment import (
    ALL_ARMS,
    ExperimentError,
    assert_disjoint_task_sets,
    run_three_arm_experiment,
)
from agent_services.evals.harness2.run_offline import (
    blocked_text,
    load_tasks_file,
    resolve_live_model,
)
from agent_services.evals.run_answer_eval import load_any_cases

BLOCKED_EXIT = 2
FAIL_EXIT = 1
OK_EXIT = 0


def _default_out_dir() -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    reports = Path("evals") / "reports"
    reports.mkdir(parents=True, exist_ok=True)
    return reports / f"harness2-experiment-{stamp}"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Run the Harness² three-arm experiment (A baseline / B task-level "
            "recursion / C two-level with Library) against a held-out "
            "validation set "
            f"(pinned SHA {HARNESS2_PINNED_SHA}). Requires "
            f"`uv run --with {HARNESS2_UV_WITH_SPEC}`."
        )
    )
    parser.add_argument(
        "--tasks-file",
        type=Path,
        required=True,
        help="Optimization task catalog JSONL: each line {id, question} (same as run_offline).",
    )
    parser.add_argument(
        "--validation-cases",
        type=Path,
        required=True,
        help="Held-out validation case file (.jsonl, golden format). "
        "Ids must not overlap --tasks-file ids; overlap refuses to start.",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=None,
        help="Output directory for arm reports + experiment-summary.{json,md}. "
        "Default: evals/reports/harness2-experiment-<utc>.",
    )
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=None,
        help="Scratch root for per-arm adapter/library/scratch harness. "
        "Default: a new temporary directory.",
    )
    parser.add_argument(
        "--k",
        type=int,
        default=1,
        help="Sequential depth for the optimization arms (default: 1).",
    )
    parser.add_argument(
        "--production-harness",
        type=Path,
        default=None,
        help="Production harness/ (read-only baseline + hash reference). "
        "Default: package harness/.",
    )
    parser.add_argument(
        "--corpus",
        type=Path,
        default=None,
        help="Optional eval corpus JSON (same shape as evals/corpus.json), "
        "used for optimization rollouts and validation eval retrieval.",
    )
    parser.add_argument(
        "--arms",
        default=",".join(ALL_ARMS),
        help="Comma-separated subset of A,B,C (default: all three). "
        "Flips are computed against arm A when it is selected.",
    )
    parser.add_argument(
        "--max-rollouts",
        type=int,
        default=DEFAULT_MAX_ROLLOUTS,
        help=f"Per-arm optimization budget: max rollouts (default: {DEFAULT_MAX_ROLLOUTS}).",
    )
    parser.add_argument(
        "--max-proposer-calls",
        type=int,
        default=DEFAULT_MAX_PROPOSER_CALLS,
        help=(
            "Per-arm optimization budget: max proposer calls "
            f"(default: {DEFAULT_MAX_PROPOSER_CALLS})."
        ),
    )
    parser.add_argument(
        "--deadline-seconds",
        type=float,
        default=DEFAULT_DEADLINE_SECONDS,
        help="Per-arm optimization budget: wall-clock deadline in seconds. Default: none.",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if args.k < 1:
        print(f"ERROR: --k must be positive, got {args.k!r}", file=sys.stderr, flush=True)
        return FAIL_EXIT
    if args.max_rollouts < 0 or args.max_proposer_calls < 0:
        print(
            "ERROR: --max-rollouts/--max-proposer-calls must be >= 0, got "
            f"{args.max_rollouts!r}/{args.max_proposer_calls!r}",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT
    if args.deadline_seconds is not None and args.deadline_seconds <= 0:
        print(
            f"ERROR: --deadline-seconds must be positive, got {args.deadline_seconds!r}",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT

    try:
        catalog = load_tasks_file(args.tasks_file)
        validation_cases = load_any_cases(args.validation_cases)
    except (OSError, ValueError) as exc:
        print(f"ERROR: task/case file could not be loaded: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT
    if not validation_cases:
        print("ERROR: validation case file is empty", file=sys.stderr, flush=True)
        return FAIL_EXIT

    # 隔离硬约束在模型解析前执行：重叠直接拒绝，不消耗任何模型调用。
    try:
        assert_disjoint_task_sets(
            [entry["id"] for entry in catalog],
            [case.id for case in validation_cases],
        )
    except ExperimentError as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT

    arms = [part.strip().upper() for part in str(args.arms).split(",") if part.strip()]
    unknown = [arm for arm in arms if arm not in ALL_ARMS]
    if unknown or not arms:
        print(
            f"ERROR: --arms must be a non-empty subset of {ALL_ARMS}, got {args.arms!r}",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT

    production = (
        Path(args.production_harness)
        if args.production_harness is not None
        else Path(default_harness_directory())
    )
    if not production.is_dir():
        print(
            f"ERROR: production harness is not a directory: {production}",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT
    if args.out_dir is not None:
        # --out-dir 防呆（#275 L-22）：产物目录落进生产 harness 目录内
        # 会污染被哈希看护的生产树，先于任何执行拒绝。
        out_resolved = Path(args.out_dir).resolve()
        production_resolved = production.resolve()
        if out_resolved == production_resolved or (
            production_resolved in out_resolved.parents
        ):
            print(
                "ERROR: --out-dir must not point inside the production "
                f"harness directory: {args.out_dir}",
                file=sys.stderr,
                flush=True,
            )
            return FAIL_EXIT
    corpus_path = Path(args.corpus) if args.corpus is not None else None
    if corpus_path is not None and not corpus_path.is_file():
        print(f"ERROR: --corpus is not a file: {corpus_path}", file=sys.stderr, flush=True)
        return FAIL_EXIT

    settings = Settings()
    model, spec, blocked = resolve_live_model(settings)
    if blocked or model is None:
        # BLOCKED 横幅走 stderr（#275 M-11），与 run_offline 同口径。
        print(
            blocked or blocked_text("AI model is not configured (missing AI_MODEL)."),
            file=sys.stderr,
            flush=True,
        )
        return BLOCKED_EXIT

    out_dir = Path(args.out_dir) if args.out_dir is not None else _default_out_dir()

    async def _go(work_dir: Path) -> int:
        print(
            f"experiment model={spec} k={args.k} arms={arms} "
            f"optimization_tasks={[entry['id'] for entry in catalog]} "
            f"validation_cases={[case.id for case in validation_cases]} "
            f"pinned={HARNESS2_PINNED_SHA}",
            flush=True,
        )
        result = await run_three_arm_experiment(
            model=model,
            model_name=spec,
            optimization_catalog=catalog,
            validation_cases=validation_cases,
            work_dir=work_dir,
            out_dir=out_dir,
            production_harness=production,
            k=args.k,
            corpus_path=corpus_path,
            validation_cases_file=str(args.validation_cases),
            max_rollouts=args.max_rollouts,
            max_proposer_calls=args.max_proposer_calls,
            deadline_seconds=args.deadline_seconds,
            arms=arms,
        )
        for arm in arms:
            entry = result.summary["arms"][arm]
            metrics = entry["metrics"]
            print(
                f"arm={arm} pass_rate={metrics.get('pass_rate')} "
                f"proposer_calls={entry['proposer_calls']} "
                f"library_entries={entry['library_entries']} "
                f"skipped={entry['skipped_task_ids']} "
                f"budget_exhausted={entry['budget_exhausted_reason']}",
                flush=True,
            )
        print(result.summary_json_path.resolve(), flush=True)
        print(result.summary_markdown_path.resolve(), flush=True)
        return OK_EXIT

    try:
        if args.work_dir is not None:
            work_dir = Path(args.work_dir)
            work_dir.mkdir(parents=True, exist_ok=True)
            return asyncio.run(_go(work_dir))
        with tempfile.TemporaryDirectory(prefix="harness2-exp-") as tmp:
            return asyncio.run(_go(Path(tmp)))
    except ExperimentError as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT
    except Exception as exc:  # noqa: BLE001 — CLI 边界：打印后非零退出，不伪造汇总
        print(f"ERROR: three-arm experiment failed: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT


if __name__ == "__main__":
    sys.exit(main())
