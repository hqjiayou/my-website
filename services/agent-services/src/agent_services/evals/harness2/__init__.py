"""Harness² 离线 Core 兼容（Issue #257 H0a）。

可选模块：不进生产 chat 装配。依赖上游固定 SHA，经 ``uv run --with`` 注入，
**不**写入 ``pyproject.toml`` / ``uv.lock``。禁止 ``.[bridge]`` / LiteLLM。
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
