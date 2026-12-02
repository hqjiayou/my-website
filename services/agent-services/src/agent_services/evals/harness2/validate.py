"""树键规范化与越权拒绝（adapter.validate_tree 的纯函数部分）。"""

from __future__ import annotations

import hashlib
import re
import shutil
from collections.abc import Mapping
from pathlib import Path

from agent_services.evals.harness2.constants import (
    PLATFORM_FILES,
    READONLY_PLATFORM_FILES,
)

# task_id 白名单：首字符字母数字，其后允许 . _ -，最长 128（含首字符）。
_SAFE_TASK_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


def assert_safe_task_id(task_id: str) -> str:
    """拒绝空 / ``./`` / ``..`` / 分隔符 / 控制字符；返回规范化 id。"""
    raw = str(task_id)
    if not raw or not raw.strip():
        raise ValueError("task_id must be non-empty")
    tid = raw.strip()
    if tid in {".", ".."} or tid.startswith("./") or tid.startswith(".\\"):
        raise ValueError(f"unsafe task_id: {task_id!r}")
    if "/" in tid or "\\" in tid:
        raise ValueError(f"unsafe task_id (path separator): {task_id!r}")
    if any(ord(ch) < 32 for ch in tid):
        raise ValueError(f"unsafe task_id (control character): {task_id!r}")
    if not _SAFE_TASK_ID.fullmatch(tid):
        raise ValueError(
            f"task_id must match [A-Za-z0-9][A-Za-z0-9._-]{{0,127}}; got {task_id!r}"
        )
    return tid


def assert_under_root(root: Path | str, target: Path | str) -> Path:
    """resolve 后断言 ``target`` 落在 ``root`` 之内（含自身）；返回 resolved target。"""
    root_resolved = Path(root).resolve()
    target_resolved = Path(target).resolve()
    try:
        target_resolved.relative_to(root_resolved)
    except ValueError as exc:
        raise ValueError(
            f"path escapes allowed root {root_resolved}: {target_resolved}"
        ) from exc
    return target_resolved


def safe_rmtree(path: Path | str, *, within: Path | str) -> None:
    """仅当目标 resolve 后位于 ``within`` 内时才 ``shutil.rmtree``。"""
    target = assert_under_root(within, path)
    if target.exists():
        shutil.rmtree(target)


def normalize_tree_key(rel: str) -> str:
    """规范化相对键；拒绝绝对路径与 ``..`` 穿越（含 Windows ``\\``）。"""
    raw = str(rel).strip().replace("\\", "/")
    if raw.startswith("/") or raw.startswith("~"):
        raise ValueError(f"path escapes the harness: {rel!r}")
    parts = [p for p in raw.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        raise ValueError(f"path escapes the harness: {rel!r}")
    if any(p.endswith(":") and len(p) == 2 for p in parts):
        # Windows drive-like segment after join attempts
        raise ValueError(f"path escapes the harness: {rel!r}")
    return "/".join(parts)


def normalize_tree(tree: Mapping[str, str]) -> dict[str, str]:
    out: dict[str, str] = {}
    for key, body in tree.items():
        out[normalize_tree_key(key)] = body
    return out


def _is_forbidden_path(rel: str) -> str | None:
    """若越权返回原因，否则 None。"""
    if rel.startswith("scripts/") or rel == "scripts":
        return f"scripts/ is out of H0a editable surface: {rel}"
    if rel.startswith("sub_agents/") or rel == "sub_agents":
        return f"sub_agents/ is out of H0a editable surface: {rel}"
    if rel.startswith("plugin/") or rel == "plugin":
        return f"plugin/ is out of H0a editable surface: {rel}"
    if rel.startswith("skills/") and "/scripts/" in f"/{rel}/":
        return f"skills/*/scripts/ is out of H0a editable surface: {rel}"
    if rel.startswith("skills/"):
        return f"skills/ is out of H0a editable surface: {rel}"
    return None


def collect_tree_problems(
    tree: Mapping[str, str],
    *,
    readonly_hashes: Mapping[str, str] | None = None,
) -> list[str]:
    """列出全部问题（供 validate_tree 一次抛出）。"""
    problems: list[str] = []
    try:
        normalized = normalize_tree(tree)
    except ValueError as exc:
        return [str(exc)]

    for rel in sorted(normalized):
        reason = _is_forbidden_path(rel)
        if reason:
            problems.append(reason)
            continue
        if rel not in PLATFORM_FILES:
            problems.append(
                f"only platform files may appear in H0a tree "
                f"({', '.join(PLATFORM_FILES)}); got {rel!r}"
            )

    for name in PLATFORM_FILES:
        if name not in normalized:
            problems.append(f"missing required platform file: {name}")

    if readonly_hashes:
        for name in READONLY_PLATFORM_FILES:
            if name not in normalized:
                continue
            expected = readonly_hashes.get(name)
            if expected is None:
                continue
            actual = hashlib.sha256(normalized[name].encode("utf-8")).hexdigest()
            if actual != expected:
                problems.append(
                    f"{name} is read-only in H0a; content sha256 changed "
                    f"(expected {expected[:12]}…, got {actual[:12]}…)"
                )

    return problems
