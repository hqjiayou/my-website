"""上游固定 SHA 与 import 白名单/禁止面。"""

from __future__ import annotations

HARNESS2_PINNED_SHA = "6868817518876de8fd170c6a8354daca273b6191"

HARNESS2_UV_WITH_SPEC = (
    f"git+https://github.com/google-research/harness2@{HARNESS2_PINNED_SHA}"
)

# 允许引用的 harness2.core 子模块（与 agent-services.mdc 白名单对齐）。
HARNESS2_ALLOWED_CORE_MODULES: frozenset[str] = frozenset(
    {
        "harness2.core.recursion",
        "harness2.core.tree",
        "harness2.core.context",
        "harness2.core.prompts",
        "harness2.core.ledger",
        "harness2.core.spec",
        # selection / library 自 #266 解禁：官方 Selection/Reflection/Library
        # 仅依赖 stdlib＋core 内部，无 substrate / LiteLLM。
        "harness2.core.selection",
        "harness2.core.library",
        # proposer 仅取 Reply / ProposerError 类型；不调用上游 CLI Proposer。
        "harness2.core.proposer",
    }
)

# 明确禁止：substrate / cli / demo / schedule / bridge / LiteLLM。
HARNESS2_FORBIDDEN_MODULES: frozenset[str] = frozenset(
    {
        "harness2.substrate",
        "harness2.cli",
        "harness2.demo",
        "harness2.core.schedule",
        "harness2.cli.bridge",
        "litellm",
    }
)

PLATFORM_FILES: tuple[str, ...] = ("background.md", "guardrails.md", "tool_guidance.md")
EDITABLE_PLATFORM_FILE = "tool_guidance.md"
READONLY_PLATFORM_FILES: tuple[str, ...] = ("background.md", "guardrails.md")
