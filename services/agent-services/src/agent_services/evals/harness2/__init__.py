"""Harness² 离线 Core 兼容（Issue #257 H0a / #258 H0b / #259 H1 / #260 沙箱联跑）。

可选模块：不进生产 chat 装配。依赖上游固定 SHA，经 ``uv run --with`` 注入，
**不**写入 ``pyproject.toml`` / ``uv.lock``。禁止 ``.[bridge]`` / LiteLLM。

H0a：``DeterministicOfflineProposer`` + 假模型链。
H0b：``ModelOfflineProposer`` + CLI ``run_offline``（真模型，CLIProxy ``openai:*``）。
H1：``apply_candidate`` CLI——人工 ``--dry-run`` / ``--apply --yes`` 采纳
``candidate_diff``（默认仅 ``tool_guidance.md``）；无确认不写盘。
#260：``eval_pipeline``——候选 materialize 到临时 harness 再跑 answer-eval；
沙箱对照 ≠ H1 生产采纳。
"""

from __future__ import annotations

from agent_services.evals.harness2.constants import (
    HARNESS2_ALLOWED_CORE_MODULES,
    HARNESS2_FORBIDDEN_MODULES,
    HARNESS2_PINNED_SHA,
    HARNESS2_UV_WITH_SPEC,
)

__all__ = [
    "HARNESS2_ALLOWED_CORE_MODULES",
    "HARNESS2_FORBIDDEN_MODULES",
    "HARNESS2_PINNED_SHA",
    "HARNESS2_UV_WITH_SPEC",
]
