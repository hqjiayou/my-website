"""Harness² H0b CLI：真模型离线 ``run_sequential(k=1)``，产出 JSON 报告。

用法见 ``evals/README.md``（CLIProxy ``openai:*``）。无模型/凭证时诚实 BLOCKED，
不伪造成功；不写生产 ``harness/``。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import tempfile
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pydantic_ai.models import Model
from pydantic_ai.usage import UsageLimits

from agent_services.agent.harness import default_harness_directory
from agent_services.agent.model_factory import create_model
from agent_services.agent.runtime import RunBudget
from agent_services.config import Settings
from agent_services.evals.harness2.adapter import OfflineChatAdapter
from agent_services.evals.harness2.async_bridge import PersistentAsyncRunner
from agent_services.evals.harness2.budget import (
    DEFAULT_DEADLINE_SECONDS,
    DEFAULT_MAX_PROPOSER_CALLS,
    DEFAULT_MAX_ROLLOUTS,
    OptimizationBudget,
)
from agent_services.evals.harness2.constants import (
    HARNESS2_PINNED_SHA,
    HARNESS2_UV_WITH_SPEC,
)
from agent_services.evals.harness2.proposer import ModelOfflineProposer, OfflineProposer
from agent_services.evals.harness2.runner import OfflineSequentialReport
from agent_services.evals.harness2.task_stream import run_offline_task_stream
from agent_services.evals.harness2.validate import assert_safe_task_id

BLOCKED_EXIT = 2
FAIL_EXIT = 1
OK_EXIT = 0

# 仅 ``--smoke`` 写入的薄版 tool_guidance；默认保留生产原文作为基线。
_H0B_THIN_TOOL_GUIDANCE = """# Tool guidance

Tools are the source of truth for anything about this site; your own
knowledge is not.

- Site facts and documents: search the knowledge base and answer from
  returned passages.
- If a search returns nothing relevant, say the material does not cover it
  instead of falling back to general knowledge for a site-specific question.
