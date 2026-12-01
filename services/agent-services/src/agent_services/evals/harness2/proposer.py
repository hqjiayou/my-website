"""自研鸭子类型 Proposer：只实现 ``call(...)``；禁止上游 CLI。"""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from harness2.core.proposer import Reply


class OfflineProposerError(RuntimeError):
    """本地包装；真正抛给 recursion 时用上游 ``ProposerError``。"""


def _proposer_types() -> tuple[type, type]:
    from harness2.core.proposer import ProposerError, Reply

    return Reply, ProposerError


def _reject_symlinks(root: Path) -> None:
    if not root.is_dir():
        return
    for path in root.rglob("*"):
        if path.is_symlink():
            raise ValueError(f"symlink rejected under context workspace: {path}")


def _safe_context_root(context_dir: Path | str | None) -> Path | None:
    if context_dir is None:
        return None
    root = Path(context_dir).resolve()
    if not root.is_dir():
        raise ValueError(f"context_dir is not a directory: {context_dir!r}")
    _reject_symlinks(root)
    return root


def _ensure_under(root: Path, target: Path) -> Path:
    resolved = target.resolve()
    try:
        resolved.relative_to(root)
    except ValueError as exc:
        raise ValueError(f"path escapes context workspace: {target}") from exc
    if resolved.is_symlink():
        raise ValueError(f"symlink rejected: {resolved}")
    return resolved


class OfflineProposer:
    """鸭子类型：``call`` 返回 ``Reply`` 或抛 ``ProposerError``。

    无 shell；读写限 ``context/`` 副本；拒 symlink。不继承上游 CLI ``Proposer``。
    """

    def __init__(self) -> None:
        self._calls: list[object] = []

    def call(
        self,
        mission: str,
        context_dir: Path | str | None,
        label: str,
        *,
        system: str = "",
        timeout: int | None = None,
        max_attempts: int | None = None,
        harvest: str | None = None,
    ) -> Reply:
        del system, timeout, max_attempts  # 表面参数；H0a 确定性路径不用
        Reply, ProposerError = _proposer_types()
        try:
            root = _safe_context_root(context_dir)
            workspace, text = self._edit(mission, root, label)
        except Exception as exc:  # noqa: BLE001 — 统一成 ProposerError
            err = ProposerError(f"[{label}] offline proposer: {exc}", attempts=1)
            raise err from exc

        if harvest and workspace is None:
            raise ProposerError(
                f"[{label}] harvest={harvest!r} requested but no workspace returned",
                attempts=1,
            )
        if harvest and workspace is not None and root is not None:
            # harvest 期望相对 session cwd 的子路径；recursion 传 harvest="context/harness"。
            # 我们的 call 收到的 context_dir 已是 evidence 根（内含 harness/），
            # 因此 workspace 直接指向 harness 目录。
            pass

        reply = Reply(
            label=label,
            text=text,
            ok=True,
            attempts=1,
            channel="offline",
            workspace=workspace,
        )
        self._calls.append(reply)
        return reply

    def _edit(
        self, mission: str, root: Path | None, label: str
    ) -> tuple[Path | None, str]:
        """子类覆盖：返回 (harness_workspace, reply_text)。"""
        del mission, root, label
        raise OfflineProposerError("OfflineProposer._edit not implemented")

    def read_text(self, root: Path, rel: str) -> str:
        path = _ensure_under(root, root / rel.replace("\\", "/"))
        if not path.is_file():
            raise FileNotFoundError(rel)
        return path.read_text(encoding="utf-8")

    def write_text(self, root: Path, rel: str, body: str) -> Path:
        path = _ensure_under(root, root / rel.replace("\\", "/"))
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists() and path.is_symlink():
            raise ValueError(f"symlink rejected: {path}")
        path.write_text(body, encoding="utf-8")
        return path


class DeterministicOfflineProposer(OfflineProposer):
    """Demo 级确定性编辑：只改 ``tool_guidance.md``，供 k=1 假模型链。"""

    MARKER = "\n\n<!-- harness2-h0a: prefer todo before multi-step tool chains -->\n"

    def _edit(
        self, mission: str, root: Path | None, label: str
    ) -> tuple[Path | None, str]:
        del mission
        if root is None:
            raise OfflineProposerError("context_dir required")
        harness = _ensure_under(root, root / "harness")
        if not harness.is_dir():
            raise OfflineProposerError("context/harness missing")
        guidance = self.read_text(harness, "tool_guidance.md")
        if self.MARKER.strip() not in guidance:
            self.write_text(harness, "tool_guidance.md", guidance.rstrip() + self.MARKER)
        # 选择 / 经验类 label 在 H0a 不走；若被误调则原样返回。
        if label.startswith("select.") or label.startswith("experience."):
            return None, "NO_ENTRY"
        notes = (
            " <notes> Appended a todo-first reminder to tool_guidance.md "
            "based on the base trajectory. </notes>"
        )
        return harness, notes


def copy_context_without_symlinks(src: Path, dest: Path) -> None:
    """复制目录并拒绝源中的 symlink（文件工具安全面）。"""
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True, exist_ok=True)
    for path in sorted(src.rglob("*")):
        if path.is_symlink():
            raise ValueError(f"symlink rejected while copying context: {path}")
        rel = path.relative_to(src)
        target = dest / rel
        if path.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        elif path.is_file():
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(path, target)
