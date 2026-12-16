"""单轮 Agent run 的 Trace / Span 契约（生产 schemaVersion=2；读侧兼容 1）。

粒度 = 一次 stream/chat 执行（ADMIN_PREVIEW 为首要消费者；PORTAL 预留）。
DONE 携带整棵 trace；不引入 SPAN_* 流式事件。
schemaVersion=2（V4 FE-3b）生产节点：AGENT 根 + 真实发生的 TOOL + 真实计时的 MODEL（每次模型请求一个，
时钟来自 TimedModel 对实际请求的观测）；仍禁止 PREPARE 等无证据节点。
schemaVersion=1 为旧形状（仅 AGENT + TOOL），读侧继续接受。
input/output 默认 null；仅 ADMIN_PREVIEW 的 TOOL 节点可带摘录（BE-1d），MODEL 恒 null。Python 不落库（ADR-0005）。
"""

from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, Field, model_serializer


class TraceSource(StrEnum):
    ADMIN_PREVIEW = "ADMIN_PREVIEW"
    PORTAL = "PORTAL"


class TraceStatus(StrEnum):
    RUNNING = "running"
    COMPLETED = "completed"
    ERROR = "error"
    CANCELLED = "cancelled"
    INTERRUPTED = "interrupted"


class SpanKind(StrEnum):
    """AGENT / TOOL / MODEL（MODEL 自 schemaVersion=2）。其余 kind 未实现，不得出现在 DONE.trace。"""

    AGENT = "AGENT"
    TOOL = "TOOL"
    MODEL = "MODEL"


class SpanStatus(StrEnum):
    RUNNING = "running"
    OK = "ok"
    ERROR = "error"


class TraceSummary(BaseModel):
    """与现 AgentRunMeta / DONE 扁平字段对齐的摘要（兼容 Inspector）。"""

    usage: dict[str, int] | None = None
    tools: list[dict[str, Any]] | None = None
    model: str | None = None
    skills_applied: list[str] | None = Field(default=None, alias="skillsApplied")

    model_config = {"populate_by_name": True}

    @model_serializer(mode="wrap")
    def _drop_nulls(self, handler):  # type: ignore[no-untyped-def]
        data = handler(self)
        if isinstance(data, dict):
            return {key: value for key, value in data.items() if value is not None}
        return data


class Span(BaseModel):
    span_id: str = Field(alias="spanId")
    parent_span_id: str | None = Field(alias="parentSpanId")
    kind: SpanKind
    name: str
    status: SpanStatus
    started_at: str | None = Field(default=None, alias="startedAt")
    ended_at: str | None = Field(default=None, alias="endedAt")
    duration_ms: int | None = Field(default=None, alias="durationMs")
    attributes: dict[str, Any] = Field(default_factory=dict)
    # 第一刀恒 null；形状预留，禁止灌假 I/O。
    input: Any = None
    output: Any = None

    model_config = {"populate_by_name": True}


class Trace(BaseModel):
    trace_id: str = Field(alias="traceId")
    schema_version: Literal[1, 2] = Field(default=2, alias="schemaVersion")
    source: TraceSource
    conversation_id: str | None = Field(default=None, alias="conversationId")
    assistant_message_id: str | None = Field(default=None, alias="assistantMessageId")
    status: TraceStatus
    started_at: str = Field(alias="startedAt")
    ended_at: str | None = Field(default=None, alias="endedAt")
    duration_ms: int | None = Field(default=None, alias="durationMs")
    root_span_id: str = Field(alias="rootSpanId")
    spans: list[Span] = Field(default_factory=list)
    summary: TraceSummary | None = None

    model_config = {"populate_by_name": True}

    def to_api(self) -> dict[str, Any]:
        """DONE/ERROR 载荷用：保留 input/output=null，去掉其它无证据的 null 时钟字段。"""
        payload = self.model_dump(by_alias=True)
        if payload.get("summary") is None:
            payload.pop("summary", None)
        if payload.get("conversationId") is None:
            payload.pop("conversationId", None)
        if payload.get("assistantMessageId") is None:
            payload.pop("assistantMessageId", None)
        if payload.get("endedAt") is None:
            payload.pop("endedAt", None)
        if payload.get("durationMs") is None:
            payload.pop("durationMs", None)
        cleaned_spans: list[dict[str, Any]] = []
        for span in payload.get("spans", []):
            item = dict(span)
            if item.get("endedAt") is None:
                item.pop("endedAt", None)
            if item.get("durationMs") is None:
                item.pop("durationMs", None)
            if not item.get("attributes"):
                item["attributes"] = {}
            # input/output 恒写出键：无摘录为 null；有则为脱敏+截断文本（BE-1d）
            item.setdefault("input", None)
            item.setdefault("output", None)
            cleaned_spans.append(item)
        payload["spans"] = cleaned_spans
        return payload
