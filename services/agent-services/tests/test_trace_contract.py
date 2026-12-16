"""Trace 契约（schemaVersion=2）：DONE.trace 真实 spans；ADR-0004 诚实失败。

T1 带工具：≥1 TOOL 且 toolCallId 对齐 TOOL_* 事件。
T2 无工具：无假 TOOL；MODEL 节点只来自真实模型请求（V4 FE-3b）。
T7 无 Provider：503/ERROR，不得 completed + 假满树。
另：禁止出现未实现的 PREPARE 等 kind。
"""

from collections.abc import AsyncIterator

from conftest import TOKEN_HEADER, make_settings
from fastapi.testclient import TestClient
from pydantic_ai.messages import ModelMessage, ToolReturnPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel
from pydantic_ai.models.test import TestModel
from pydantic_ai.toolsets.function import FunctionToolset

from agent_services.agent.model_factory import ModelHandle
from agent_services.agent.stream_runtime import stream_chat_events
from agent_services.app import create_app
from agent_services.schemas.stream import AgentStreamEvent, AgentStreamEventType
from agent_services.schemas.trace import SpanKind, TraceSource, TraceStatus

_ALLOWED_KINDS = {SpanKind.AGENT.value, SpanKind.TOOL.value, SpanKind.MODEL.value}


def _ping_toolset() -> FunctionToolset:
    toolset = FunctionToolset()

    @toolset.tool_plain
    def ping() -> str:
        """No-op tool for contract fixtures."""
        return "pong"

    return toolset


def _has_tool_return(messages: list[ModelMessage]) -> bool:
    return any(
        isinstance(part, ToolReturnPart)
        for message in messages
        for part in getattr(message, "parts", [])
    )


async def _collect(**kwargs: object) -> list[AgentStreamEvent]:
    model = kwargs.pop("model")
    return [
        event
        async for event in stream_chat_events(
            model,  # type: ignore[arg-type]
            agent_id="1",
            message="go",
            **kwargs,  # type: ignore[arg-type]
        )
    ]


def _assert_no_unimplemented_kinds(trace: dict[str, object]) -> None:
    for span in trace["spans"]:  # type: ignore[index]
        assert isinstance(span, dict)
        assert span["kind"] in _ALLOWED_KINDS
        assert span["kind"] not in {"PREPARE", "RETRIEVAL", "ERROR"}
        assert "input" in span and "output" in span
        if span["kind"] in (SpanKind.AGENT.value, SpanKind.MODEL.value):
            # 根节点无 I/O 证据，恒 null。
            assert span["input"] is None
            assert span["output"] is None
        else:
            # TOOL：null 或脱敏+截断后的文本摘录（BE-1d）。
            assert span["input"] is None or isinstance(span["input"], str)
            assert span["output"] is None or isinstance(span["output"], str)


async def test_t1_done_trace_includes_real_tool_span_aligned_to_sse() -> None:
    async def stream_fn(messages: list[ModelMessage], _info: AgentInfo) -> AsyncIterator[object]:
        if _has_tool_return(messages):
            yield "done"
            return
        yield {0: DeltaToolCall(name="ping", json_args="{}")}

    events = await _collect(
        model=FunctionModel(stream_function=stream_fn),
        toolsets=[_ping_toolset()],
        trace_source=TraceSource.ADMIN_PREVIEW,
    )
    types = [event.type for event in events]
    assert AgentStreamEventType.TOOL_START in types
    assert AgentStreamEventType.TOOL_RESULT in types
    assert types[-1] == AgentStreamEventType.DONE

    tool_start = next(e for e in events if e.type == AgentStreamEventType.TOOL_START)
    tool_result = next(e for e in events if e.type == AgentStreamEventType.TOOL_RESULT)
    tool_call_id = tool_start.data["toolCallId"]
    assert tool_call_id
    assert tool_result.data["toolCallId"] == tool_call_id

    done = events[-1]
    trace = done.data["trace"]
    assert isinstance(trace, dict)
    assert trace["schemaVersion"] == 2
    assert trace["source"] == TraceSource.ADMIN_PREVIEW.value
    assert trace["status"] == TraceStatus.COMPLETED.value
    assert trace["traceId"]
    assert trace["rootSpanId"]
    assert trace["startedAt"]
    assert trace.get("endedAt")
    assert isinstance(trace.get("durationMs"), int)

    spans = trace["spans"]
    assert isinstance(spans, list)
    assert spans[0]["kind"] == SpanKind.AGENT.value
    assert spans[0]["spanId"] == trace["rootSpanId"]
    assert spans[0]["parentSpanId"] is None

    tool_spans = [span for span in spans if span["kind"] == SpanKind.TOOL.value]
    assert len(tool_spans) >= 1
    assert tool_spans[0]["attributes"]["toolCallId"] == tool_call_id
    assert tool_spans[0]["name"] == "ping"
    assert tool_spans[0]["parentSpanId"] == trace["rootSpanId"]
    assert tool_spans[0]["attributes"]["ok"] is True

    # FE-3b：一次带工具的 run = 2 次模型请求（调工具 → 拿结果后作答），按真实先后与 TOOL 交错。
    kinds = [span["kind"] for span in spans[1:]]
    assert kinds == [SpanKind.MODEL.value, SpanKind.TOOL.value, SpanKind.MODEL.value]
    model_spans = [span for span in spans if span["kind"] == SpanKind.MODEL.value]
    assert [span["attributes"]["requestIndex"] for span in model_spans] == [1, 2]
    for span in model_spans:
        assert span["parentSpanId"] == trace["rootSpanId"]
        assert span["status"] == "ok"
        assert isinstance(span["durationMs"], int)
        assert span["endedAt"] >= span["startedAt"]
    assert model_spans[0]["endedAt"] <= tool_spans[0]["startedAt"]
    _assert_no_unimplemented_kinds(trace)


