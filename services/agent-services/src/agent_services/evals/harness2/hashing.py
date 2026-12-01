"""目录 / 文件内容哈希（验收：生产 harness/ 跑完不变）。"""

from __future__ import annotations

import hashlib
from pathlib import Path


def file_sha256(path: Path | str) -> str:
    data = Path(path).read_bytes()
    return hashlib.sha256(data).hexdigest()


def dir_sha256(root: Path | str) -> str:
    """内容寻址目录：相对路径（posix）+ 文件字节，稳定排序。"""
    root_path = Path(root)
    digest = hashlib.sha256()
    if not root_path.is_dir():
        digest.update(b"<missing>")
        return digest.hexdigest()
    for path in sorted(root_path.rglob("*")):
        if not path.is_file() or "__pycache__" in path.parts or path.suffix == ".pyc":
            continue
        rel = path.relative_to(root_path).as_posix()
        digest.update(rel.encode("utf-8"))
        digest.update(b"\0")
        digest.update(path.read_bytes())
        digest.update(b"\0")
    return digest.hexdigest()


def platform_file_hashes(harness_dir: Path | str) -> dict[str, str]:
    root = Path(harness_dir)
    out: dict[str, str] = {}
    for name in ("background.md", "guardrails.md", "tool_guidance.md"):
        path = root / name
        if path.is_file():
            out[name] = file_sha256(path)
    return out
