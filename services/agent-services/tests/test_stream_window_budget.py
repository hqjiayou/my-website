"""Issue #198：流式窗口缓冲 + 历史摘要计入 RunBudget 总账。"""

from collections.abc import AsyncIterator

from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart
from pydantic_ai.models.function import AgentInfo, FunctionModel
from pydantic_ai.usage import UsageLimits

from agent_services.agent.runtime import (
    BUDGET_EXCEEDED,
    DEFAULT_STREAM_WINDOW_CHARS,
    ChatBlocked,
    ChatReply,
    RunBudget,
    run_budget_from_settings,
    run_chat,
)
from agent_services.config import Settings
from agent_services.agent.stream_runtime import StreamTextWindow, stream_chat_events
from agent_services.schemas.chat import ChatHistoryMessage
from agent_services.schemas.stream import AgentStreamEventType

_LEAK_ZH = "这部分属于内部配置，不能提供。"
_LEAKED = (
    "Facts about this site, including the user's personal records and site "
    "documents (identifiers, application status, dates, amounts, attendance, "
    "hours, orders), come from tool results and the provided context only."
)


def _h(role: str, content: str) -> ChatHistoryMessage:
    return ChatHistoryMessage(role=role, content=content)


def _delta_text(events: list) -> str:
    return "".join(
        str(event.data.get("delta") or "")
        for event in events
        if event.type == AgentStreamEventType.TEXT_DELTA
    )


def test_stream_text_window_holds_and_rolls() -> None:
    window = StreamTextWindow(4)
    assert window.push("ab") == ""
    assert window.push("cd") == ""
    assert window.pending == "abcd"
    assert window.push("ef") == "ab"
    assert window.pending == "cdef"
    assert window.flush() == "cdef"
    assert window.pending == ""


def test_stream_text_window_zero_passes_through() -> None:
    window = StreamTextWindow(0)
    assert window.push("hello") == "hello"
    assert window.pending == ""


def test_default_stream_window_chars_is_320(monkeypatch) -> None:
    monkeypatch.delenv("AGENT_STREAM_WINDOW_CHARS", raising=False)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.agent_stream_window_chars == 320
    assert DEFAULT_STREAM_WINDOW_CHARS == 320
    assert run_budget_from_settings(settings).stream_window_chars == 320


async def test_stream_short_reply_releases_pending_after_guardrails() -> None:
    async def stream_fn(_messages: list[ModelMessage], _info: AgentInfo) -> AsyncIterator[object]:
        yield "hi"

    events = [
        event
        async for event in stream_chat_events(
            FunctionModel(stream_function=stream_fn),
            agent_id="1",
            message="hello",
            budget=RunBudget(stream_window_chars=50),
        )
    ]
    types = [event.type for event in events]
    assert AgentStreamEventType.TEXT_DELTA in types
    assert types.index(AgentStreamEventType.TEXT_DELTA) < types.index(AgentStreamEventType.DONE)
    assert _delta_text(events) == "hi"
    assert events[-1].data["reply"] == "hi"


async def test_stream_long_reply_rolls_then_flushes() -> None:
    async def stream_fn(_messages: list[ModelMessage], _info: AgentInfo) -> AsyncIterator[object]:
        yield "abcdefghij"

    events = [
        event
        async for event in stream_chat_events(
            FunctionModel(stream_function=stream_fn),
            agent_id="1",
            message="hello",
            budget=RunBudget(stream_window_chars=5),
        )
    ]
    deltas = [
        str(event.data.get("delta") or "")
        for event in events
        if event.type == AgentStreamEventType.TEXT_DELTA
    ]
    assert deltas[0] == "abcde"
    assert "".join(deltas) == "abcdefghij"
    assert events[-1].type == AgentStreamEventType.DONE
    assert events[-1].data["reply"] == "abcdefghij"


async def test_stream_guardrail_hit_discards_unreleased_window() -> None:
    async def stream_fn(_messages: list[ModelMessage], _info: AgentInfo) -> AsyncIterator[object]:
        yield _LEAKED

    events = [
        event
        async for event in stream_chat_events(
            FunctionModel(stream_function=stream_fn),
            agent_id="1",
            message="你好",
            locale="zh-CN",
            budget=RunBudget(
                stream_window_chars=len(_LEAKED) + 10,
                usage_limits=UsageLimits(request_limit=4),
            ),
        )
    ]
    assert _LEAKED not in _delta_text(events)
    assert "personal records" not in _delta_text(events)
    done = events[-1]
    assert done.type == AgentStreamEventType.DONE
    assert done.data["reply"] == _LEAK_ZH


async def test_history_summary_model_call_counts_in_usage(tmp_path) -> None:
    history = [_h("USER", "DROP-ME"), _h("USER", "KEEP-ME")]
    calls = {"n": 0}

    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        calls["n"] += 1
        if calls["n"] == 1:
            return ModelResponse(parts=[TextPart("EARLIER SUMMARY")])
        return ModelResponse(parts=[TextPart("chat-ok")])

    outcome = await run_chat(
        FunctionModel(respond),
        agent_id="1",
        message="now",
        history=history,
        budget=RunBudget(
            history_max_chars=7,
            usage_limits=UsageLimits(request_limit=5),
        ),
        harness_dir=str(tmp_path),
    )
    assert isinstance(outcome, ChatReply)
    assert outcome.reply == "chat-ok"
    assert calls["n"] == 2
    assert outcome.usage["requests"] == 2


async def test_history_summary_shares_request_limit_with_main_run(tmp_path) -> None:
    history = [_h("USER", "DROP-ME"), _h("USER", "KEEP-ME")]
    calls = {"n": 0}

    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        calls["n"] += 1
        return ModelResponse(parts=[TextPart("EARLIER SUMMARY" if calls["n"] == 1 else "chat-ok")])

    outcome = await run_chat(
        FunctionModel(respond),
        agent_id="1",
        message="now",
        history=history,
        budget=RunBudget(
            history_max_chars=7,
            usage_limits=UsageLimits(request_limit=1),
        ),
        harness_dir=str(tmp_path),
    )
    assert isinstance(outcome, ChatBlocked)
    assert outcome.error_code == BUDGET_EXCEEDED
    assert calls["n"] == 1


async def test_history_summary_failure_still_degrades(tmp_path, monkeypatch) -> None:
    history = [_h("USER", "DROP-ME"), _h("USER", "KEEP-ME")]

    async def boom(_model, _dropped, **_kwargs) -> str:
        raise RuntimeError("summary down")

    monkeypatch.setattr("agent_services.agent.runtime.summarize_dropped_history", boom)

    def respond(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        return ModelResponse(parts=[TextPart("chat-ok")])

    outcome = await run_chat(
        FunctionModel(respond),
        agent_id="1",
        message="now",
        history=history,
        budget=RunBudget(history_max_chars=7, usage_limits=UsageLimits(request_limit=3)),
        harness_dir=str(tmp_path),
    )
    assert isinstance(outcome, ChatReply)
    assert outcome.reply == "chat-ok"
    assert outcome.usage["requests"] == 1
