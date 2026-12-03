"""Harness² 离线优化包（Issue #257 起，历经 #266–#275 加固）。

可选模块：不进生产 chat 装配。依赖上游固定 SHA，经 ``uv run --with`` 注入，
**不**写入 ``pyproject.toml`` / ``uv.lock``。禁止 ``.[bridge]`` / LiteLLM /
substrate / cli / demo / schedule（白名单与禁用清单见 ``constants``，
另有源码级 AST 扫描测试守住，见 tests/test_harness2_forbidden_imports.py）。

组成：
- H0a/H0b：``adapter``（rollout 经生产 ``run_chat``）＋ ``proposer``
  （Deterministic 假实现 / Model 真模型）＋ ``runner`` / ``task_stream``
  （官方 ``recursion.run_sequential``，workers=1；多题串流经官方
  Selection/Reflection 入上游 Library，#266 解禁 selection/library）。
- H1：``apply_candidate`` CLI——人工 ``--dry-run`` / ``--apply --yes``
  采纳 ``candidate_diff``（默认仅 ``tool_guidance.md``）；无确认不写盘，
  采纳前有 eval_binding 强绑定门禁与发布判定结果校验。
- 沙箱联跑：``eval_pipeline``——候选 materialize 到临时 harness 再跑
  answer-eval 并盖章 eval_binding；沙箱对照 ≠ H1 生产采纳。
- 发布判定：``release_judge`` 七条件（哈希绑定／题集身份／指纹／无
  unscored·blocked／关键题无退化／可验证改善／延迟成本），全过才可采纳。
- 全局预算：``budget`` 的 rollout 数 / proposer 调用数 / 墙钟截止三维
  硬上限，adapter 与 proposer 共享同一实例（#269）。
- 三臂实验：``experiment`` / ``experiment_run``——A 基线直评 / B 递归
  开经验关 / C 双层全开的对照框架（#271）。
- 身份绑定（#274）：题集内容哈希与 harness 内容哈希进评测指纹、
  resume 闸与判定器，防跨题集/跨配置拼凑。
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
