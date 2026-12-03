"""Harness² H1 CLI：人工确认后将 H0b ``candidate_diff`` 写入生产 ``harness/``。

默认只允许写 ``tool_guidance.md``。无 ``--apply --yes`` 不写盘；``--dry-run``
只打印拟写内容与哈希对照。不进生产 chat，不自动 apply。

退出码（#275 M-11）：本 CLI 只有 0 成功／1 失败两档——没有 BLOCKED
与回归语义，用法错误与业务失败同归 1。跨 CLI 对照表见 evals/README。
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
    PLATFORM_FILES,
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
    forced_without_eval: bool = False


@dataclass(frozen=True)
class ApplyResult:
    dry_run: bool
    applied: bool
    writes: dict[str, str]
    hashes_before: dict[str, str]
    hashes_after: dict[str, str]
    readonly_unchanged: bool
    backup_paths: dict[str, str] | None = None
    forced_without_eval: bool = False

    def summary_lines(self) -> list[str]:
        mode = "dry-run" if self.dry_run else ("applied" if self.applied else "no-op")
        lines = [
            f"mode={mode}",
            f"files={sorted(self.writes)}",
            f"readonly_unchanged={self.readonly_unchanged}",
        ]
        if self.forced_without_eval:
            lines.append("forced_without_eval=True (eval_binding gate bypassed)")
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


def canonical_mapping_sha256(payload: Mapping[str, Any]) -> str:
    """映射的规范化序列化 sha256（#267）：键排序、``ensure_ascii=False``、UTF-8。

    stamp（eval_pipeline）与 verify（本模块门禁）共用同一算法：同一内容
    必然同哈希，任一字节改动必然不同——这是防篡改绑定的锚点。
    """
    text = json.dumps(payload, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def candidate_diff_sha256(candidate_diff: Mapping[str, Any]) -> str:
    """``candidate_diff`` 的内容哈希：被评测的候选正文变了，哈希必变。"""
    return canonical_mapping_sha256(candidate_diff)


def base_hashes_sha256(base_harness_hashes: Mapping[str, Any]) -> str:
    """``base_harness_hashes`` 的内容哈希：绑定声称的基线一组哈希本身。"""
    return canonical_mapping_sha256(base_harness_hashes)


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
    """H1 门禁：拒 smoke、空 diff、基线哈希漂移；默认要求强绑定 eval_binding。

    强绑定（#267）：``exit_code==0`` 之外，还须 binding 的
    ``candidate_sha256`` / ``base_sha256`` 与报告现内容重算全等（盖章后
    改一个字节即 tamper 拒绝），且 ``acceptance is True``（评测侧判定：
    无 unscored / blocked、指纹完整）。#274 起再查判定器 verdict 本体：
    ``binding.judge.passed is True``——``acceptance`` 只是它的转写，手工
    构造 acceptance=true 而无 judge（或 judge 未过）的 binding 在此被
    拒；#270 之前盖章、无 judge 字段的旧 binding 同样被拒，须重跑
    eval_pipeline 重新盖章。``--force-without-eval`` 是唯一旁路，跳过
    binding 全部校验。
    """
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

    stamped_candidate = binding.get("candidate_sha256")
    actual_candidate = candidate_diff_sha256(raw_diff)
    if stamped_candidate != actual_candidate:
        raise ApplyCandidateError(
            "eval_binding.candidate_sha256 mismatch: candidate_diff does not "
            "match the content that was evaluated "
            f"(tamper check failed; stamped={str(stamped_candidate)[:12]}… "
            f"recomputed={actual_candidate[:12]}…; re-run eval_pipeline)"
        )
    stamped_base = binding.get("base_sha256")
    actual_base = base_hashes_sha256(expected)
    if stamped_base != actual_base:
        raise ApplyCandidateError(
            "eval_binding.base_sha256 mismatch: base_harness_hashes does not "
            "match the baseline that was evaluated "
            f"(tamper check failed; stamped={str(stamped_base)[:12]}… "
            f"recomputed={actual_base[:12]}…; re-run eval_pipeline)"
        )
    if binding.get("acceptance") is not True:
        raise ApplyCandidateError(
            "eval_binding.acceptance is not true: the eval run was not a clean "
            "pass (unscored/blocked cases or incomplete fingerprint); "
            "refusing to apply (re-run eval_pipeline or pass --force-without-eval)"
        )
    judge = binding.get("judge")
    if not isinstance(judge, Mapping) or judge.get("passed") is not True:
        raise ApplyCandidateError(
            "missing/non-passing release judge verdict: eval_binding.judge "
            "is absent or judge.passed is not true; refusing to apply "
            "(re-run eval_pipeline or pass --force-without-eval)"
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
        forced_without_eval=bool(force_without_eval and not skip_adoption_gates),
    )


def format_dry_run(plan: ApplyPlan) -> str:
    lines = [
        f"dry-run: would write {len(plan.writes)} file(s) under {plan.target_harness.resolve()}",
        f"allowed_default={EDITABLE_PLATFORM_FILE}",
        f"smoke={plan.report_smoke}",
    ]
    if plan.forced_without_eval:
        lines.append("forced_without_eval=True (eval_binding gate bypassed)")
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


_APPLY_LOCK_NAME = ".harness-apply.lock"


def _read_lock_content(lock_path: Path) -> str:
    """读锁文件内容供报错/诊断；读不到时注明，不抛错。"""
    try:
        return lock_path.read_text(encoding="utf-8", errors="replace").strip()
    except OSError as exc:
        return f"<unreadable: {exc}>"


def _acquire_apply_lock(target_harness: Path) -> tuple[Path, int]:
    """在目标同级以 ``O_CREAT|O_EXCL`` 抢锁；已存在即拒绝并发 apply（#267）。

    锁文件写 ``pid`` 与 ``created``（UTC ISO 时间），供争用方判断锁的
    来历；争用报错带出既有锁内容（#273 D3）。崩溃残留的陈旧锁用
    ``--force-unlock`` 人工清除，不自动抢占。
    """
    lock_path = target_harness.parent / _APPLY_LOCK_NAME
    try:
        fd = os.open(lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError as exc:
        raise ApplyCandidateError(
            f"apply lock already exists: {lock_path} "
            "(another apply in progress or a stale lock; refusing to write; "
            f"lock content: {_read_lock_content(lock_path)}; "
            "if the holder is gone, clear it with --force-unlock)"
        ) from exc
    created = datetime.now(timezone.utc).isoformat()
    os.write(fd, f"pid={os.getpid()}\ncreated={created}\n".encode("utf-8"))
    return lock_path, fd


def force_unlock(target_harness: Path) -> str:
    """删除目标同级的 apply 锁，返回被删锁的内容（#273 D3）。

    只供人工在确认持锁进程已死后经 ``--force-unlock`` 调用；无锁时
    抛 ``ApplyCandidateError``，不静默成功。
    """
    lock_path = Path(target_harness).parent / _APPLY_LOCK_NAME
    if not lock_path.is_file():
        raise ApplyCandidateError(f"no apply lock to remove: {lock_path}")
    content = _read_lock_content(lock_path)
    lock_path.unlink()
    return content


def _release_apply_lock(lock_path: Path, fd: int) -> None:
    try:
        os.close(fd)
    finally:
        lock_path.unlink(missing_ok=True)


def apply_plan(plan: ApplyPlan, *, dry_run: bool) -> ApplyResult:
    """执行计划。``dry_run=True`` 不写盘、不加锁；否则加锁→漂移复核→备份→原子写。"""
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
            forced_without_eval=plan.forced_without_eval,
        )

    lock_path, lock_fd = _acquire_apply_lock(plan.target_harness)
    try:
        # 写盘前漂移复核（#267）：plan 构造后目标被改 → 抛错且零写入。
        current = platform_file_hashes(plan.target_harness)
        if current != before:
            raise ApplyCandidateError(
                "harness hashes drifted between plan and apply; refusing to "
                f"write anything (plan={before} current={current}; "
                "rebuild the plan against the current harness)"
            )

        # 备份戳带毫秒（#275 L-05）：秒级同名会让同秒两次顺序 apply 的
        # 第二次备份覆写第一次，此后 --rollback 该路径恢复的便不是它
        # 声称的那次 apply 前状态。
        now = datetime.now(timezone.utc)
        stamp = now.strftime("%Y%m%dT%H%M%S") + f".{now.microsecond // 1000:03d}Z"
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
            forced_without_eval=plan.forced_without_eval,
        )
    finally:
        _release_apply_lock(lock_path, lock_fd)


def _atomic_write_bytes(path: Path, data: bytes) -> None:
    """字节级原子写（回滚用）：不经文本编解码，保证与备份字节全等。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{path.name}.",
        suffix=".tmp",
        dir=str(path.parent),
    )
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def rollback_from_backup(
    backup_dir: Path | str,
    *,
    harness_dir: Path | str,
) -> list[tuple[str, str]]:
    """把 apply 前备份目录内的平台文件逐个原子写回目标 harness（#267）。

    返回 ``[(文件名, 恢复后 sha256), ...]``（按文件名排序）。备份目录
    不存在 / 为空 / 含非平台文件，一律报错且不写任何文件。
    """
    backup_root = Path(backup_dir)
    if not backup_root.is_dir():
        raise ApplyCandidateError(f"backup directory does not exist: {backup_root}")
    entries = sorted(p for p in backup_root.iterdir() if p.is_file())
    if not entries:
        raise ApplyCandidateError(f"backup directory is empty: {backup_root}")
    unexpected = [p.name for p in entries if p.name not in PLATFORM_FILES]
    if unexpected:
        raise ApplyCandidateError(
            f"backup directory contains non-platform files {unexpected}; "
            f"refusing rollback from {backup_root}"
        )
    target = Path(harness_dir)
    if not target.is_dir():
        raise ApplyCandidateError(f"harness directory does not exist: {target}")
    restored: list[tuple[str, str]] = []
    for entry in entries:
        data = entry.read_bytes()
        _atomic_write_bytes(target / entry.name, data)
        restored.append((entry.name, hashlib.sha256(data).hexdigest()))
    return restored


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=(
            "H1: human-apply H0b candidate_diff into harness/ "
            f"(default editable: {EDITABLE_PLATFORM_FILE}). "
            "Requires --dry-run, or --apply --yes. Never auto-applies. "
            "Or restore a previous apply with --rollback <backup_dir>."
        )
    )
    parser.add_argument(
        "report",
        type=Path,
        nargs="?",
        default=None,
        help="H0b JSON report path (must contain candidate_diff). "
        "Omit when using --rollback.",
    )
    parser.add_argument(
        "--rollback",
        type=Path,
        default=None,
        help="Restore platform files from an apply backup directory "
        "(the .<harness>-bak-<stamp> directory printed by a previous "
        "--apply) into --harness-dir. Mutually exclusive with report / "
        "--dry-run / --apply.",
    )
    mode = parser.add_mutually_exclusive_group(required=False)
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
            "Bypass the eval_binding gate entirely (tests / emergency only). "
            "Default requires a strongly bound eval_binding (exit_code==0, "
            "content hashes matching, acceptance true)."
        ),
    )
    parser.add_argument(
        "--force-unlock",
        action="store_true",
        help=(
            "Print and remove a stale apply lock (.harness-apply.lock next "
            "to --harness-dir) left behind by a crashed apply, then exit. "
            "Mutually exclusive with report / --rollback / --dry-run / "
            "--apply. Errors when no lock exists."
        ),
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = _parser().parse_args(argv)

    if args.force_unlock:
        if (
            args.report is not None
            or args.rollback is not None
            or args.dry_run
            or args.apply
        ):
            print(
                "ERROR: --force-unlock is mutually exclusive with a report "
                "argument and with --rollback / --dry-run / --apply.",
                file=sys.stderr,
                flush=True,
            )
            return FAIL_EXIT
        target = (
            args.harness_dir
            if args.harness_dir is not None
            else Path(default_harness_directory())
        )
        try:
            content = force_unlock(target)
        except ApplyCandidateError as exc:
            print(f"ERROR: {exc}", file=sys.stderr, flush=True)
            return FAIL_EXIT
        print(f"removed apply lock next to {target.resolve()}:", flush=True)
        print(content, flush=True)
        return OK_EXIT

    if args.rollback is not None:
        if args.report is not None or args.dry_run or args.apply:
            print(
                "ERROR: --rollback is mutually exclusive with a report "
                "argument and with --dry-run / --apply.",
                file=sys.stderr,
                flush=True,
            )
            return FAIL_EXIT
        target = (
            args.harness_dir
            if args.harness_dir is not None
            else Path(default_harness_directory())
        )
        # rollback 同样取 apply 锁（#275 L-06）：与并发 apply 互斥，锁
        # 纪律与写入路径一致。--force-unlock 与 --rollback 同传时已在
        # 上方 force-unlock 分支先行报错，不会走到这里误删他锁。
        try:
            lock_path, lock_fd = _acquire_apply_lock(target)
            try:
                restored = rollback_from_backup(args.rollback, harness_dir=target)
            finally:
                _release_apply_lock(lock_path, lock_fd)
        except ApplyCandidateError as exc:
            print(f"ERROR: {exc}", file=sys.stderr, flush=True)
            return FAIL_EXIT
        for name, digest in restored:
            print(f"rollback {name}: sha256={digest}", flush=True)
        print(
            f"ok rollback files={[name for name, _ in restored]} "
            f"target={target.resolve()}",
            flush=True,
        )
        return OK_EXIT

    if args.report is None:
        print(
            "ERROR: a report path is required (or use --rollback <backup_dir>).",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT
    if not args.dry_run and not args.apply:
        print(
            "ERROR: choose --dry-run or --apply --yes (or --rollback).",
            file=sys.stderr,
            flush=True,
        )
        return FAIL_EXIT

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
