"""本仓平台文件的 SurfaceSpec（首期只把 tool_guidance 视为可改编辑面）。"""

from __future__ import annotations

from typing import TYPE_CHECKING

from agent_services.evals.harness2.constants import PLATFORM_FILES

if TYPE_CHECKING:
    from harness2.core.tree import SurfaceSpec


def platform_surface() -> SurfaceSpec:
    """自定义 SurfaceSpec：三平台文件为 always_on；不挂 plugin；无 stubs。

    ``scripts/`` / ``skills/`` / ``sub_agents/`` 仍可能被上游 ``is_allowed`` 放行，
    由本仓 ``validate_tree`` 二次拒绝（见 adapter）。
    """
    from harness2.core.tree import SurfaceSpec

    # name 必须是上游 prompts 已登记的 'opencode'|'codex'；路径仍用本仓三平台文件。
    return SurfaceSpec(
        name="opencode",
        always_on=PLATFORM_FILES,
        always_on_max=24_000,
        always_on_cap_reason=(
            "platform background/guardrails/tool_guidance compete with the agent output budget"
        ),
        skill_dir="skills",
        skill_name_rule="must_match",
        trigger_hint=(
            "Do not add skills in H0a; only edit tool_guidance.md. "
            "If a skill appeared, remove `{name}`."
        ),
        autotrigger_file="guardrails.md",
        trigger_line="- When {desc}, load the `{name}` skill.\n",
        subagent_requires_mode=True,
        plugin_dir=None,
        hooks_file=None,
        stubs=(),
        reject_empty_always_on=True,
    )


class PlatformSubstrate:
    """最小 SubstrateLike：只暴露 surface，不走上游 opencode/codex substrate。"""

    name = "as"

    def surface(self) -> SurfaceSpec:
        return platform_surface()
