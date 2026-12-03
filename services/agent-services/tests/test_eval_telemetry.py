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
from agent_services.evals.run_answer_eval import (
    GoldenCase,
    load_cases,
    run_answer_eval,
)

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


# ---------------------------------------------------------------------------
# #273 D4：续跑延迟混代标记（latencyPartial / meanLatencyMs 只算本轮行）
# ---------------------------------------------------------------------------

_LAT_CASE_A = GoldenCase(
    id="lat-a",
    question="北窗咖啡每周哪一天公休？",
    expected_sources=("cafe-hours",),
    expected_keywords=("周二", "公休"),
    category="hours",
)
_LAT_CASE_B = GoldenCase(
    id="lat-b",
    question="焦糖海盐可颂的售价是多少？",
    expected_sources=("cafe-menu",),
    expected_keywords=("480",),
    category="menu",
)
_LAT_CASES = [_LAT_CASE_A, _LAT_CASE_B]
_OLD_DURATION_MS = 60_000


def _row_of(report, case_id):  # noqa: ANN001, ANN202 — 测试小助手
    for row in report["cases"]:
        if row["id"] == case_id:
            return row
    raise AssertionError(case_id)


async def test_resume_latency_uses_only_executed_rows(monkeypatch) -> None:
    """续跑：复用行逐字保留旧 durationMs，但均值只含本轮执行行。"""

    async def first_run_chat(model, **kwargs):
        del model
        if kwargs["message"] == _LAT_CASE_A.question:
            return ChatReply(
                reply="北窗咖啡每周周二公休。",
                citations=[{"sourceId": "cafe-hours"}],
            )
        return ChatBlocked(
            message="AI provider call failed",
            error_code="EXTERNAL_DEPENDENCY_BLOCKED",
        )

    monkeypatch.setattr(eval_module, "run_chat", first_run_chat)
    first = await run_answer_eval(
        _dummy_model(),
        model_name="function:latency",
        cases=_LAT_CASES,
        cases_file="cases.jsonl",
    )
    old_report = first.report
    assert _row_of(old_report, "lat-a")["scores"]["passed"] is True
    assert _row_of(old_report, "lat-b")["blocked"] is True
    # 把复用行的耗时改成显眼的旧值：均值若混入它必然被拉高。
    _row_of(old_report, "lat-a")["durationMs"] = _OLD_DURATION_MS

    async def second_run_chat(model, **kwargs):
        del model
        return ChatReply(
            reply="焦糖海盐可颂售价 480 日元。",
            citations=[{"sourceId": "cafe-menu"}],
        )

    monkeypatch.setattr(eval_module, "run_chat", second_run_chat)
    resumed = await run_answer_eval(
        _dummy_model(),
        model_name="function:latency",
        cases=_LAT_CASES,
        cases_file="cases.jsonl",
        resume_report=old_report,
        resume_from="old-report.json",
    )
    report = resumed.report
    assert report["resumedCount"] == 1
    # 复用行逐字保留（含旧 durationMs）。
    assert _row_of(report, "lat-a")["durationMs"] == _OLD_DURATION_MS
    executed_ms = _row_of(report, "lat-b")["durationMs"]
    assert isinstance(executed_ms, int)
    assert 0 <= executed_ms < _OLD_DURATION_MS
    # 均值只含本轮执行的一行，且混代被标记。
    assert report["meanLatencyMs"] == round(float(executed_ms), 1)
    assert report["latencyPartial"] is True


async def test_fresh_run_latency_not_partial(monkeypatch) -> None:
    """无续跑：latencyPartial=False，均值含全部本轮执行行。"""

    async def healthy_run_chat(model, **kwargs):
        del model
        if kwargs["message"] == _LAT_CASE_A.question:
            return ChatReply(
                reply="北窗咖啡每周周二公休。",
                citations=[{"sourceId": "cafe-hours"}],
            )
        return ChatReply(
            reply="焦糖海盐可颂售价 480 日元。",
            citations=[{"sourceId": "cafe-menu"}],
        )

    monkeypatch.setattr(eval_module, "run_chat", healthy_run_chat)
    result = await run_answer_eval(
        _dummy_model(),
        model_name="function:latency",
        cases=_LAT_CASES,
        cases_file="cases.jsonl",
    )
    report = result.report
    assert report["latencyPartial"] is False
    durations = [row["durationMs"] for row in report["cases"]]
    assert report["meanLatencyMs"] == round(sum(durations) / len(durations), 1)


# ---------------------------------------------------------------------------
# #275：空题集拒绝（M-08）/ 顶层 usage 只汇总本轮执行行（L-18）
# ---------------------------------------------------------------------------


async def test_empty_case_set_is_rejected() -> None:
    """空题集（#275 M-08）：跑分前抛 ValueError，不产出 count=0 的报告。"""
    import pytest

    with pytest.raises(ValueError, match="empty"):
        await run_answer_eval(
            _dummy_model(),
            model_name="function:empty",
            cases=[],
            cases_file="cases.jsonl",
        )


async def test_resume_usage_totals_only_executed_rows(monkeypatch) -> None:
    """顶层 usage（#275 L-18）：只汇总本轮执行行，复用行旧 usage 不计入。

    复用行逐字保留旧 usage（行级数据不动）；usagePartial 语义不变——
    全部行都带 usage 时仍为 False。
    """
    usage_a = {"requests": 5, "toolCalls": 5, "inputTokens": 500, "outputTokens": 50}
    usage_b = {"requests": 1, "toolCalls": 1, "inputTokens": 100, "outputTokens": 10}

    async def first_run_chat(model, **kwargs):
        del model
        if kwargs["message"] == _LAT_CASE_A.question:
            return ChatReply(
                reply="北窗咖啡每周周二公休。",
                citations=[{"sourceId": "cafe-hours"}],
                usage=dict(usage_a),
            )
        return ChatBlocked(
            message="AI provider call failed",
            error_code="EXTERNAL_DEPENDENCY_BLOCKED",
        )

    monkeypatch.setattr(eval_module, "run_chat", first_run_chat)
    first = await run_answer_eval(
        _dummy_model(),
        model_name="function:usage-gen",
        cases=_LAT_CASES,
        cases_file="cases.jsonl",
    )
    assert first.report["usage"] == usage_a

    async def second_run_chat(model, **kwargs):
        del model
        return ChatReply(
            reply="焦糖海盐可颂售价 480 日元。",
            citations=[{"sourceId": "cafe-menu"}],
            usage=dict(usage_b),
        )

    monkeypatch.setattr(eval_module, "run_chat", second_run_chat)
    resumed = await run_answer_eval(
        _dummy_model(),
        model_name="function:usage-gen",
        cases=_LAT_CASES,
        cases_file="cases.jsonl",
        resume_report=first.report,
        resume_from="old-report.json",
    )
    report = resumed.report
    assert report["resumedCount"] == 1
    assert _row_of(report, "lat-a")["usage"] == usage_a
    assert report["usage"] == usage_b
    assert report["usagePartial"] is False
