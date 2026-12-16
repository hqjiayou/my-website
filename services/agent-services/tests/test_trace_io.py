"""V4 BE-1d：TOOL span I/O 摘录——只在 ADMIN_PREVIEW 采集、先脱敏、超限截断带标记。"""

from collections.abc import AsyncIterator

from pydantic_ai.messages import ModelMessage, ToolReturnPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel
from pydantic_ai.toolsets.function import FunctionToolset

from agent_services.agent.run_trace import RunTraceRecorder
from agent_services.agent.stream_runtime import stream_chat_events
from agent_services.agent.trace_io import REDACTED, TRUNCATION_MARKER, excerpt
from agent_services.schemas.stream import AgentStreamEvent, AgentStreamEventType
from agent_services.schemas.trace import SpanKind, TraceSource, TraceStatus


def test_excerpt_redacts_sensitive_keys_recursively() -> None:
    text, truncated = excerpt(
        {"q": "hi", "apiKey": "sk-1", "nested": {"Authorization": "Bearer x", "ok": 1}},
        2000,
    )
    assert truncated is False
    assert text is not None
    assert "sk-1" not in text
    assert "Bearer x" not in text
    assert text.count(REDACTED) == 2
    assert '"q": "hi"' in text


def test_excerpt_parses_json_string_args_before_redacting() -> None:
    text, _ = excerpt('{"password": "p@ss", "city": "Tokyo"}', 2000)
    assert text is not None
    assert "p@ss" not in text
    assert "Tokyo" in text


def test_excerpt_truncates_with_marker() -> None:
    text, truncated = excerpt("x" * 50, 10)
    assert truncated is True
    assert text == "x" * 10 + TRUNCATION_MARKER


def test_excerpt_disabled_or_empty_is_none() -> None:
    assert excerpt("abc", 0) == (None, False)
    assert excerpt(None, 100) == (None, False)
    assert excerpt("   ", 100) == (None, False)


def test_recorder_without_limit_keeps_io_null() -> None:
    recorder = RunTraceRecorder(source=TraceSource.PORTAL)
    recorder.on_tool_start(tool_call_id="c1", tool_name="ping", args={"a": 1})
    recorder.on_tool_result(tool_call_id="c1", tool_name="ping", ok=True, content="pong")
    trace = recorder.finish(TraceStatus.COMPLETED).to_api()
    tool = trace["spans"][1]
    assert tool["input"] is None
    assert tool["output"] is None
    assert "ioTruncated" not in tool["attributes"]


def test_recorder_omits_knowledge_output_but_keeps_input() -> None:
    recorder = RunTraceRecorder(source=TraceSource.ADMIN_PREVIEW, io_max_chars=100)
    recorder.on_tool_start(tool_call_id="c1", tool_name="search", args={"query": "price"})
    recorder.on_tool_result(
        tool_call_id="c1", tool_name="search", ok=True, content="secret doc body", omit_output=True
    )
    trace = recorder.finish(TraceStatus.COMPLETED).to_api()
    tool = trace["spans"][1]
    assert tool["input"] == '{"query": "price"}'
    assert tool["output"] is None
    assert tool["attributes"]["outputOmitted"] is True


def _echo_toolset() -> FunctionToolset:
    toolset = FunctionToolset()

    @toolset.tool_plain
    def echo(text: str, api_key: str = "") -> str:
        """Echo fixture."""
        return "echo:" + text * 20

    return toolset


def _has_tool_return(messages: list[ModelMessage]) -> bool:
    return any(
        isinstance(part, ToolReturnPart)
        for message in messages
        for part in getattr(message, "parts", [])
    )


async def _run(source: TraceSource, limit: int) -> list[AgentStreamEvent]:
    async def stream_fn(messages: list[ModelMessage], _info: AgentInfo) -> AsyncIterator[object]:
        if _has_tool_return(messages):
            yield "done"
            return
        yield {
            0: DeltaToolCall(
                name="echo", json_args='{"text": "abcdef", "api_key": "sk-live-123"}'
            )
        }

    return [
        event
        async for event in stream_chat_events(
            FunctionModel(stream_function=stream_fn),  # type: ignore[arg-type]
            agent_id="1",
            message="go",
            toolsets=[_echo_toolset()],
            trace_source=source,
            trace_io_max_chars=limit,
        )
    ]


def _tool_span(events: list[AgentStreamEvent]) -> dict[str, object]:
    done = events[-1]
    assert done.type == AgentStreamEventType.DONE
    spans = done.data["trace"]["spans"]  # type: ignore[index]
    return next(s for s in spans if s["kind"] == SpanKind.TOOL.value)


async def test_preview_trace_captures_redacted_truncated_tool_io() -> None:
    span = _tool_span(await _run(TraceSource.ADMIN_PREVIEW, 60))
    tool_input = span["input"]
    tool_output = span["output"]
    assert isinstance(tool_input, str)
    assert "abcdef" in tool_input
    assert "sk-live-123" not in tool_input
    assert REDACTED in tool_input
    assert isinstance(tool_output, str)
    assert tool_output.startswith("echo:abcdef")
    assert tool_output.endswith(TRUNCATION_MARKER)
    assert len(tool_output) == 60 + len(TRUNCATION_MARKER)
    assert span["attributes"]["ioTruncated"] is True  # type: ignore[index]


async def test_portal_trace_never_captures_tool_io() -> None:
    span = _tool_span(await _run(TraceSource.PORTAL, 2000))
    assert span["input"] is None
    assert span["output"] is None
