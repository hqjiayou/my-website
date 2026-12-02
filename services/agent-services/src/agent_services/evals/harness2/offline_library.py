"""自研离线 experience library（不解禁 ``harness2.core.library``）。

持久布局::

    root/INDEX.json
    root/entries/<task_id>/{meta.json, snippet/tool_guidance.md, EXPERIENCE.md?}

``materialize(dest)`` 产出上游 ``context.build(..., library_dir=)`` 可直接拷贝的
``library/`` 形状（``INDEX.md`` + ``harnesses/<id>/harness/tool_guidance.md``）。
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

from agent_services.evals.harness2.validate import (
    assert_safe_task_id,
    assert_under_root,
    safe_rmtree,
)


def _slug(task_id: str) -> str:
    tid = assert_safe_task_id(task_id)
    return tid.replace("/", "__").replace("\\", "__")


def has_experience(experience: dict | None) -> bool:
    """官方等价：cue＋lesson＋evidence 三项均为非空字符串。"""
    return isinstance(experience, dict) and all(
        isinstance(experience.get(key), str) and str(experience.get(key)).strip()
        for key in ("cue", "lesson", "evidence")
    )


def reflect_adoption_offline(
    task_id: str,
    *,
    guidance_body: str,
    adopted_label: str,
    task_prompt: str = "",
    stage_notes: str = "",
) -> dict[str, str] | None:
    """自研最小 reflect（形状门，非质量评分）。

    guidance 非空时合成 cue/lesson/evidence/confidence；空 guidance → None。
    """
    tid = assert_safe_task_id(task_id)
    body = str(guidance_body)
    if not body.strip():
        return None
    prompt_line = ""
    for line in str(task_prompt).splitlines():
        if line.strip():
            prompt_line = line.strip()
            break
    cue = (prompt_line or tid)[:240]
    notes = str(stage_notes).strip()
    lesson = (
        notes[:500]
        if notes
        else f"Adopted `{adopted_label}` tool_guidance edits for task `{tid}`."
    )
    evidence = (
        f"Non-empty candidate tool_guidance.md ({len(body)} chars) "
        f"retained after sequential compose for `{tid}` "
        f"(label `{adopted_label}`)."
    )
    experience = {
        "cue": cue,
        "lesson": lesson,
        "evidence": evidence,
        "confidence": "medium",
    }
    return experience if has_experience(experience) else None


class OfflineLibrary:
    """串题累积的离线 guidance / lesson 库；不依赖上游 library 模块。"""

    def __init__(self, root: Path) -> None:
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        (self.root / "entries").mkdir(parents=True, exist_ok=True)
        if not self._index_path.is_file():
            self._write_index([])

    @property
    def _index_path(self) -> Path:
        return self.root / "INDEX.json"

    def _read_index(self) -> list[dict[str, Any]]:
        raw = json.loads(self._index_path.read_text(encoding="utf-8"))
        if isinstance(raw, dict):
            entries = raw.get("entries", [])
        elif isinstance(raw, list):
            entries = raw
        else:
            raise ValueError(f"INDEX.json must be object or list: {self._index_path}")
        if not isinstance(entries, list):
            raise ValueError(f"INDEX.json entries must be a list: {self._index_path}")
        return [dict(item) for item in entries if isinstance(item, dict)]

    def _write_index(self, entries: list[dict[str, Any]]) -> None:
        payload = {"entries": entries}
        self._index_path.write_text(
            json.dumps(payload, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )

    def entry_dir(self, task_id: str) -> Path:
        return self.root / "entries" / _slug(task_id)

    @property
    def entry_count(self) -> int:
        return len(self._read_index())

    def list_task_ids(self) -> list[str]:
        return [str(item.get("task_id", "") or "") for item in self._read_index()]

    def add_entry(
        self,
        task_id: str,
        *,
        guidance_body: str,
        lesson: dict | None = None,
        adopted_label: str,
        candidate_report: Any | None = None,
    ) -> Path:
        """写入一条采纳 guidance；同 task_id 覆盖。要求 lesson 过 ``has_experience``。"""
        tid = assert_safe_task_id(task_id)
        body = str(guidance_body)
        if not body.strip():
            raise ValueError("guidance_body must be non-empty")
        if not has_experience(lesson):
            raise ValueError(
                "refusing library entry without experience "
                "(cue+lesson+evidence required)"
            )

        ed = self.entry_dir(tid)
        if ed.exists():
            safe_rmtree(ed, within=self.root)
        snippet = ed / "snippet"
        snippet.mkdir(parents=True, exist_ok=True)
        (snippet / "tool_guidance.md").write_text(body, encoding="utf-8")

        meta: dict[str, Any] = {
            "task_id": tid,
            "adopted_label": str(adopted_label),
            "has_experience": True,
        }
        if candidate_report is not None:
            # 轻量摘要：报告对象或 dict 均可；失败则跳过，不挡入库。
            try:
                finals = getattr(candidate_report, "finals", None)
                if finals is None and isinstance(candidate_report, dict):
                    finals = candidate_report.get("finals")
                if finals is not None:
                    meta["finals"] = list(finals)
            except Exception:  # noqa: BLE001 — 摘要可选
                pass
        (ed / "meta.json").write_text(
            json.dumps(meta, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )

        assert lesson is not None  # has_experience 已保证
        lines = [f"# {tid}", "", f"- adopted: `{adopted_label}`", ""]
        for key in ("cue", "lesson", "evidence", "confidence"):
            value = lesson.get(key)
            if value is not None and str(value).strip():
                lines.append(f"- **{key}**: {str(value).strip()}")
        lines.append("")
        (ed / "EXPERIENCE.md").write_text("\n".join(lines), encoding="utf-8")

        entries = [item for item in self._read_index() if item.get("task_id") != tid]
        entries.append(
            {
                "task_id": tid,
                "adopted_label": str(adopted_label),
                "has_experience": True,
                "slug": _slug(tid),
            }
        )
        self._write_index(entries)
        return ed

    def materialize(self, dest: Path) -> Path:
        """把条目拷成上游 context 可吃的 ``library/`` 形状，返回 dest。"""
        dest = Path(dest)
        if dest.exists():
            # 明确 dest：只允许删 dest 自身（须为其 parent 下的子路径）。
            parent = dest.parent.resolve()
            target = assert_under_root(parent, dest)
            if target == parent:
                raise ValueError(f"refusing to rmtree library parent: {target}")
            shutil.rmtree(target)
        dest.mkdir(parents=True, exist_ok=True)

        entries = self._read_index()
        index_lines = [
            "# Offline library",
            "",
            "Earlier adopted tool_guidance snippets for this offline task stream.",
            "Browse this index, then open harnesses that look relevant.",
            "",
        ]
        if not entries:
            index_lines.append("_(empty — no prior tasks retained)_")
            index_lines.append("")
        for item in entries:
            tid = str(item.get("task_id", "") or "")
            slug = str(item.get("slug") or _slug(tid))
            ed = self.root / "entries" / slug
            guidance_src = ed / "snippet" / "tool_guidance.md"
            if not guidance_src.is_file():
                continue
            entry_harness = dest / "harnesses" / slug / "harness"
            entry_harness.mkdir(parents=True, exist_ok=True)
            shutil.copy2(guidance_src, entry_harness / "tool_guidance.md")
            exp_src = ed / "EXPERIENCE.md"
            if exp_src.is_file():
                shutil.copy2(exp_src, dest / "harnesses" / slug / "EXPERIENCE.md")
            label = str(item.get("adopted_label", "") or "")
            index_lines += [
                f"## `harnesses/{slug}/`",
                f"- task: `{tid}`",
                f"- adopted: `{label}`" if label else "- adopted: _(unlabeled)_",
                f"- harness: `harnesses/{slug}/harness/tool_guidance.md`",
            ]
            if exp_src.is_file():
                index_lines.append(f"- why: `harnesses/{slug}/EXPERIENCE.md`")
            index_lines.append("")

        (dest / "INDEX.md").write_text("\n".join(index_lines), encoding="utf-8")
        return dest
