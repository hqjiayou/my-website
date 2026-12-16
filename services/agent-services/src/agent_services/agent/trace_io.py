"""Trace span I/O 摘录（V4 BE-1d）：先脱敏再截断，只供 Admin 预览调试落库。

- 只在 ADMIN_PREVIEW 采集（Portal 不采，见 AGENT_TRACE_CONTRACT）。
- 键名命中敏感词的值整体替换为 `[redacted]`（同 mcp_tools 内部凭据 denylist 思路）。
- 单字段超过上限截断并追加 `…[truncated]`，调用方在 span.attributes 标 `ioTruncated=true`。
- 上限 <= 0 视为关闭采集。
"""

from __future__ import annotations

import json
from typing import Any

TRUNCATION_MARKER = "…[truncated]"
REDACTED = "[redacted]"
DEFAULT_IO_MAX_CHARS = 2000

_SENSITIVE_KEY_PARTS = (
    "password",
    "passwd",
    "secret",
    "token",
    "apikey",
    "api_key",
    "authorization",
    "cookie",
    "credential",
    "private_key",
    "access_key",
)
_MAX_DEPTH = 8


def _is_sensitive_key(key: object) -> bool:
    normalized = str(key).lower().replace("-", "_")
    return any(part in normalized for part in _SENSITIVE_KEY_PARTS)


def redact(value: Any, depth: int = 0) -> Any:
    """递归把敏感键的值替换成 [redacted]；过深结构折成字符串。"""
    if depth > _MAX_DEPTH:
        return str(value)
    if isinstance(value, dict):
        return {
            str(key): REDACTED if _is_sensitive_key(key) else redact(item, depth + 1)
            for key, item in value.items()
        }
    if isinstance(value, (list, tuple)):
        return [redact(item, depth + 1) for item in value]
    return value


def _to_text(value: Any) -> str:
    if isinstance(value, str):
        stripped = value.strip()
        if stripped[:1] in ("{", "["):
            try:
                value = json.loads(stripped)
            except ValueError:
                return stripped
        else:
            return stripped
    if hasattr(value, "model_dump"):
        try:
            value = value.model_dump(mode="json")
        except Exception:  # noqa: BLE001 - 观测摘录不得打断本轮
            value = str(value)
    try:
        return json.dumps(redact(value), ensure_ascii=False, default=str).strip()
    except (TypeError, ValueError):
        return str(value).strip()


def excerpt(value: Any, max_chars: int) -> tuple[str | None, bool]:
    """返回 (脱敏+截断后的文本, 是否截断)。无内容或已关闭采集 → (None, False)。"""
    if value is None or max_chars <= 0:
        return None, False
    text = _to_text(value)
    if not text:
        return None, False
    if len(text) > max_chars:
        return text[:max_chars] + TRUNCATION_MARKER, True
    return text, False
