"""同 run 上下文压缩 capability 组装（V3-C / #263）。

仅挂零 LLM 的 ``ClearToolResults``；**禁止**在此注册
``SummarizingCompaction`` / ``TieredCompaction``（与跨轮
``prepare_history_summary`` 叠摘要）。
"""

from __future__ import annotations

from typing import Any

# 与 Settings 默认、ENVIRONMENT 表一致。
DEFAULT_CLEAR_TOOL_RESULTS_KEEP_PAIRS = 3
DEFAULT_CLEAR_TOOL_RESULTS_MAX_FRACTION = 0.9


def build_clear_tool_results_capabilities(
    *,
    enabled: bool,
    keep_pairs: int = DEFAULT_CLEAR_TOOL_RESULTS_KEEP_PAIRS,
    max_fraction: float = DEFAULT_CLEAR_TOOL_RESULTS_MAX_FRACTION,
) -> list[Any]:
    """返回可传入 ``Agent(..., capabilities=...)`` 的列表；关闭或非法触发则空列表。"""
    if not enabled:
        return []
    if keep_pairs < 0:
        keep_pairs = DEFAULT_CLEAR_TOOL_RESULTS_KEEP_PAIRS
    if max_fraction <= 0 or max_fraction > 1:
        return []
    from pydantic_ai_harness.compaction import ClearToolResults

    return [
        ClearToolResults(
            max_fraction=max_fraction,
            keep_pairs=keep_pairs,
        )
    ]
