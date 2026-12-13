"""应用层 SSE 事件契约（AgentStreamEvent）。

禁止透传 Pydantic AI 原始 stream event；Java/前端只认识本模块定义的事件类型。

DONE.data 可含 `trace`（schemaVersion=1）：单轮 AGENT 根 + 真实 TOOL spans；
无 SPAN_* 流式事件。ERROR 失败终态可带 `status=error` 的同形 trace（ADR-0004）。
形状见 `schemas.trace`。Java 持久化待下一刀。
"""

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class AgentStreamEventType(StrEnum):
    START = "START"
    TEXT_DELTA = "TEXT_DELTA"
    THINKING = "THINKING"
    TOOL_START = "TOOL_START"
    TOOL_RESULT = "TOOL_RESULT"
    # 回复内卡片（Issue #179）：data 即卡片信封 {kind, title?, payload}，仅 preview 上下文产出。
    VISUALIZATION = "VISUALIZATION"
    DONE = "DONE"
    ERROR = "ERROR"


class AgentStreamEvent(BaseModel):
    type: AgentStreamEventType
    data: dict[str, Any] = Field(default_factory=dict)

    def to_sse(self) -> str:
        import json

        return f"event: {self.type.value}\ndata: {json.dumps(self.data, ensure_ascii=False)}\n\n"