async def test_t2_done_trace_without_tools_has_no_fake_tool_span() -> None:
    async def stream_fn(_messages: list[ModelMessage], _info: AgentInfo) -> AsyncIterator[object]:
        yield "plain answer"

    events = await _collect(
        model=FunctionModel(stream_function=stream_fn),
        trace_source=TraceSource.ADMIN_PREVIEW,
    )
    assert events[-1].type == AgentStreamEventType.DONE
    trace = events[-1].data["trace"]
    assert isinstance(trace, dict)
    assert trace["status"] == TraceStatus.COMPLETED.value
    spans = trace["spans"]
    assert isinstance(spans, list)
    # 无工具：AGENT 根 + 恰好一次真实模型请求。
    assert [span["kind"] for span in spans] == [SpanKind.AGENT.value, SpanKind.MODEL.value]
    assert spans[1]["attributes"]["model"] == "function::stream_fn"
    assert all(span["kind"] != SpanKind.TOOL.value for span in spans)
    assert all(span["name"] != "web_search" for span in spans)
    _assert_no_unimplemented_kinds(trace)


def test_t7_no_provider_blocks_without_completed_fake_trace() -> None:
    client = TestClient(create_app(make_settings()))
    response = client.post(
        "/internal/v1/chat/stream",
        headers=TOKEN_HEADER,
        json={"agentId": "1", "message": "hello", "preview": True},
    )
    assert response.status_code == 503
    body = response.json()
    assert body["errorCode"] == "EXTERNAL_DEPENDENCY_BLOCKED"
    assert body.get("providerStatus") == "BLOCKED"
    # 无 SSE DONE：不得 completed + 假满树
    assert "event: DONE" not in response.text
    assert body.get("trace") is None
    if isinstance(body.get("data"), dict):
        assert body["data"].get("trace") is None


async def test_stream_error_trace_is_error_not_completed_fake_tree() -> None:
    """中途失败：ERROR 可带 status=error 的根 span，不得 completed + PREPARE 满树。"""

    async def stream_fn(_messages: list[ModelMessage], _info: AgentInfo) -> AsyncIterator[object]:
        raise RuntimeError("provider blew up")
        yield "unreachable"  # noqa: RET504 — make this an async generator

    events = await _collect(
        model=FunctionModel(stream_function=stream_fn),
        trace_source=TraceSource.ADMIN_PREVIEW,
    )
    assert events[0].type == AgentStreamEventType.START
    error = events[-1]
    assert error.type == AgentStreamEventType.ERROR
    assert error.data["errorCode"] == "EXTERNAL_DEPENDENCY_BLOCKED"
    trace = error.data.get("trace")
    assert isinstance(trace, dict)
    assert trace["status"] == TraceStatus.ERROR.value
    assert trace["status"] != TraceStatus.COMPLETED.value
    spans = trace["spans"]
    assert isinstance(spans, list)
    assert spans[0]["kind"] == SpanKind.AGENT.value
    assert all(span["kind"] != SpanKind.TOOL.value for span in spans)
    # 失败的那次模型请求如实记为 error，不标 ok、不补 token。
    model_spans = [span for span in spans if span["kind"] == SpanKind.MODEL.value]
    assert model_spans and all(span["status"] == "error" for span in model_spans)
    assert all("inputTokens" not in span["attributes"] for span in model_spans)
    _assert_no_unimplemented_kinds(trace)


def test_chat_stream_done_includes_trace_when_live() -> None:
    handle = ModelHandle(
        model=TestModel(custom_output_text="streamed"),
        spec="test:stream",
        blocked_reason=None,
    )
    client = TestClient(create_app(make_settings(), model_handle=handle))
    with client.stream(
        "POST",
        "/internal/v1/chat/stream",
        headers=TOKEN_HEADER,
        json={"agentId": "1", "message": "hello", "preview": True},
    ) as response:
        assert response.status_code == 200
        body = response.read().decode("utf-8")

    assert "event: DONE" in body
    assert '"schemaVersion": 2' in body or '"schemaVersion":2' in body
    assert '"kind": "MODEL"' in body or '"kind":"MODEL"' in body
    assert '"kind": "AGENT"' in body or '"kind":"AGENT"' in body
    assert "PREPARE" not in body
