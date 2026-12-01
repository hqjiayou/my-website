"""§22.4 T1：运行预算 / 工具超时 / 用量回传。"""

import asyncio

from conftest import TOKEN_HEADER, make_settings
from fastapi.testclient import TestClient
from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart, ToolCallPart
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, FunctionModel
from pydantic_ai.models.test import TestModel
from pydantic_ai.toolsets.function import FunctionToolset
from pydantic_ai.usage import UsageLimits

from agent_services.agent.model_factory import ModelHandle
from agent_services.agent.runtime import (
    BUDGET_EXCEEDED,
    ChatBlocked,
    ChatReply,
    RunBudget,
    run_budget_from_settings,
    run_chat,
    trim_history,
)
from agent_services.agent.stream_runtime import stream_chat_events
from agent_services.app import create_app
from agent_services.config import Settings
from agent_services.schemas.chat import ChatHistoryMessage
from agent_services.schemas.stream import AgentStreamEventType


def _h(role: str, content: str) -> ChatHistoryMessage:
    return ChatHistoryMessage(role=role, content=content)


def test_trim_history_keeps_newest_within_budget_and_starts_with_user() -> None:
    history = [_h("USER", "a" * 10), _h("ASSISTANT", "b" * 10), _h("USER", "c" * 10), _h("ASSISTANT", "d" * 10)]
    # 预算 25 → 只容得下最近 2 条（c, d），恰好 USER 开头
    assert [m.content[0] for m in trim_history(history, 25)] == ["c", "d"]
    # 预算 35 → 容得下 b, c, d，但 b 为 ASSISTANT 开头 → 被丢弃
    assert [m.content[0] for m in trim_history(history, 35)] == ["c", "d"]
    assert trim_history(history, None) == history
    assert trim_history(history, 5) == []
    assert trim_history(None, 100) == []


async def test_over_budget_history_puts_dropped_prefix_summary_in_system_prompt(tmp_path) -> None:
    from agent_services.agent.harness import assemble_harness
    from agent_services.agent.runtime import summary_for_dropped

    history = [
        _h("USER", "early fact"),
        _h("ASSISTANT", "b" * 10),
        _h("USER", "c" * 10),
        _h("ASSISTANT", "d" * 10),
    ]
    seen: list[list[str]] = []

    async def summarize(dropped: list[ChatHistoryMessage]) -> str:
        seen.append([item.content for item in dropped])
        return "EARLIER SUMMARY"

    summary = await summary_for_dropped(history, 25, summarize)
    assert seen == [["early fact", "b" * 10]]
    assert summary == "EARLIER SUMMARY"

    harness = assemble_harness(
        agent_id="1",
        message="now",
        history=history,
        budget=RunBudget(history_max_chars=25),
        history_summary=summary,
        harness_dir=str(tmp_path),
    )
    assert "EARLIER SUMMARY" in harness.system_prompt
    assert list(harness.memory) == trim_history(history, 25)
    assert harness.memory[0].role == "USER"

    seen.clear()
    assert await summary_for_dropped(history, None, summarize) is None
    assert await summary_for_dropped(history, 1000, summarize) is None
    assert seen == []


async def test_history_summary_failure_does_not_block_chat(tmp_path, monkeypatch) -> None:
    history = [_h("USER", "DROP-ME"), _h("USER", "KEEP-ME")]

    async def boom(_model, _dropped, **_kwargs) -> str:
        raise RuntimeError("summary down")

    async def blank(_model, _dropped, **_kwargs) -> str:
        return ""

    for summarizer in (boom, blank):
        monkeypatch.setattr(
            "agent_services.agent.runtime.summarize_dropped_history",
            summarizer,
        )
        seen: list[str] = []

        def capture(messages: list, _info) -> ModelResponse:
            seen.append(repr(messages))
            return ModelResponse(parts=[TextPart("chat-ok")])

        outcome = await run_chat(
            FunctionModel(capture),
            agent_id="1",
            message="now",
            history=history,
            budget=RunBudget(history_max_chars=7),
            harness_dir=str(tmp_path),
        )
        assert isinstance(outcome, ChatReply)
        assert not isinstance(outcome, ChatBlocked)
        assert outcome.reply == "chat-ok"
        blob = "\n".join(seen)
        assert "# Earlier conversation" not in blob
        assert "KEEP-ME" in blob


async def test_history_summary_does_not_rewrite_history_or_reply(tmp_path, monkeypatch) -> None:
    history = [_h("USER", "DROP-ME"), _h("USER", "KEEP-ME")]
    before = [(item.role, item.content) for item in history]

    async def summarize(_model, _dropped, **_kwargs) -> str:
        return "EARLIER SUMMARY"

    monkeypatch.setattr("agent_services.agent.runtime.summarize_dropped_history", summarize)

    def capture(_messages, _info) -> ModelResponse:
        return ModelResponse(parts=[TextPart("chat-ok")])

    outcome = await run_chat(
        FunctionModel(capture),
        agent_id="1",
        message="now",
        history=history,
        budget=RunBudget(history_max_chars=7),
        harness_dir=str(tmp_path),
    )
    assert [(item.role, item.content) for item in history] == before
    assert isinstance(outcome, ChatReply)
    assert outcome.reply == "chat-ok"
    assert outcome.reply != "EARLIER SUMMARY"


def _ping_toolset() -> FunctionToolset:
    toolset = FunctionToolset()

    @toolset.tool_plain
    def ping() -> str:
        """Return pong."""
        return "pong"

    return toolset


def _looping_model() -> FunctionModel:
    """永远继续调工具：模拟失控循环。"""

    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[ToolCallPart(tool_name="ping", args={})])

    return FunctionModel(respond)


