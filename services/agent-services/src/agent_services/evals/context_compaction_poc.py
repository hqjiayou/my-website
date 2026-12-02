"""Context / Compaction 独立 PoC（V3-C / #262）。

对照同 run 工具输出膨胀下的三种策略（零 LLM）：

- ``none``：不压缩（现状近似）
- ``clear_tool_results``：``ClearToolResults``（需 ``pydantic-ai-harness==0.61.0``）
- ``sliding_window``：``SlidingWindowCompaction``（同上）

**不**改生产 ``runtime`` / ``stream_runtime``；**不**改 ``pyproject`` / ``uv.lock``。
缺 harness 时诚实 ``BLOCKED``（退出码 2）。禁止叠
``SummarizingCompaction`` 与现有 ``prepare_history_summary``。

用法（agent-services 目录）::

    uv run --with pydantic-ai-harness==0.61.0 \\
      python -m agent_services.evals.context_compaction_poc --format json
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from pydantic_ai.messages import (
    ModelMessage,
    ModelRequest,
    ModelResponse,
    TextPart,
    ToolCallPart,
    ToolReturnPart,
    UserPromptPart,
)

HARNESS_PIN = "pydantic-ai-harness==0.61.0"
INSTALL_HINT = (
    f"BLOCKED: {HARNESS_PIN} is not installed. "
    f"Run with `uv run --with {HARNESS_PIN}` "
    "(do not change pyproject.toml / uv.lock for this PoC)."
)

# 下一优先建议：先接 ClearToolResults（零 LLM）；勿与跨轮 prepare_history_summary 叠 SummarizingCompaction。
NEXT_PRIORITY_HINT = (
    "下一优先：同 run 工具膨胀优先试 ClearToolResults（keep_pairs 小、零 LLM）；"
    "Runtime 接线另开 UoW。禁止把 SummarizingCompaction 与现有 "
    "prepare_history_summary 叠成两套摘要；跨轮 checkpoint 需 Java 契约另审。"
)

STRATEGIES = ("none", "clear_tool_results", "sliding_window")

_PAYLOAD_CHUNK = "XJ-900 maintenance schedule " * 40  # ~1.1k chars


class CompactionPocBlocked(RuntimeError):
    """缺 harness 等诚实阻断。"""


@dataclass(frozen=True)
class StrategyResult:
    strategy: str
    message_count: int
    estimated_tokens: int
    estimated_chars: int
    tool_return_chars: int
    cleared_tool_returns: int


@dataclass(frozen=True)
class CompactionPocReport:
    pair_count: int
    payload_chars_per_return: int
    harness_available: bool
    harness_pin: str
    strategies: dict[str, StrategyResult]
    next_priority_hint: str = NEXT_PRIORITY_HINT
    blocked: bool = False


def _chars_of_content(content: Any) -> int:
    if isinstance(content, str):
        return len(content)
    if content is None:
        return 0
    return len(str(content))


def estimate_history_chars(messages: Sequence[ModelMessage]) -> int:
    total = 0
    for message in messages:
        for part in message.parts:
            content = getattr(part, "content", None)
            total += _chars_of_content(content)
            args = getattr(part, "args", None)
            if isinstance(args, str):
                total += len(args)
            elif isinstance(args, dict):
                total += len(json.dumps(args, ensure_ascii=False))
    return total


def estimate_tokens_heuristic(messages: Sequence[ModelMessage]) -> int:
    """~4 chars/token；无 harness 时 ``none`` 臂仍可报数。"""
    return max(1, estimate_history_chars(messages) // 4) if messages else 0


def tool_return_stats(messages: Sequence[ModelMessage]) -> tuple[int, int]:
    """返回 (tool_return 总字元, 已清空 placeholder 条数)。"""
    total_chars = 0
    cleared = 0
    for message in messages:
        if not isinstance(message, ModelRequest):
            continue
        for part in message.parts:
            if not isinstance(part, ToolReturnPart):
                continue
            text = part.content if isinstance(part.content, str) else str(part.content or "")
            total_chars += len(text)
            lowered = text.lower()
            if "cleared" in lowered or text.strip() in {"", "[cleared]", "[tool result cleared]"}:
                cleared += 1
    return total_chars, cleared


def build_tool_heavy_history(
    *,
    pair_count: int = 12,
    payload: str = _PAYLOAD_CHUNK,
) -> list[ModelMessage]:
    """合成同 run 工具膨胀：用户提问 + N 组 call/return + 最终答复。"""
    if pair_count < 1:
        raise ValueError("pair_count must be >= 1")
    messages: list[ModelMessage] = [
        ModelRequest(parts=[UserPromptPart(content="Summarize all XJ-900 maintenance notes so far")])
    ]
    for index in range(pair_count):
        tool_call_id = f"call-{index}"
        messages.append(
            ModelResponse(
                parts=[
                    ToolCallPart(
                        tool_name="search_site_knowledge",
                        args={"query": f"XJ-900 chunk {index}"},
                        tool_call_id=tool_call_id,
                    )
                ]
            )
        )
        messages.append(
            ModelRequest(
                parts=[
                    ToolReturnPart(
                        tool_name="search_site_knowledge",
                        content=f"[{index}] {payload}",
                        tool_call_id=tool_call_id,
                    )
                ]
            )
        )
    messages.append(ModelResponse(parts=[TextPart(content="Draft summary complete.")]))
    return messages


def _try_import_harness() -> tuple[Any, Any, Any, Any] | None:
    try:
        from pydantic_ai_harness.compaction import (  # type: ignore[import-not-found]
            ClearToolResults,
            SlidingWindowCompaction,
            compact_now,
            estimate_token_count,
        )
    except ImportError:
        return None
    return ClearToolResults, SlidingWindowCompaction, compact_now, estimate_token_count


def _result_for(
    strategy: str,
    messages: Sequence[ModelMessage],
    *,
    estimate_tokens: Any,
) -> StrategyResult:
    chars = estimate_history_chars(messages)
    tokens = int(estimate_tokens(list(messages)))
    return_chars, cleared = tool_return_stats(messages)
    return StrategyResult(
        strategy=strategy,
        message_count=len(messages),
        estimated_tokens=tokens,
        estimated_chars=chars,
        tool_return_chars=return_chars,
        cleared_tool_returns=cleared,
    )


async def run_compaction_poc(
    *,
    pair_count: int = 12,
    keep_pairs: int = 2,
    keep_messages: int = 6,
    require_harness: bool = True,
) -> CompactionPocReport:
    """跑三臂对照。``require_harness=True`` 且缺包 → ``CompactionPocBlocked``。"""
    history = build_tool_heavy_history(pair_count=pair_count)
    payload_chars = len(f"[0] {_PAYLOAD_CHUNK}")
    imported = _try_import_harness()
    if imported is None:
        if require_harness:
            raise CompactionPocBlocked(INSTALL_HINT)
        none_result = _result_for("none", history, estimate_tokens=estimate_tokens_heuristic)
        return CompactionPocReport(
            pair_count=pair_count,
            payload_chars_per_return=payload_chars,
            harness_available=False,
            harness_pin=HARNESS_PIN,
            strategies={"none": none_result},
            blocked=True,
        )

    ClearToolResults, SlidingWindowCompaction, compact_now, estimate_token_count = imported
    # 触发阈值压低，确保合成历史上一定会动刀（compact_now 仍尊重策略自身 stop）。
    clear_strategy = ClearToolResults(max_tokens=500, keep_pairs=keep_pairs)
    window_strategy = SlidingWindowCompaction(
        max_messages=max(keep_messages, 1),
        keep_messages=keep_messages,
    )

    cleared_history = await compact_now(
        clear_strategy,
        list(history),
        model="test",
    )
    windowed_history = await compact_now(
        window_strategy,
        list(history),
        model="test",
    )

    strategies = {
        "none": _result_for("none", history, estimate_tokens=estimate_token_count),
        "clear_tool_results": _result_for(
            "clear_tool_results", cleared_history, estimate_tokens=estimate_token_count
        ),
        "sliding_window": _result_for(
            "sliding_window", windowed_history, estimate_tokens=estimate_token_count
        ),
    }
    return CompactionPocReport(
        pair_count=pair_count,
        payload_chars_per_return=payload_chars,
        harness_available=True,
        harness_pin=HARNESS_PIN,
        strategies=strategies,
    )


def report_to_dict(report: CompactionPocReport) -> dict[str, Any]:
    return {
        "pairCount": report.pair_count,
        "payloadCharsPerReturn": report.payload_chars_per_return,
        "harnessAvailable": report.harness_available,
        "harnessPin": report.harness_pin,
        "blocked": report.blocked,
        "strategies": {
            name: {
                "strategy": row.strategy,
                "messageCount": row.message_count,
                "estimatedTokens": row.estimated_tokens,
                "estimatedChars": row.estimated_chars,
                "toolReturnChars": row.tool_return_chars,
                "clearedToolReturns": row.cleared_tool_returns,
            }
            for name, row in report.strategies.items()
        },
        "nextPriorityHint": report.next_priority_hint,
    }


def format_report_table(report: CompactionPocReport) -> str:
    lines = [
        f"pairs={report.pair_count} harness={report.harness_available} pin={report.harness_pin}",
        f"{'strategy':<22} {'msgs':>6} {'tok_est':>10} {'chars':>10} {'tool_chars':>12} {'cleared':>8}",
        "-" * 72,
    ]
    for name in STRATEGIES:
        row = report.strategies.get(name)
        if row is None:
            continue
        lines.append(
            f"{row.strategy:<22} {row.message_count:>6} {row.estimated_tokens:>10} "
            f"{row.estimated_chars:>10} {row.tool_return_chars:>12} {row.cleared_tool_returns:>8}"
        )
    lines.append("")
    lines.append(report.next_priority_hint)
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="V3-C independent compaction PoC (none vs ClearToolResults vs SlidingWindow)"
    )
    parser.add_argument("--pairs", type=int, default=12)
    parser.add_argument("--keep-pairs", type=int, default=2)
    parser.add_argument("--keep-messages", type=int, default=6)
    parser.add_argument("--format", choices=("table", "json"), default="table")
    parser.add_argument("--out", default="", help="optional JSON report path")
    parser.add_argument(
        "--allow-missing-harness",
        action="store_true",
        help="report none-only instead of exit 2 when harness missing (tests)",
    )
    args = parser.parse_args(argv)

    try:
        report = asyncio.run(
            run_compaction_poc(
                pair_count=args.pairs,
                keep_pairs=args.keep_pairs,
                keep_messages=args.keep_messages,
                require_harness=not args.allow_missing_harness,
            )
        )
    except CompactionPocBlocked as exc:
        sys.stderr.write(f"{exc}\n")
        return 2
    except ValueError as exc:
        sys.stderr.write(f"ERROR: {exc}\n")
        return 2

    payload = report_to_dict(report)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.write("\n")
    if args.format == "json":
        sys.stdout.write(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    else:
        sys.stdout.write(format_report_table(report))
        if args.out:
            sys.stdout.write(f"wrote {args.out}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
