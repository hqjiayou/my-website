"""run_answer_eval 遥测产出（#272）：逐题 durationMs / usage、顶层汇总，
并与 Harness² 发布判定器（release_judge 条件⑦）的探取口径对齐。

run_chat 以 monkeypatch 替换为受控 outcome（带 usage / 空 usage /
ChatBlocked / 抛异常四型），断言只落在遥测字段上，判分口径不在此验。
"""

from pydantic_ai.messages import ModelResponse, TextPart
from pydantic_ai.models.function import FunctionModel

from agent_services.agent.runtime import ChatBlocked, ChatReply
from agent_services.evals import run_answer_eval as eval_module
from agent_services.evals.harness2.release_judge import _extract_usage_and_latency
from agent_services.evals.run_answer_eval import load_cases, run_answer_eval

_WANTED = ("zh-proper-hours", "unans-orbit", "model-xj900")

_USAGES = {
    "zh-proper-hours": {
        "requests": 2,
        "toolCalls": 1,
        "inputTokens": 100,
        "outputTokens": 50,
    },
    "unans-orbit": {
        "requests": 1,
        "toolCalls": 0,
        "inputTokens": 40,
        "outputTokens": 10,
    },
    "model-xj900": {
        "requests": 3,
        "toolCalls": 2,
        "inputTokens": 200,
        "outputTokens": 80,
    },
}


def _cases():
    by_id = {case.id: case for case in load_cases()}
    return by_id, [by_id[case_id] for case_id in _WANTED]


def _dummy_model() -> FunctionModel:
    return FunctionModel(
        lambda messages, info: ModelResponse(parts=[TextPart("unused")])
    )


async def _run_with_outcomes(monkeypatch, outcomes_by_id):
    by_id, cases = _cases()
    by_question = {case.question: outcomes_by_id[case.id] for case in cases}

    async def fake_run_chat(model, **kwargs):
        return by_question[kwargs["message"]]

    monkeypatch.setattr(eval_module, "run_chat", fake_run_chat)
    result = await run_answer_eval(
        _dummy_model(),
        model_name="function:telemetry",
        cases=cases,
    )
    return result.report


async def test_telemetry_full_usage_rows_totals_and_judge_alignment(
    monkeypatch,
) -> None:
    report = await _run_with_outcomes(
        monkeypatch,
        {
            case_id: ChatReply(reply="答复。", usage=dict(usage))
            for case_id, usage in _USAGES.items()
        },
    )
    rows = {row["id"]: row for row in report["cases"]}
    for case_id, usage in _USAGES.items():
        assert rows[case_id]["usage"] == usage
        assert isinstance(rows[case_id]["durationMs"], int)
        assert rows[case_id]["durationMs"] >= 0
    assert report["usage"] == {
        "requests": 6,
        "toolCalls": 3,
        "inputTokens": 340,
        "outputTokens": 140,
    }
    assert report["usagePartial"] is False
    durations = [row["durationMs"] for row in report["cases"]]
    assert report["meanLatencyMs"] == round(sum(durations) / len(durations), 1)
    # 判定器条件⑦探取：总 token = input + output，延迟取顶层均值。
    total_tokens, mean_latency = _extract_usage_and_latency(report)
    assert total_tokens == 480
    assert mean_latency == report["meanLatencyMs"]


async def test_telemetry_without_usage_marks_partial_and_omits_totals(
    monkeypatch,
) -> None:
    report = await _run_with_outcomes(
        monkeypatch,
        {case_id: ChatReply(reply="答复。", usage={}) for case_id in _WANTED},
    )
    for row in report["cases"]:
        assert "usage" not in row
        assert isinstance(row["durationMs"], int)
        assert row["durationMs"] >= 0
    # 一题都没带 usage：顶层不写全 0（判定器应读到 None → 条件⑦ unknown）。
    assert "usage" not in report
    assert report["usagePartial"] is True
    assert isinstance(report["meanLatencyMs"], float)
    total_tokens, mean_latency = _extract_usage_and_latency(report)
    assert total_tokens is None
    assert mean_latency == report["meanLatencyMs"]


async def test_telemetry_mixed_outcomes_sum_only_available_usage(
    monkeypatch,
) -> None:
    usage = {"requests": 2, "toolCalls": 1, "inputTokens": 100, "outputTokens": 50}
    report = await _run_with_outcomes(
        monkeypatch,
        {
            "zh-proper-hours": ChatReply(reply="答复。", usage=dict(usage)),
            "unans-orbit": ChatBlocked(message="provider down"),
            "model-xj900": ChatReply(reply="答复。"),
        },
    )
    rows = {row["id"]: row for row in report["cases"]}
    assert rows["zh-proper-hours"]["usage"] == usage
    assert "usage" not in rows["unans-orbit"]
    assert "usage" not in rows["model-xj900"]
    assert report["usage"] == usage
    assert report["usagePartial"] is True
    total_tokens, _mean_latency = _extract_usage_and_latency(report)
    assert total_tokens == 150


async def test_telemetry_unscored_row_carries_duration_and_no_usage(
    monkeypatch,
) -> None:
    by_id, cases = _cases()
    usage = {"requests": 1, "toolCalls": 0, "inputTokens": 10, "outputTokens": 5}

    async def fake_run_chat(model, **kwargs):
        if kwargs["message"] == by_id["unans-orbit"].question:
            raise RuntimeError("boom")
        return ChatReply(reply="答复。", usage=dict(usage))

    monkeypatch.setattr(eval_module, "run_chat", fake_run_chat)
    result = await run_answer_eval(
        _dummy_model(),
        model_name="function:telemetry",
        cases=cases,
    )
    report = result.report
    rows = {row["id"]: row for row in report["cases"]}
    assert rows["unans-orbit"]["unscored"] is True
    assert isinstance(rows["unans-orbit"]["durationMs"], int)
    assert rows["unans-orbit"]["durationMs"] >= 0
    assert "usage" not in rows["unans-orbit"]
    assert report["usage"] == {
        "requests": 2,
        "toolCalls": 0,
        "inputTokens": 20,
        "outputTokens": 10,
    }
    assert report["usagePartial"] is True
