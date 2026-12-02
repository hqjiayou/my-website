"""Harness² H1 CLI：人工确认后将 H0b ``candidate_diff`` 写入生产 ``harness/``。

默认只允许写 ``tool_guidance.md``。无 ``--apply --yes`` 不写盘；``--dry-run``
只打印拟写内容与哈希对照。不进生产 chat，不自动 apply。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

from agent_services.agent.harness import default_harness_directory
from agent_services.evals.harness2.constants import (
    EDITABLE_PLATFORM_FILE,
    READONLY_PLATFORM_FILES,
)
from agent_services.evals.harness2.hashing import platform_file_hashes
from agent_services.evals.harness2.validate import normalize_tree_key

FAIL_EXIT = 1
OK_EXIT = 0


@dataclass(frozen=True)
class ApplyPlan:
    """一次采纳计划：仅含已校验、允许写的相对路径 → 正文。"""

    target_harness: Path
    writes: dict[str, str]
    hashes_before: dict[str, str]


@dataclass(frozen=True)
class ApplyResult:
    dry_run: bool
    applied: bool
    writes: dict[str, str]
    hashes_before: dict[str, str]
    hashes_after: dict[str, str]
    readonly_unchanged: bool

    def summary_lines(self) -> list[str]:
        mode = "dry-run" if self.dry_run else ("applied" if self.applied else "no-op")
        lines = [
            f"mode={mode}",
            f"files={sorted(self.writes)}",
            f"readonly_unchanged={self.readonly_unchanged}",
        ]
        for name in sorted(self.writes):
            before = self.hashes_before.get(name, "<missing>")
            after = self.hashes_after.get(name, "<missing>")
            lines.append(f"  {name}: sha256_before={before} sha256_after={after}")
        return lines


class ApplyCandidateError(ValueError):
    """报告 / 路径 / 模式非法时的可打印错误。"""


def load_candidate_diff(report: Mapping[str, Any] | Path | str) -> dict[str, str]:
    """从 H0b 报告 JSON（路径或已解析 dict）取出 ``candidate_diff``。"""
    if isinstance(report, (str, Path)):
        path = Path(report)
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except OSError as exc:
            raise ApplyCandidateError(f"cannot read report: {path}: {exc}") from exc
        except json.JSONDecodeError as exc:
            raise ApplyCandidateError(f"invalid JSON report: {path}: {exc}") from exc
    else:
        payload = report

    if not isinstance(payload, Mapping):
        raise ApplyCandidateError("report root must be a JSON object")
    raw = payload.get("candidate_diff")
    if raw is None:
        raise ApplyCandidateError("report missing candidate_diff")
    if not isinstance(raw, Mapping):
        raise ApplyCandidateError("candidate_diff must be an object of path → text")
    if not raw:
        raise ApplyCandidateError("candidate_diff is empty")

    out: dict[str, str] = {}
    for key, body in raw.items():
        if not isinstance(key, str) or not isinstance(body, str):
            raise ApplyCandidateError(
                f"candidate_diff entries must be str→str; got {key!r} → {type(body).__name__}"
            )
        out[key] = body
    return out


def validate_and_filter_writes(
    candidate_diff: Mapping[str, str],
    *,
    allowed_files: frozenset[str] | None = None,
) -> dict[str, str]:
    """规范化路径；拒绝越权 / 非白名单；只返回允许写入的条目。"""
    allowed = allowed_files if allowed_files is not None else frozenset({EDITABLE_PLATFORM_FILE})
    if not allowed:
        raise ApplyCandidateError("allowed_files must be non-empty")

    writes: dict[str, str] = {}
    problems: list[str] = []
    for raw_key, body in candidate_diff.items():
        try:
            rel = normalize_tree_key(raw_key)
        except ValueError as exc:
            problems.append(str(exc))
            continue
        if rel in READONLY_PLATFORM_FILES:
            problems.append(f"refusing read-only platform file: {rel}")
            continue
        if rel not in allowed:
            problems.append(
                f"path not in H1 allowlist ({', '.join(sorted(allowed))}): {rel!r}"
            )
            continue
        if not body.strip():
            problems.append(f"refusing empty content for {rel}")
            continue
        writes[rel] = body if body.endswith("\n") else body + "\n"

    if problems:
        raise ApplyCandidateError("; ".join(problems))
    if not writes:
        raise ApplyCandidateError("no writable files remain after allowlist filter")
    return writes


def build_plan(
    report: Mapping[str, Any] | Path | str,
    *,
    harness_dir: Path | str | None = None,
    allowed_files: frozenset[str] | None = None,
) -> ApplyPlan:
    candidate = load_candidate_diff(report)
    writes = validate_and_filter_writes(candidate, allowed_files=allowed_files)
    target = Path(harness_dir) if harness_dir is not None else Path(default_harness_directory())
    if not target.is_dir():
        raise ApplyCandidateError(f"harness directory does not exist: {target}")
    return ApplyPlan(
        target_harness=target,
        writes=writes,
        hashes_before=platform_file_hashes(target),
    )


def format_dry_run(plan: ApplyPlan) -> str:
    lines = [
        f"dry-run: would write {len(plan.writes)} file(s) under {plan.target_harness.resolve()}",
        f"allowed_default={EDITABLE_PLATFORM_FILE}",
    ]
    for name, body in sorted(plan.writes.items()):
        before = plan.hashes_before.get(name, "<missing>")
        lines.append(f"--- {name} (sha256_before={before}) ---")
        lines.append(body.rstrip("\n"))
        lines.append(f"--- end {name} ---")
    for name in READONLY_PLATFORM_FILES:
        digest = plan.hashes_before.get(name, "<missing>")
        lines.append(f"readonly {name}: sha256={digest} (must stay unchanged)")
    return "\n".join(lines) + "\n"


def apply_plan(plan: ApplyPlan, *, dry_run: bool) -> ApplyResult:
    """执行计划。``dry_run=True`` 不写盘；否则写入 ``plan.writes``。"""
    before = dict(plan.hashes_before)
    if dry_run:
        after = dict(before)
        for name, body in plan.writes.items():
            # 预计算拟写哈希，便于 dry-run 对照，仍不触盘。
            after[name] = hashlib.sha256(body.encode("utf-8")).hexdigest()
        readonly_ok = all(before.get(n) == after.get(n) for n in READONLY_PLATFORM_FILES)
        return ApplyResult(
            dry_run=True,
            applied=False,
            writes=dict(plan.writes),
            hashes_before=before,
            hashes_after=after,
            readonly_unchanged=readonly_ok,
        )

    for name, body in plan.writes.items():
        path = plan.target_harness / name
        path.write_text(body, encoding="utf-8")

    after = platform_file_hashes(plan.target_harness)
    readonly_ok = all(before.get(n) == after.get(n) for n in READONLY_PLATFORM_FILES)
    if not readonly_ok:
        raise ApplyCandidateError(
            "readonly platform file hashes changed after apply; "
            f"before={ {n: before.get(n) for n in READONLY_PLATFORM_FILES} } "
            f"after={ {n: after.get(n) for n in READONLY_PLATFORM_FILES} }"
        )
    return ApplyResult(
        dry_run=False,
        applied=True,
        writes=dict(plan.writes),
        hashes_before=before,
        hashes_after=after,
        readonly_unchanged=readonly_ok,
    )


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "H1: human-apply H0b candidate_diff into harness/ "
            f"(default editable: {EDITABLE_PLATFORM_FILE}). "
            "Requires --dry-run, or --apply --yes. Never auto-applies."
        )
    )
    parser.add_argument(
        "report",
        type=Path,
        help="H0b JSON report path (must contain candidate_diff).",
    )
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument(
        "--dry-run",
        action="store_true",
        help="Print planned writes and hashes; do not modify disk.",
    )
    mode.add_argument(
        "--apply",
        action="store_true",
        help="Write allowed files; requires --yes.",
    )
    parser.add_argument(
        "--yes",
        action="store_true",
        help="Confirm write when used with --apply. Without it, refuse to write.",
    )
    parser.add_argument(
        "--harness-dir",
        type=Path,
        default=None,
        help="Target harness/ directory. Default: package harness/ (AGENT_HARNESS_DIR).",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)

    if args.apply and not args.yes:
        print(
            "ERROR: --apply requires --yes; refusing to write without confirmation. "
            "Use --dry-run to preview.",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT

    try:
        plan = build_plan(args.report, harness_dir=args.harness_dir)
        if args.dry_run:
            sys.stdout.write(format_dry_run(plan))
            result = apply_plan(plan, dry_run=True)
        else:
            result = apply_plan(plan, dry_run=False)
            for line in result.summary_lines():
                print(line, flush=True)
    except ApplyCandidateError as exc:
        print(f"ERROR: {exc}", file=sys.stderr, flush=True)
        return FAIL_EXIT

    if args.dry_run:
        print(
            f"ok dry-run files={sorted(result.writes)} "
            f"readonly_unchanged={result.readonly_unchanged}",
            flush=True,
        )
    elif not result.readonly_unchanged:
        print(
            "ERROR: readonly platform hashes changed after apply.",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT
    return OK_EXIT


if __name__ == "__main__":
    sys.exit(main())
