"""树键规范化与越权拒绝（adapter.validate_tree 的纯函数部分）。"""

from __future__ import annotations

import hashlib
from collections.abc import Mapping

from agent_services.evals.harness2.constants import (
    PLATFORM_FILES,
    READONLY_PLATFORM_FILES,
)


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
