"""离线优化的共享全局预算（#269）：rollout 数 / proposer 调用数 / 墙钟截止。

此前只有记账、没有上限执行：adapter 每次 ``execute``、proposer 每次模型
调用各自为政，一轮实验的总消耗只能事后从报告汇总（#268 的
``usage_summary`` / ``proposer_calls``）。本模块把三类硬上限收进一个
对象，由 ``run_offline`` 构造，经 task_stream → runner 传递，adapter 与
proposer 共享同一实例：

- rollout：``adapter.execute`` 真跑前 ``try_consume_rollout()``；失败时
  不调 ``run_chat``，直接落 ``error_code="BUDGET_EXCEEDED"`` 的
  ``status.json`` 并返回 run_dir（目录存在但 delivered/score 关断，
  上游 ``_roll`` 契约不破）。失败原因是墙钟截止时改落
  ``DEADLINE_EXCEEDED``（#275 L-27，逐 run 归因分开额度与时间）。
- proposer 调用：``ModelOfflineProposer`` 两条模型路径（``_run_model`` /
  ``_run_model_passthrough``）调用前 ``try_consume_proposer_call()``；
  失败抛 ``OfflineProposerError``，由 ``call`` 统一映射为上游
  ``ProposerError``——与超时/失败的现有口径一致。
- 墙钟：``expired()`` 由 task_stream 在每题开始前、runner 在递归调用
  前检查；过期后不再开启新题/新一轮递归。上游 ``recursion`` 单次调用
  内部的 stage 边界不在本地控制面内，stage 内的消耗由前两类计数
  上限硬约束（每次 stage rollout / propose 都经过 consume 点）。

默认值集中在本文件：CLI 旗标缺省取这里。一题 k=1 序贯链的量级约为
个位数 rollout（1 base＋各 stage 候选）与个位数 proposer 调用，
200/200 给多题串跑留足余量，又能拦住失控的重复跑；墙钟缺省不设，
须显式 ``--deadline-seconds`` 开启。
"""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

DEFAULT_MAX_ROLLOUTS = 200
DEFAULT_MAX_PROPOSER_CALLS = 200
DEFAULT_DEADLINE_SECONDS: float | None = None

# 全局预算耗尽时 status.json 的 error_code。与 run_chat 自身的
# AGENT_BUDGET_EXCEEDED（单轮 RunBudget）区分：这是整轮实验的上限。
BUDGET_ERROR_CODE = "BUDGET_EXCEEDED"

# 墙钟截止耗尽专用的 error_code（#275 L-27）：与计数耗尽共用
# BUDGET_EXCEEDED 时，逐 run 的 status.json 事后归因分不清「没额度」
# 与「没时间」；adapter 在 try_consume_rollout 失败且
# exhausted_reason()=="deadline" 时落此码。计数耗尽仍落 BUDGET_EXCEEDED。
# status.json 的 error_code 是自由字符串（read_run_status 不做枚举
# 校验，delivered/score 只看 ok），与既有字面量同为大写蛇形，无约束冲突。
DEADLINE_ERROR_CODE = "DEADLINE_EXCEEDED"


class OptimizationBudgetExhausted(RuntimeError):
    """新工作开启前预算已耗尽/过期；``reason`` 取 exhausted_reason() 值。"""

    def __init__(self, reason: str) -> None:
        super().__init__(f"optimization budget exhausted: {reason}")
        self.reason = reason


@dataclass
class OptimizationBudget:
    """一轮离线实验共享的硬上限；任一维度为 None 表示该维度不限。"""

    max_rollouts: int | None = DEFAULT_MAX_ROLLOUTS
    max_proposer_calls: int | None = DEFAULT_MAX_PROPOSER_CALLS
    deadline_seconds: float | None = DEFAULT_DEADLINE_SECONDS
    used_rollouts: int = 0
    used_proposer_calls: int = 0
    _clock: Callable[[], float] = field(
        default=time.monotonic, repr=False, compare=False
    )
    _end_at: float | None = field(default=None, repr=False, compare=False)

    def __post_init__(self) -> None:
        if self.max_rollouts is not None and self.max_rollouts < 0:
            raise ValueError(f"max_rollouts must be >= 0, got {self.max_rollouts!r}")
        if self.max_proposer_calls is not None and self.max_proposer_calls < 0:
            raise ValueError(
                f"max_proposer_calls must be >= 0, got {self.max_proposer_calls!r}"
            )
        if self.deadline_seconds is not None:
            # 非有限值（nan/inf）拒绝（#275 L-20）：nan 的 ``< 0`` 比较恒
            # False 会穿过旧校验，_end_at 变 nan 后 expired() 恒 False，
            # 「设了截止」静默变「永不截止」；inf 则让 remaining 无意义。
            if not math.isfinite(self.deadline_seconds):
                raise ValueError(
                    f"deadline_seconds must be finite, got {self.deadline_seconds!r}"
                )
            if self.deadline_seconds < 0:
                raise ValueError(
                    f"deadline_seconds must be >= 0, got {self.deadline_seconds!r}"
                )
            self._end_at = self._clock() + float(self.deadline_seconds)

    def expired(self) -> bool:
        """墙钟截止已过（未设截止时恒 False）。"""
        return self._end_at is not None and self._clock() >= self._end_at

    def exhausted_reason(self) -> str | None:
        """首个耗尽维度："deadline" / "rollouts" / "proposer_calls"；未耗尽 None。"""
        if self.expired():
            return "deadline"
        if self.max_rollouts is not None and self.used_rollouts >= self.max_rollouts:
            return "rollouts"
        if (
            self.max_proposer_calls is not None
            and self.used_proposer_calls >= self.max_proposer_calls
        ):
            return "proposer_calls"
        return None

    def raise_if_exhausted(self) -> None:
        """新工作开启前的守门：已耗尽则抛 OptimizationBudgetExhausted。"""
        reason = self.exhausted_reason()
        if reason is not None:
            raise OptimizationBudgetExhausted(reason)

    def try_consume_rollout(self) -> bool:
        """预占一次 rollout；成功 True 并计数，耗尽/过期 False 且不计数。"""
        if self.expired():
            return False
        if self.max_rollouts is not None and self.used_rollouts >= self.max_rollouts:
            return False
        self.used_rollouts += 1
        return True

    def try_consume_proposer_call(self) -> bool:
        """预占一次 proposer 模型调用；语义同 try_consume_rollout。"""
        if self.expired():
            return False
        if (
            self.max_proposer_calls is not None
            and self.used_proposer_calls >= self.max_proposer_calls
        ):
            return False
        self.used_proposer_calls += 1
        return True

    def snapshot(self) -> dict[str, Any]:
        """JSON 友好的状态快照，进 OfflineSequentialReport.budget。"""
        remaining: float | None = None
        if self._end_at is not None:
            remaining = max(0.0, self._end_at - self._clock())
        return {
            "max_rollouts": self.max_rollouts,
            "used_rollouts": self.used_rollouts,
            "max_proposer_calls": self.max_proposer_calls,
            "used_proposer_calls": self.used_proposer_calls,
            "deadline_seconds": self.deadline_seconds,
            "remaining_seconds": remaining,
            "expired": self.expired(),
            "exhausted_reason": self.exhausted_reason(),
        }
