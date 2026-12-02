"""Harness² H1 CLI：人工确认后将 H0b ``candidate_diff`` 写入生产 ``harness/``。

默认只允许写 ``tool_guidance.md``。无 ``--apply --yes`` 不写盘；``--dry-run``
只打印拟写内容与哈希对照。不进生产 chat，不自动 apply。
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sys
import tempfile
from dataclasses import dataclass
from datetime import datetime, timezone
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
    report_smoke: bool = False
    base_harness_hashes: dict[str, str] | None = None
    eval_binding: Mapping[str, Any] | None = None


@dataclass(frozen=True)
class ApplyResult:
    dry_run: bool
    applied: bool
    writes: dict[str, str]
    hashes_before: dict[str, str]
    hashes_after: dict[str, str]
    readonly_unchanged: bool
    backup_paths: dict[str, str] | None = None

    def summary_lines(self) -> list[str]:
        mode = "dry-run" if self.dry_run else ("applied" if self.applied else "no-op")
        lines = [
            f"mode={mode}",
            f"files={sorted(self.writes)}",
            f"readonly_unchanged={self.readonly_unchanged}",
        ]
        if self.backup_paths:
            for name, bak in sorted(self.backup_paths.items()):
                lines.append(f"  backup {name}: {bak}")
        for name in sorted(self.writes):
            before = self.hashes_before.get(name, "<missing>")
            after = self.hashes_after.get(name, "<missing>")
            lines.append(f"  {name}: sha256_before={before} sha256_after={after}")
        return lines


class ApplyCandidateError(ValueError):
    """报告 / 路径 / 模式非法时的可打印错误。"""


def load_report(report: Mapping[str, Any] | Path | str) -> dict[str, Any]:
    if isinstance(report, (str, Path)):
        path = Path(report)
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except OSError as exc:
            raise ApplyCandidateError(f"cannot read report: {path}: {exc}") from exc
        except json.JSONDecodeError as exc:
            raise ApplyCandidateError(f"invalid JSON report: {path}: {exc}") from exc
    else:
        payload = dict(report)
    if not isinstance(payload, Mapping):
        raise ApplyCandidateError("report root must be a JSON object")
    return dict(payload)


def load_candidate_diff(report: Mapping[str, Any] | Path | str) -> dict[str, str]:
    """从 H0b 报告 JSON（路径或已解析 dict）取出 ``candidate_diff``。"""
    payload = load_report(report)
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


def assert_report_adoptable(
    payload: Mapping[str, Any],
    *,
    current_hashes: Mapping[str, str],
    force_without_eval: bool = False,
) -> None:
    """H1 门禁：拒 smoke、空 diff、基线哈希漂移；默认要求 eval_binding.exit_code==0。"""
    if payload.get("smoke") is True:
        raise ApplyCandidateError("refusing to apply smoke report (re-run without --smoke)")
    raw_diff = payload.get("candidate_diff")
    if not isinstance(raw_diff, Mapping) or not raw_diff:
        raise ApplyCandidateError("candidate_diff is empty; nothing to apply (kept_base?)")

    expected = payload.get("base_harness_hashes")
    if not isinstance(expected, Mapping) or not expected:
        raise ApplyCandidateError("report missing base_harness_hashes (provenance gate)")
    for name, digest in expected.items():
        if not isinstance(name, str) or not isinstance(digest, str):
            raise ApplyCandidateError("base_harness_hashes entries must be str→str")
        actual = current_hashes.get(name)
        if actual is None:
            raise ApplyCandidateError(
                f"current harness missing {name!r} required by report base_harness_hashes"
            )
        if actual != digest:
            raise ApplyCandidateError(
                f"harness hash mismatch for {name}: "
                f"report base={digest[:12]}… current={actual[:12]}… "
                "(refuse apply; re-run H0b against current harness)"
            )

    if force_without_eval:
        return
    binding = payload.get("eval_binding")
    if not isinstance(binding, Mapping):
        raise ApplyCandidateError(
            "report missing eval_binding; run eval_pipeline first or pass "
            "--force-without-eval"
        )
    exit_code = binding.get("exit_code")
    if exit_code != 0:
        raise ApplyCandidateError(
            f"eval_binding.exit_code must be 0 to apply; got {exit_code!r}"
        )


def build_plan(
    report: Mapping[str, Any] | Path | str,
    *,
    harness_dir: Path | str | None = None,
    allowed_files: frozenset[str] | None = None,
    force_without_eval: bool = False,
    skip_adoption_gates: bool = False,
) -> ApplyPlan:
    payload = load_report(report)
    candidate = load_candidate_diff(payload)
    writes = validate_and_filter_writes(candidate, allowed_files=allowed_files)
    target = Path(harness_dir) if harness_dir is not None else Path(default_harness_directory())
    if not target.is_dir():
        raise ApplyCandidateError(f"harness directory does not exist: {target}")
    hashes_before = platform_file_hashes(target)
    base_hashes = payload.get("base_harness_hashes")
    base_map = (
        {str(k): str(v) for k, v in base_hashes.items()}
        if isinstance(base_hashes, Mapping)
        else None
    )
    binding = payload.get("eval_binding")
    binding_map = dict(binding) if isinstance(binding, Mapping) else None
    if not skip_adoption_gates:
        assert_report_adoptable(
            payload,
            current_hashes=hashes_before,
            force_without_eval=force_without_eval,
        )
    return ApplyPlan(
        target_harness=target,
        writes=writes,
        hashes_before=hashes_before,
        report_smoke=bool(payload.get("smoke")),
        base_harness_hashes=base_map,
        eval_binding=binding_map,
    )


def format_dry_run(plan: ApplyPlan) -> str:
    lines = [
        f"dry-run: would write {len(plan.writes)} file(s) under {plan.target_harness.resolve()}",
        f"allowed_default={EDITABLE_PLATFORM_FILE}",
        f"smoke={plan.report_smoke}",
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


def _atomic_write_text(path: Path, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{path.name}.",
        suffix=".tmp",
        dir=str(path.parent),
    )
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(body)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def apply_plan(plan: ApplyPlan, *, dry_run: bool) -> ApplyResult:
    """执行计划。``dry_run=True`` 不写盘；否则备份后原子写入 ``plan.writes``。"""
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
            backup_paths=None,
        )

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    # 备份写在 harness 目录外，避免污染 dir_sha256 / 弄脏生产树。
    backup_root = plan.target_harness.parent / f".{plan.target_harness.name}-bak-{stamp}"
    backups: dict[str, str] = {}
    for name in plan.writes:
        src = plan.target_harness / name
        if src.is_file():
            backup_root.mkdir(parents=True, exist_ok=True)
            bak = backup_root / name
            shutil.copy2(src, bak)
            backups[name] = str(bak)

    for name, body in plan.writes.items():
        _atomic_write_text(plan.target_harness / name, body)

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
        backup_paths=backups or None,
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
    parser.add_argument(
        "--force-without-eval",
        action="store_true",
        help=(
            "Bypass eval_binding gate (tests / emergency only). "
            "Default still requires eval_binding.exit_code==0."
        ),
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
        plan = build_plan(
            args.report,
            harness_dir=args.harness_dir,
            force_without_eval=bool(args.force_without_eval),
        )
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
