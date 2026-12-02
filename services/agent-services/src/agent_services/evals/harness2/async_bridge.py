"""离线 Harness² 用的持久事件循环。

真模型（``AsyncOpenAI`` 等）的 httpx 客户端会绑到创建事件循环；
``OfflineChatAdapter.execute`` / ``ModelOfflineProposer`` 若各自 ``asyncio.run``，
第二次起会 ``Event loop is closed``。本桥在专用线程上跑 ``run_forever``，
同一次离线 run 内复用同一 loop。
"""

from __future__ import annotations

import asyncio
import atexit
import threading
from collections.abc import Coroutine
from typing import TypeVar

T = TypeVar("T")


class PersistentAsyncRunner:
    """在后台线程跑一个长期 event loop；``run(coro)`` 同步等待结果。"""

    def __init__(self, *, name: str = "harness2-async") -> None:
        self._loop = asyncio.new_event_loop()
        self._thread = threading.Thread(target=self._loop.run_forever, name=name, daemon=True)
        self._closed = False
        self._thread.start()
        atexit.register(self.close)

    def run(self, coro: Coroutine[object, object, T], *, timeout: float | None = None) -> T:
        if self._closed:
            raise RuntimeError("PersistentAsyncRunner is closed")
        future = asyncio.run_coroutine_threadsafe(coro, self._loop)
        try:
            return future.result(timeout=timeout)
        except TimeoutError:
            # 超时后取消底层 future / Task，避免协程继续占预算。
            future.cancel()
            try:
                self._loop.call_soon_threadsafe(future.cancel)
            except RuntimeError:
                pass
            raise

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        try:
            self._loop.call_soon_threadsafe(self._loop.stop)
            self._thread.join(timeout=5.0)
        finally:
            if not self._loop.is_closed():
                self._loop.close()
