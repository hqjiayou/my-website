"""Harness² H0b CLI：真模型离线 ``run_sequential(k=1)``，产出 JSON 报告。

用法见 ``evals/README.md``（CLIProxy ``openai:*``）。无模型/凭证时诚实 BLOCKED，
不伪造成功；不写生产 ``harness/``。
"""

from __future__ import annotations

import argparse
import asyncio
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from pydantic_ai.models import Model
from pydantic_ai.usage import UsageLimits

from agent_services.agent.harness import default_harness_directory
from agent_services.agent.model_factory import create_model
from agent_services.agent.runtime import RunBudget
from agent_services.config import Settings
from agent_services.evals.harness2.adapter import OfflineChatAdapter
from agent_services.evals.harness2.async_bridge import PersistentAsyncRunner
from agent_services.evals.harness2.constants import HARNESS2_PINNED_SHA, HARNESS2_UV_WITH_SPEC
from agent_services.evals.harness2.proposer import ModelOfflineProposer
from agent_services.evals.harness2.runner import OfflineSequentialReport, run_sequential_k1

BLOCKED_EXIT = 2
FAIL_EXIT = 1

# H0b 离线基线故意偏薄：生产 tool_guidance 已含 todo 规则时，真模型易 KEEP_BASE，
# 导致空 candidate_diff。CLI 只改 scratch base，不写生产 harness/。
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
        help="Offline adapter task id (default: guidance-1).",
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
    return parser


async def _run(
    *,
    model: Model,
    work_dir: Path,
    task_id: str,
    k: int,
    production_harness: Path,
) -> OfflineSequentialReport:
    # rollout 与 propose 共用同一 loop，避免 AsyncOpenAI 跨 asyncio.run 失效。
    async_runner = PersistentAsyncRunner(name="harness2-h0b")
    try:
        adapter = OfflineChatAdapter(
            work_dir / "offline",
            model=model,
            budget=RunBudget(
                usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4),
                tool_timeout_seconds=5.0,
                history_max_chars=2_000,
            ),
            source_harness=production_harness,
            agent_id="harness2-h0b",
            async_runner=async_runner,
        )
        (adapter.base_harness() / "tool_guidance.md").write_text(
            _H0B_THIN_TOOL_GUIDANCE,
            encoding="utf-8",
        )
        proposer = ModelOfflineProposer(model, async_runner=async_runner)
        return await run_sequential_k1(
            adapter,
            proposer,
            task_id=task_id,
            k=k,
            work_dir=work_dir / "work",
            production_harness=production_harness,
        )
    finally:
        async_runner.close()


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)
    if args.k < 1:
        print(f"ERROR: --k must be positive, got {args.k!r}", file=sys.stderr, flush=True)
        return FAIL_EXIT

    settings = Settings()
    model, spec, blocked = resolve_live_model(settings)
    if blocked or model is None:
        print(blocked or blocked_text("AI model is not configured (missing AI_MODEL)."), flush=True)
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

    out = Path(args.out) if args.out is not None else _default_report_path()

    if args.work_dir is not None:
        work_dir = Path(args.work_dir)
        work_dir.mkdir(parents=True, exist_ok=True)
        return _execute(model, spec, work_dir, out, args.task_id, args.k, production)

    with tempfile.TemporaryDirectory(prefix="harness2-h0b-") as tmp:
        return _execute(model, spec, Path(tmp), out, args.task_id, args.k, production)


def _execute(
    model: Model,
    spec: str,
    work_dir: Path,
    out: Path,
    task_id: str,
    k: int,
    production: Path,
) -> int:
    try:
        print(f"H0b model={spec} k={k} pinned={HARNESS2_PINNED_SHA}", flush=True)
        report = asyncio.run(
            _run(
                model=model,
                work_dir=work_dir,
                task_id=task_id,
                k=k,
                production_harness=production,
            )
        )
    except Exception as exc:  # noqa: BLE001 — CLI 边界：打印后非零退出，不伪装报告
        print(f"ERROR: harness2 offline run failed: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT

    report.write_json(out)
    print(out.resolve(), flush=True)
    print(
        f"ok={report.ok} production_harness_unchanged={report.production_harness_unchanged} "
        f"candidate_diff_files={sorted(report.candidate_diff)}",
        flush=True,
    )

    if not report.production_harness_unchanged:
        print(
            "ERROR: production harness/ hash changed; refusing success.",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT
    if not report.candidate_diff:
        print(
            "ERROR: candidate_diff is empty; H0b expects a non-empty offline candidate.",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT
    if not report.ok:
        print("ERROR: sequential run reported ok=false.", file=sys.stderr, flush=True)
        return FAIL_EXIT
    return 0


if __name__ == "__main__":
    sys.exit(main())