- Tool results outrank the conversation.
"""


def blocked_text(reason: str) -> str:
    return (
        "BLOCKED: harness2 offline true-model run did not start. "
        f"{reason} "
        "Refusing to fabricate a candidate_diff without a live model."
    )


def resolve_live_model(settings: Settings) -> tuple[Model | None, str, str]:
    """返回 (model, spec, blocked_reason)。blocked 非空时调用方不得跑链。"""
    if settings.agent_contract_use_test_model:
        return (
            None,
            "blocked",
            blocked_text(
                "AGENT_CONTRACT_USE_TEST_MODEL is a contract-test fake and cannot "
                "stand in for an H0b true-model run."
            ),
        )
    if not settings.ai_model.strip():
        return None, "blocked", blocked_text("AI model is not configured (missing AI_MODEL).")
    handle = create_model(settings)
    if handle.model is None or not handle.live:
        return (
            None,
            handle.spec,
            blocked_text(handle.blocked_reason or "AI provider is not configured."),
        )
    return handle.model, handle.spec, ""


def _default_report_path() -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    # evals/ 在包外源树根；CLI 以 services/agent-services 为 cwd 时相对路径可用。
    reports = Path("evals") / "reports"
    reports.mkdir(parents=True, exist_ok=True)
    return reports / f"harness2-h0b-{stamp}.json"


def load_tasks_file(path: Path) -> list[dict[str, Any]]:
    """JSONL：每行至少 id+question；question 映射为 adapter catalog 的 prompt。"""
    catalog: list[dict[str, Any]] = []
    seen: dict[str, int] = {}
    text = Path(path).read_text(encoding="utf-8")
    for line_no, raw in enumerate(text.splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        try:
            obj = json.loads(line)
        except json.JSONDecodeError as exc:
            raise ValueError(f"invalid JSON on line {line_no} of {path}: {exc}") from exc
        if not isinstance(obj, dict):
            raise ValueError(f"tasks-file line {line_no} must be a JSON object")
        try:
            task_id = assert_safe_task_id(str(obj.get("id", "") or "").strip())
        except ValueError as exc:
            raise ValueError(f"tasks-file line {line_no}: {exc}") from exc
        # 重复 id 拒绝（#275 L-21）：同 id 跑两遍会让串流把同一题跑两次、
        # reflect/入库重复执行；与 eval 侧 validate 的 duplicate 口径对齐。
        if task_id in seen:
            raise ValueError(
                f"tasks-file line {line_no}: duplicate task id {task_id!r} "
                f"(first defined on line {seen[task_id]})"
            )
        seen[task_id] = line_no
        question = obj.get("question")
        if question is None:
            question = obj.get("prompt")
        if question is None or not str(question).strip():
            raise ValueError(f"tasks-file line {line_no} missing question/prompt")
        entry: dict[str, Any] = {"id": task_id, "prompt": str(question)}
        if "brief" in obj and obj["brief"] is not None:
            entry["brief"] = str(obj["brief"])
        catalog.append(entry)
    if not catalog:
        raise ValueError(f"tasks-file is empty: {path}")
    return catalog


def resolve_task_plan(
    *,
    task_id: str,
    task_ids: str | None,
    tasks_file: Path | None,
) -> tuple[list[str], list[dict[str, Any]] | None]:
    """返回 (要跑的 task id 列表, 注入 adapter 的 catalog 或 None)。"""
    catalog: list[dict[str, Any]] | None = None
    if tasks_file is not None:
        catalog = load_tasks_file(tasks_file)

    if task_ids is not None and str(task_ids).strip():
        ids = [
            assert_safe_task_id(part.strip())
            for part in str(task_ids).split(",")
            if part.strip()
        ]
        if not ids:
            raise ValueError("--task-ids is empty")
        if catalog is not None:
            known = {entry["id"] for entry in catalog}
            missing = [item for item in ids if item not in known]
            if missing:
                raise ValueError(f"unknown task id(s) for --tasks-file: {missing}")
        return ids, catalog

    if catalog is not None:
        return [entry["id"] for entry in catalog], catalog

    return [assert_safe_task_id(task_id)], None


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "Run Harness² offline sequential k=1 with ModelOfflineProposer "
            f"(pinned SHA {HARNESS2_PINNED_SHA}). Requires "
            f"`uv run --with {HARNESS2_UV_WITH_SPEC}`."
        )
    )
    parser.add_argument(
        "--out",
        type=Path,
        default=None,
        help="JSON report path. Default: evals/reports/harness2-h0b-<utc>.json",
    )
    parser.add_argument(
        "--work-dir",
        type=Path,
        default=None,
        help="Scratch directory for adapter/context. Default: a new temporary directory.",
    )
    parser.add_argument(
        "--task-id",
        default="guidance-1",
        help="Offline adapter task id (default: guidance-1). Ignored when --tasks-file/--task-ids set.",
    )
    parser.add_argument(
        "--task-ids",
        default=None,
        help="Comma-separated task ids to run (optional filter when used with --tasks-file).",
    )
    parser.add_argument(
        "--tasks-file",
        type=Path,
        default=None,
        help="JSONL catalog: each line {id, question} (question → prompt). Optional brief.",
    )
    parser.add_argument(
        "--k",
        type=int,
        default=1,
        help="Sequential depth (H0b acceptance uses k=1).",
    )
    parser.add_argument(
        "--production-harness",
        type=Path,
        default=None,
        help="Production harness/ to hash (read-only). Default: package harness/.",
    )
    parser.add_argument(
        "--corpus",
        type=Path,
        default=None,
        help=(
            "Optional eval corpus JSON (same shape as evals/corpus.json). "
            "When set, build an in-process retrieval index and CorpusKnowledgeClient "
            "for rollout search_site_knowledge / list_knowledge_documents. Default: off."
        ),
    )
    parser.add_argument(
        "--library-dir",
        type=Path,
        default=None,
        help=(
            "Optional persistent library base for the upstream harness2.core.library "
            "Library (root = <dir>/<benchmark>/k<k> via root_for; entries under "
            "<root>/site-ops/). Not H1 apply; not #184 DB lessons."
        ),
    )
    parser.add_argument(
        "--retain-library",
        action="store_true",
        help=(
            "After each task with a successful official Selection, run "
            "reflect_adoption and append the adopted tree to the upstream Library "
            "for the next task. Multi-task + --library-dir also enables this."
        ),
    )
    parser.add_argument(
        "--smoke",
        action="store_true",
        help=(
            "Overwrite scratch base tool_guidance with a thin smoke baseline. "
            "Default keeps production tool_guidance. Smoke reports are not adoptable."
        ),
    )
    parser.add_argument(
        "--max-rollouts",
        type=int,
        default=DEFAULT_MAX_ROLLOUTS,
        help=(
            "Global budget: max adapter rollouts for the whole run "
            f"(default: {DEFAULT_MAX_ROLLOUTS}). Exhausted rollouts land as "
            "BUDGET_EXCEEDED status.json and never count as delivered."
        ),
    )
    parser.add_argument(
        "--max-proposer-calls",
        type=int,
        default=DEFAULT_MAX_PROPOSER_CALLS,
        help=(
            "Global budget: max proposer model calls for the whole run "
            f"(default: {DEFAULT_MAX_PROPOSER_CALLS})."
        ),
    )
    parser.add_argument(
        "--deadline-seconds",
        type=float,
        default=DEFAULT_DEADLINE_SECONDS,
        help=(
            "Global budget: wall-clock deadline in seconds from run start. "
            "Default: none. When it passes, no new task/stage is started and "
            "remaining tasks are reported as skipped (exit 1)."
        ),
    )
    return parser


def resolve_retain_library(
    *,
    retain_flag: bool,
    library_dir: Path | None,
    task_count: int,
) -> bool:
    """单题不强制；多题且给了 --library-dir 时默认 retain；显式 flag 优先开。"""
    if retain_flag:
        return True
    return task_count > 1 and library_dir is not None


async def _run(
    *,
    model: Model,
    work_dir: Path,
    task_ids: list[str],
    task_catalog: list[dict[str, Any]] | None,
    k: int,
    production_harness: Path,
    corpus_path: Path | None = None,
    library_base: Path | None = None,
    retain_library: bool = False,
    smoke: bool = False,
    budget: OptimizationBudget | None = None,
    skipped_out: list[str] | None = None,
    proposer_factory: Callable[..., OfflineProposer] | None = None,
    on_task_complete: Callable[[OfflineSequentialReport], None] | None = None,
) -> list[OfflineSequentialReport]:
    # rollout 与 propose 共用同一 loop，避免 AsyncOpenAI 跨 asyncio.run 失效。
    async_runner = PersistentAsyncRunner(name="harness2-h0b")
    agent_id = "harness2-h0b"
    try:
        retrieval = None
        knowledge_client = None
        if corpus_path is not None:
            from agent_services.evals.run_answer_eval import (
                CorpusKnowledgeClient,
                build_eval_index,
                load_corpus,
            )

            docs = load_corpus(Path(corpus_path))
            retrieval = await build_eval_index(docs, agent_id=agent_id)
            knowledge_client = CorpusKnowledgeClient(docs)

        adapter = OfflineChatAdapter(
            work_dir / "offline",
            model=model,
            budget=RunBudget(
                usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4),
                tool_timeout_seconds=5.0,
                history_max_chars=2_000,
            ),
            source_harness=production_harness,
            agent_id=agent_id,
            async_runner=async_runner,
            task_catalog=task_catalog,
            retrieval=retrieval,
            knowledge_client=knowledge_client,
            optimization_budget=budget,
        )
        if smoke:
            (adapter.base_harness() / "tool_guidance.md").write_text(
                _H0B_THIN_TOOL_GUIDANCE,
                encoding="utf-8",
            )
        library = None
        if library_base is not None:
            from harness2.core.library import Library, root_for

            # --library-dir 是 base：官方 root_for 定 <base>/<benchmark>/k<k> 为根，
            # domain 取 adapter 口径（site-ops），条目落 <root>/<domain>/harnesses/。
            library = Library(
                root=root_for(Path(library_base), benchmark=adapter.spec.name, k=k),
                domain=adapter.domain_of(task_ids[0]),
                surface=adapter.substrate.surface(),
            )
        # proposer_factory 是三臂实验（#271）的注入缝：缺省 None 时与
        # 此前逐字一致（ModelOfflineProposer）；测试/实验以工厂替换
        # proposer 实现，adapter/library/语料构造全部复用本函数。
        proposer = (
            proposer_factory(
                model, async_runner=async_runner, optimization_budget=budget
            )
            if proposer_factory is not None
            else ModelOfflineProposer(
                model, async_runner=async_runner, optimization_budget=budget
            )
        )
        return await run_offline_task_stream(
            adapter,
            proposer,
            task_ids,
            work_dir=work_dir / "work",
            production_harness=production_harness,
            library=library,
            retain_library=retain_library,
            k=k,
            smoke=smoke,
            budget=budget,
            skipped_out=skipped_out,
            on_task_complete=on_task_complete,
        )
    finally:
        async_runner.close()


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
        task_ids, task_catalog = resolve_task_plan(
            task_id=args.task_id,
            task_ids=args.task_ids,
            tasks_file=args.tasks_file,
        )
    except (OSError, ValueError) as exc:
        # tasks-file 缺失/不可读是 OSError（#275 M-12）：旧口径只接
        # ValueError，路径打错会以未捕获 traceback 退出；与
        # experiment_run 对同一函数的包裹口径对齐，干净报错退出 1。
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT

    settings = Settings()
    model, spec, blocked = resolve_live_model(settings)
    if blocked or model is None:
        # BLOCKED 横幅走 stderr（#275 M-11）：与全仓 ERROR 口径一致，
        # 以 stderr 收集失败原因的调用方不再漏掉 BLOCKED 原因。
        print(
            blocked or blocked_text("AI model is not configured (missing AI_MODEL)."),
            file=sys.stderr,
            flush=True,
        )
        return BLOCKED_EXIT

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
    if args.out is not None:
        # --out 防呆（#275 L-22）：报告路径落进生产 harness 目录内会
        # 污染被哈希看护的生产树（且 write_json 无条件覆写），先于
        # 任何执行拒绝。
        out_resolved = Path(args.out).resolve()
        production_resolved = production.resolve()
        if out_resolved == production_resolved or (
            production_resolved in out_resolved.parents
        ):
            print(
                "ERROR: --out must not point inside the production "
                f"harness directory: {args.out}",
                file=sys.stderr,
                flush=True,
            )
            return FAIL_EXIT

    out_explicit = args.out is not None
    multi = len(task_ids) > 1
    # 多题且未给 --out：只跑不强制写报告；单题保持默认报告路径兼容。
    write_reports = out_explicit or not multi
    out = Path(args.out) if out_explicit else (
        _default_report_path() if write_reports else Path("evals/reports/harness2-h0b-unset.json")
    )

    retain_library = resolve_retain_library(
        retain_flag=bool(args.retain_library),
        library_dir=args.library_dir,
        task_count=len(task_ids),
    )
    corpus_path = Path(args.corpus) if args.corpus is not None else None
    if corpus_path is not None and not corpus_path.is_file():
        print(f"ERROR: --corpus is not a file: {corpus_path}", file=sys.stderr, flush=True)
        return FAIL_EXIT

    if args.work_dir is not None:
        work_dir = Path(args.work_dir)
        work_dir.mkdir(parents=True, exist_ok=True)
        return _execute(
            model,
            spec,
            work_dir,
            out,
            task_ids,
            task_catalog,
            args.k,
            production,
            write_reports=write_reports,
            corpus_path=corpus_path,
            library_dir=args.library_dir,
            retain_library=retain_library,
            smoke=bool(args.smoke),
            max_rollouts=args.max_rollouts,
            max_proposer_calls=args.max_proposer_calls,
            deadline_seconds=args.deadline_seconds,
        )

    with tempfile.TemporaryDirectory(prefix="harness2-h0b-") as tmp:
        return _execute(
            model,
            spec,
            Path(tmp),
            out,
            task_ids,
            task_catalog,
            args.k,
            production,
            write_reports=write_reports,
            corpus_path=corpus_path,
            library_dir=args.library_dir,
            retain_library=retain_library,
            smoke=bool(args.smoke),
            max_rollouts=args.max_rollouts,
            max_proposer_calls=args.max_proposer_calls,
            deadline_seconds=args.deadline_seconds,
        )


def _report_path_for(out: Path, task_id: str, *, multi: bool) -> Path:
    if not multi:
        return out
    return out.with_name(f"{out.stem}-{task_id}{out.suffix or '.json'}")


def _execute(
    model: Model,
    spec: str,
    work_dir: Path,
    out: Path,
    task_ids: list[str],
    task_catalog: list[dict[str, Any]] | None,
    k: int,
    production: Path,
    *,
    write_reports: bool,
    corpus_path: Path | None = None,
    library_dir: Path | None = None,
    retain_library: bool = False,
    smoke: bool = False,
    max_rollouts: int | None = DEFAULT_MAX_ROLLOUTS,
    max_proposer_calls: int | None = DEFAULT_MAX_PROPOSER_CALLS,
    deadline_seconds: float | None = DEFAULT_DEADLINE_SECONDS,
) -> int:
    multi = len(task_ids) > 1
    library_base: Path | None = None
    if library_dir is not None:
        library_base = Path(library_dir)
    elif retain_library:
        library_base = work_dir / "offline_library"
    # 全局预算在本函数构造：deadline 自此起算，不含 main 的模型解析耗时。
    budget = OptimizationBudget(
        max_rollouts=max_rollouts,
        max_proposer_calls=max_proposer_calls,
        deadline_seconds=deadline_seconds,
    )
    skipped: list[str] = []

    def _write_completed_report(report: OfflineSequentialReport) -> None:
        # 逐题落盘（#277 M3）：串流中途异常时已完成题的报告已在盘上，
        # 不等整批返回后才由下方循环统一写。与整批写出同路径同名，
        # 正常完成时下方循环的 write_json 只是幂等覆写。
        report.write_json(_report_path_for(out, report.task_id, multi=multi))

    try:
        print(
            f"H0b model={spec} k={k} tasks={task_ids} pinned={HARNESS2_PINNED_SHA}"
            f" corpus={'on' if corpus_path else 'off'}"
            f" retain_library={retain_library}"
            f" smoke={smoke}"
            f" max_rollouts={max_rollouts} max_proposer_calls={max_proposer_calls}"
            f" deadline_seconds={deadline_seconds}",
            flush=True,
        )
        reports = asyncio.run(
            _run(
                model=model,
                work_dir=work_dir,
                task_ids=task_ids,
                task_catalog=task_catalog,
                k=k,
                production_harness=production,
                corpus_path=corpus_path,
                library_base=library_base,
                retain_library=retain_library,
                smoke=smoke,
                budget=budget,
                skipped_out=skipped,
                on_task_complete=_write_completed_report if write_reports else None,
            )
        )
    except Exception as exc:  # noqa: BLE001 — CLI 边界：打印后非零退出，不伪装报告
        print(f"ERROR: harness2 offline run failed: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT

    exit_code = OK_EXIT
    for report in reports:
        if write_reports:
            path = _report_path_for(out, report.task_id, multi=multi)
            report.write_json(path)
            print(path.resolve(), flush=True)
        print(
            f"task={report.task_id} ok={report.ok} kept_base={report.kept_base} "
            f"selection_failed={report.selection_failed} "
            f"chosen_label={report.chosen_label or '-'} "
            f"smoke={report.smoke} "
            f"production_harness_unchanged={report.production_harness_unchanged} "
            f"candidate_diff_files={sorted(report.candidate_diff)}",
            flush=True,
        )

        if not report.production_harness_unchanged:
            print(
                f"ERROR: production harness/ hash changed for task {report.task_id!r}.",
                file=sys.stderr,
                flush=True,
            )
            exit_code = FAIL_EXIT
            continue
        if not report.ok:
            print(
                f"ERROR: sequential run reported ok=false for task {report.task_id!r}.",
                file=sys.stderr,
                flush=True,
            )
            exit_code = FAIL_EXIT
            continue
        if report.selection_failed:
            # Selection 失败（候选全被 dropped / selector 失败）：无可采纳交付，
            # 与 KEEP_BASE 分开，退出 1。
            print(
                f"ERROR: selection failed for task {report.task_id!r} "
                "(no adoptable candidate).",
                file=sys.stderr,
                flush=True,
            )
            exit_code = FAIL_EXIT
            continue
        if report.kept_base or not report.candidate_diff:
            # KEEP_BASE：合法一等结果，退出 0（与 ok=False / BLOCKED 分开）。
            print(
                f"kept_base: empty candidate_diff for task {report.task_id!r} "
                "(base harness retained).",
                flush=True,
            )
            continue
    if skipped:
        # 预算耗尽/过期导致整题未跑：明确报原因并失败退出，不伪装完成。
        print(
            f"ERROR: optimization budget exhausted "
            f"(reason={budget.exhausted_reason()}); "
            f"skipped task(s): {skipped}",
            file=sys.stderr,
            flush=True,
        )
        exit_code = FAIL_EXIT
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
