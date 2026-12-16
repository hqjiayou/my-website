"""V4 FE-3b：MODEL span 只来自真实模型请求的计时；token 只写真实带回的值；模型 I/O 恒 null。"""

from agent_services.agent.run_trace import TRACE_SCHEMA_VERSION, RunTraceRecorder
from agent_services.schemas.trace import SpanKind, TraceSource, TraceStatus


def test_model_span_records_real_clock_and_reported_tokens_only() -> None:
    recorder = RunTraceRecorder(source=TraceSource.PORTAL)
    key = recorder.on_model_start()
    recorder.on_model_end(key, ok=True, model_name="gpt-x", input_tokens=12, output_tokens=0)
    trace = recorder.finish(TraceStatus.COMPLETED).to_api()
    assert trace["schemaVersion"] == TRACE_SCHEMA_VERSION == 2
    span = trace["spans"][1]
    assert span["kind"] == SpanKind.MODEL.value
    assert span["status"] == "ok"
    assert span["attributes"] == {"requestIndex": 1, "model": "gpt-x", "inputTokens": 12}
    assert isinstance(span["durationMs"], int)
    assert span["input"] is None and span["output"] is None


def test_unfinished_model_span_stays_running_and_end_after_finish_is_ignored() -> None:
    recorder = RunTraceRecorder(source=TraceSource.ADMIN_PREVIEW)
    key = recorder.on_model_start()
    trace = recorder.finish(TraceStatus.ERROR).to_api()
    span = trace["spans"][1]
    assert span["status"] == "running"
    assert "endedAt" not in span and "durationMs" not in span
    recorder.on_model_end(key, ok=True, model_name="late")
    assert recorder.finish(TraceStatus.ERROR).to_api()["spans"][1]["status"] == "running"
    assert recorder.on_model_start() is None


def test_model_end_is_idempotent() -> None:
    recorder = RunTraceRecorder(source=TraceSource.ADMIN_PREVIEW)
    key = recorder.on_model_start()
    recorder.on_model_end(key, ok=False)
    recorder.on_model_end(key, ok=True, model_name="retry-should-not-overwrite")
    span = recorder.finish(TraceStatus.ERROR).to_api()["spans"][1]
    assert span["status"] == "error"
    assert "model" not in span["attributes"]
