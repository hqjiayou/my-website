"""单轮执行 Trace 组装（schemaVersion=2）：AGENT 根 + 真实 TOOL（对齐 SSE toolCallId）+ 真实计时的 MODEL。"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from agent_services.agent.trace_io import excerpt
from agent_services.schemas.trace import (
    Span,
    SpanKind,
    SpanStatus,
    Trace,
    TraceSource,
    TraceStatus,
    TraceSummary,
)

_AGENT_SPAN_NAME = "Agent execution"
_MODEL_SPAN_NAME = "Model call"
TRACE_SCHEMA_VERSION = 2


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _iso(value: datetime) -> str:
    return value.isoformat().replace("+00:00", "Z")


def _duration_ms(started: datetime, ended: datetime) -> int:
    return max(0, int((ended - started).total_seconds() * 1000))


def _new_id() -> str:
    """UUIDv7（RFC 9562）：优先 stdlib；3.13 镜像可能尚无 uuid7 时本地拼装。"""
    gen = getattr(uuid, "uuid7", None)
    if callable(gen):
        return str(gen())
    # 48-bit unix ms + ver/var + 74-bit random（足够作本轮稳定 ID）
    ms = int(_utc_now().timestamp() * 1000) & ((1 << 48) - 1)
    rand_a = uuid.uuid4().int & ((1 << 12) - 1)
    rand_b = uuid.uuid4().int & ((1 << 62) - 1)
    value = (ms << 80) | (0x7 << 76) | (rand_a << 64) | (0b10 << 62) | rand_b
    return str(uuid.UUID(int=value))


@dataclass
class RunTraceRecorder:
    """在一轮 stream 内累积真实 spans；结束时产出 schemaVersion=1 Trace。"""

    source: TraceSource
    conversation_id: str | None = None
    trace_id: str = field(default_factory=_new_id)
    root_span_id: str = field(default_factory=_new_id)
    _started_at: datetime = field(default_factory=_utc_now)
    _root: Span = field(init=False)
    _tools: dict[str, Span] = field(default_factory=dict)
    _tool_order: list[str] = field(default_factory=list)
    _models: dict[str, Span] = field(default_factory=dict)
    # 子节点按真实开始顺序排列：("tool", toolCallId) / ("model", key)
    _child_order: list[tuple[str, str]] = field(default_factory=list)
    _snapshot: Trace | None = None
    # TOOL span I/O 摘录上限（字符）；0 = 不采集（Portal 恒为 0，见 BE-1d）。
    io_max_chars: int = 0

    def __post_init__(self) -> None:
        self._root = Span(
            spanId=self.root_span_id,
            parentSpanId=None,
            kind=SpanKind.AGENT,
            name=_AGENT_SPAN_NAME,
            status=SpanStatus.RUNNING,
            startedAt=_iso(self._started_at),
            input=None,
            output=None,
        )

    def on_tool_start(
        self, *, tool_call_id: str, tool_name: str, args: object = None
    ) -> None:
        if self._snapshot is not None or not tool_call_id:
            return
        if tool_call_id in self._tools:
            return
        now = _utc_now()
        attrs: dict[str, Any] = {"toolCallId": tool_call_id}
        tool_input, truncated = excerpt(args, self.io_max_chars)
        if truncated:
            attrs["ioTruncated"] = True
        span = Span(
            spanId=_new_id(),
            parentSpanId=self.root_span_id,
            kind=SpanKind.TOOL,
            name=tool_name or "tool",
            status=SpanStatus.RUNNING,
            startedAt=_iso(now),
            attributes=attrs,
            input=tool_input,
            output=None,
        )
        self._tools[tool_call_id] = span
        self._tool_order.append(tool_call_id)
        self._child_order.append(("tool", tool_call_id))

    def on_tool_result(
        self,
        *,
        tool_call_id: str,
        tool_name: str,
        ok: bool,
        content: object = None,
        omit_output: bool = False,
    ) -> None:
        if self._snapshot is not None or not tool_call_id:
            return
        now = _utc_now()
        existing = self._tools.get(tool_call_id)
        if existing is None:
            # 未见 TOOL_START 仍有 RESULT：诚实记一次，startedAt≈endedAt。
            self.on_tool_start(tool_call_id=tool_call_id, tool_name=tool_name)
            existing = self._tools[tool_call_id]
        started = (
            datetime.fromisoformat(existing.started_at.replace("Z", "+00:00"))
            if existing.started_at
            else now
        )
        attrs = dict(existing.attributes)
        attrs["toolCallId"] = tool_call_id
        attrs["ok"] = ok
        tool_output: str | None = None
        if omit_output and self.io_max_chars > 0:
            # 知识检索正文不落 trace（引用另走 citations / searches），只标记省略。
            attrs["outputOmitted"] = True
        else:
            tool_output, truncated = excerpt(content, self.io_max_chars)
            if truncated:
                attrs["ioTruncated"] = True
        self._tools[tool_call_id] = Span(
            spanId=existing.span_id,
            parentSpanId=existing.parent_span_id,
            kind=SpanKind.TOOL,
            name=tool_name or existing.name,
            status=SpanStatus.OK if ok else SpanStatus.ERROR,
            startedAt=existing.started_at,
            endedAt=_iso(now),
            durationMs=_duration_ms(started, now),
            attributes=attrs,
            input=existing.input,
            output=tool_output,
        )

    def on_model_start(self) -> str | None:
        """一次真实模型请求开始；返回句柄供 on_model_end 收尾。已 finish 后返回 None。"""
        if self._snapshot is not None:
            return None
        index = len(self._models) + 1
        key = f"model-{index}"
        self._models[key] = Span(
            spanId=_new_id(),
            parentSpanId=self.root_span_id,
            kind=SpanKind.MODEL,
            name=_MODEL_SPAN_NAME,
            status=SpanStatus.RUNNING,
            startedAt=_iso(_utc_now()),
            attributes={"requestIndex": index},
            input=None,
            output=None,
        )
        self._child_order.append(("model", key))
        return key

    def on_model_end(
        self,
        key: str | None,
        *,
        ok: bool,
        model_name: str | None = None,
        input_tokens: int | None = None,
        output_tokens: int | None = None,
    ) -> None:
        if key is None or self._snapshot is not None:
            return
        existing = self._models.get(key)
        if existing is None or existing.status != SpanStatus.RUNNING:
            return
        now = _utc_now()
        started = (
            datetime.fromisoformat(existing.started_at.replace("Z", "+00:00"))
            if existing.started_at
            else now
        )
        attrs = dict(existing.attributes)
        if model_name:
            attrs["model"] = model_name
        # 只写该次响应真实带回的 token；缺省不补 0。
        if isinstance(input_tokens, int) and input_tokens > 0:
            attrs["inputTokens"] = input_tokens
        if isinstance(output_tokens, int) and output_tokens > 0:
            attrs["outputTokens"] = output_tokens
        self._models[key] = Span(
            spanId=existing.span_id,
            parentSpanId=existing.parent_span_id,
            kind=SpanKind.MODEL,
            name=existing.name,
            status=SpanStatus.OK if ok else SpanStatus.ERROR,
            startedAt=existing.started_at,
            endedAt=_iso(now),
            durationMs=_duration_ms(started, now),
            attributes=attrs,
            input=None,
            output=None,
        )

    def finish(
        self,
        status: TraceStatus,
        *,
        summary: TraceSummary | None = None,
    ) -> Trace:
        """结束本轮；幂等：再次调用返回首次快照。"""
        if self._snapshot is not None:
            return self._snapshot
        ended = _utc_now()
        self._root = Span(
            spanId=self._root.span_id,
            parentSpanId=None,
            kind=SpanKind.AGENT,
            name=self._root.name,
            status=_map_root_status(status),
            startedAt=self._root.started_at,
            endedAt=_iso(ended),
            durationMs=_duration_ms(self._started_at, ended),
            attributes={},
            input=None,
            output=None,
        )
        spans: list[Span] = [self._root]
        for kind, key in self._child_order:
            spans.append(self._tools[key] if kind == "tool" else self._models[key])
        self._snapshot = Trace(
            traceId=self.trace_id,
            schemaVersion=TRACE_SCHEMA_VERSION,
            source=self.source,
            conversationId=self.conversation_id,
            assistantMessageId=None,
            status=status,
            startedAt=_iso(self._started_at),
            endedAt=_iso(ended),
            durationMs=_duration_ms(self._started_at, ended),
            rootSpanId=self.root_span_id,
            spans=spans,
            summary=summary,
        )
        return self._snapshot


def _map_root_status(status: TraceStatus) -> SpanStatus:
    if status == TraceStatus.COMPLETED:
        return SpanStatus.OK
    if status in (TraceStatus.ERROR, TraceStatus.CANCELLED, TraceStatus.INTERRUPTED):
        return SpanStatus.ERROR
    return SpanStatus.RUNNING


def build_done_summary(
    *,
    usage: dict[str, int] | None,
    tools: list[dict[str, Any]] | None,
    model: str | None,
    skills_applied: list[str] | None,
) -> TraceSummary | None:
    if not usage and not tools and not model and not skills_applied:
        return None
    return TraceSummary(
        usage=usage,
        tools=list(tools) if tools else None,
        model=model,
        skillsApplied=list(skills_applied) if skills_applied else None,
    )
