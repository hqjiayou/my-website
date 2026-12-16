"""按真实调用计时的模型包装（V4 FE-3b，Trace schemaVersion=2 的 MODEL span 来源）。

只包住主 run 用的模型：每次 pydantic-ai 发起一次模型请求（流式或非流式），
在请求进入时开 MODEL span、在响应完整读完（流式上下文退出）或抛错时收尾。
时钟是本进程实际观察到的墙钟，不估算、不合成；token 只取该次响应自带的 usage。
模型的输入输出一律不进 trace。
"""

from __future__ import annotations

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any

from pydantic_ai.messages import ModelMessage, ModelResponse
from pydantic_ai.models import Model, ModelRequestParameters, StreamedResponse
from pydantic_ai.models.wrapper import WrapperModel
from pydantic_ai.settings import ModelSettings
from pydantic_ai.tools import RunContext

from agent_services.agent.run_trace import RunTraceRecorder


def _usage_tokens(usage: Any) -> tuple[int | None, int | None]:
    if usage is None:
        return None, None
    return getattr(usage, "input_tokens", None), getattr(usage, "output_tokens", None)


class TimedModel(WrapperModel):
    """把每次真实模型请求记成一个 MODEL span（挂在 AGENT 根下）。"""

    def __init__(self, wrapped: Model, recorder: RunTraceRecorder) -> None:
        super().__init__(wrapped)
        self._recorder = recorder

    async def request(
        self,
        messages: list[ModelMessage],
        model_settings: ModelSettings | None,
        model_request_parameters: ModelRequestParameters,
    ) -> ModelResponse:
        key = self._recorder.on_model_start()
        try:
            response = await super().request(messages, model_settings, model_request_parameters)
        except BaseException:
            self._recorder.on_model_end(key, ok=False)
            raise
        input_tokens, output_tokens = _usage_tokens(response.usage)
        self._recorder.on_model_end(
            key,
            ok=True,
            model_name=response.model_name,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
        )
        return response

    @asynccontextmanager
    async def request_stream(
        self,
        messages: list[ModelMessage],
        model_settings: ModelSettings | None,
        model_request_parameters: ModelRequestParameters,
        run_context: RunContext[Any] | None = None,
    ) -> AsyncGenerator[StreamedResponse]:
        key = self._recorder.on_model_start()
        ok = False
        streamed: StreamedResponse | None = None
        try:
            async with super().request_stream(
                messages, model_settings, model_request_parameters, run_context
            ) as response_stream:
                streamed = response_stream
                yield response_stream
            ok = True
        finally:
            model_name: str | None = None
            input_tokens: int | None = None
            output_tokens: int | None = None
            if streamed is not None:
                model_name = getattr(streamed, "model_name", None)
                try:
                    input_tokens, output_tokens = _usage_tokens(streamed.usage())
                except Exception:  # noqa: BLE001 - 观测失败不影响本轮
                    input_tokens, output_tokens = None, None
            self._recorder.on_model_end(
                key,
                ok=ok,
                model_name=model_name,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
            )