async def test_request_limit_exceeded_is_budget_error_not_dependency_error() -> None:
    outcome = await run_chat(
        _looping_model(),
        agent_id="1",
        message="loop",
        toolsets=[_ping_toolset()],
        budget=RunBudget(usage_limits=UsageLimits(request_limit=3)),
    )
    assert isinstance(outcome, ChatBlocked)
    assert outcome.error_code == BUDGET_EXCEEDED


async def test_stream_budget_exceeded_emits_error_without_done() -> None:
    async def stream_fn(_messages: list[ModelMessage], _info: AgentInfo):
        yield {0: DeltaToolCall(name="ping", json_args="{}")}

    events = [
        event
        async for event in stream_chat_events(
            FunctionModel(stream_function=stream_fn),
            agent_id="1",
            message="loop",
            toolsets=[_ping_toolset()],
            budget=RunBudget(usage_limits=UsageLimits(request_limit=2)),
        )
    ]
    types = [e.type for e in events]
    assert AgentStreamEventType.DONE not in types
    error = next(e for e in events if e.type == AgentStreamEventType.ERROR)
    assert error.data["errorCode"] == BUDGET_EXCEEDED


async def test_reply_carries_usage() -> None:
    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[TextPart("hi")])

    outcome = await run_chat(FunctionModel(respond), agent_id="1", message="hello")
    assert isinstance(outcome, ChatReply)
    assert outcome.usage["requests"] == 1
    assert set(outcome.usage) == {"requests", "toolCalls", "inputTokens", "outputTokens"}


def _ping_then_answer(messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
    if len(messages) == 1:
        return ModelResponse(parts=[ToolCallPart(tool_name="ping", args={})])
    return ModelResponse(parts=[TextPart("done")])


async def test_sync_reply_carries_tool_trace_without_content() -> None:
    outcome = await run_chat(
        FunctionModel(_ping_then_answer), agent_id="1", message="go", toolsets=[_ping_toolset()]
    )
    assert isinstance(outcome, ChatReply)
    assert outcome.tools == [{"name": "ping", "ok": True}]


async def test_stream_done_carries_tool_trace() -> None:
    async def stream_fn(messages: list[ModelMessage], _info: AgentInfo):
        if len(messages) == 1:
            yield {0: DeltaToolCall(name="ping", json_args="{}")}
            return
        yield "done"

    events = [
        event
        async for event in stream_chat_events(
            FunctionModel(stream_function=stream_fn),
            agent_id="1",
            message="go",
            toolsets=[_ping_toolset()],
        )
    ]
    done = next(e for e in events if e.type == AgentStreamEventType.DONE)
    assert done.data["tools"] == [{"name": "ping", "ok": True}]
    assert done.data["usage"]["requests"] == 2


async def test_slow_tool_times_out_and_reports_failed_tool_result() -> None:
    toolset = FunctionToolset()

    @toolset.tool_plain
    async def slow() -> str:
        """Sleep longer than the timeout."""
        await asyncio.sleep(2)
        return "late"

    async def stream_fn(messages: list[ModelMessage], _info: AgentInfo):
        # 工具说明现在会进入系统提示，文档里的 “timeout” 不能当成已经超时。
        if not any("Tool timed out after" in repr(m) for m in messages):
            yield {0: DeltaToolCall(name="slow", json_args="{}")}
            return
        yield "gave up"

    events = [
        event
        async for event in stream_chat_events(
            FunctionModel(stream_function=stream_fn),
            agent_id="1",
            message="slow",
            toolsets=[toolset],
            budget=RunBudget(usage_limits=UsageLimits(request_limit=5), tool_timeout_seconds=0.1),
        )
    ]
    result = next(e for e in events if e.type == AgentStreamEventType.TOOL_RESULT)
    assert result.data["ok"] is False


def test_default_run_budget_matches_calibrated_limits(monkeypatch) -> None:
    """#183 复测发现 #1：默认预算按集合级任务校准——requests 20 / tool calls 50 / tokens 不限。

    屏蔽进程 env 与 .env 文件，只钉 Field 默认值本身。
    """
    for name in ("AGENT_MAX_REQUESTS", "AGENT_MAX_TOOL_CALLS", "AGENT_MAX_TOTAL_TOKENS"):
        monkeypatch.delenv(name, raising=False)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.agent_max_requests == 20
    assert settings.agent_max_tool_calls == 50
    assert settings.agent_max_total_tokens == 0
    limits = run_budget_from_settings(settings).usage_limits
    assert limits is not None
    assert limits.request_limit == 20
    assert limits.tool_calls_limit == 50
    assert limits.total_tokens_limit is None


def test_chat_endpoint_maps_budget_to_422_flat_body() -> None:
    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[ToolCallPart(tool_name="list_todos", args={})])

    looping = ModelHandle(model=FunctionModel(respond), spec="test:loop", blocked_reason=None)
    app = create_app(make_settings(agent_max_requests=2), model_handle=looping)
    response = TestClient(app).post(
        "/internal/v1/chat", headers=TOKEN_HEADER, json={"agentId": "1", "message": "loop"}
    )
    assert response.status_code == 422
    body = response.json()
    assert body == {"ok": False, "errorCode": BUDGET_EXCEEDED, "message": body["message"]}


def test_chat_endpoint_returns_usage() -> None:
    ok_handle = ModelHandle(model=TestModel(custom_output_text="ok"), spec="test", blocked_reason=None)
    ok_app = create_app(make_settings(agent_enable_todo_tools=False), model_handle=ok_handle)
    data = TestClient(ok_app).post(
        "/internal/v1/chat", headers=TOKEN_HEADER, json={"agentId": "1", "message": "hi"}
    ).json()["data"]
    assert data["usage"]["requests"] >= 1
