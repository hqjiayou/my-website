"""Issue #259 H1：人工采纳 H0b ``candidate_diff``（夹具，不依赖真模型报告）。"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest

from agent_services.evals.harness2.apply_candidate import (
    FAIL_EXIT,
    OK_EXIT,
    ApplyCandidateError,
    apply_plan,
    base_hashes_sha256,
    build_plan,
    candidate_diff_sha256,
    load_candidate_diff,
    main,
    validate_and_filter_writes,
)
from agent_services.evals.harness2.constants import EDITABLE_PLATFORM_FILE
from agent_services.evals.harness2.hashing import file_sha256, platform_file_hashes


def _write_harness(root: Path, *, guidance: str = "old guidance\n") -> Path:
    root.mkdir(parents=True, exist_ok=True)
    (root / "background.md").write_text("bg\n", encoding="utf-8")
    (root / "guardrails.md").write_text("gr\n", encoding="utf-8")
    (root / "tool_guidance.md").write_text(guidance, encoding="utf-8")
    return root


def _report(
    tmp_path: Path,
    candidate_diff: dict[str, str],
    name: str = "h0b.json",
    *,
    harness: Path | None = None,
    smoke: bool = False,
    eval_exit: int | None = 0,
    base_hashes: dict[str, str] | None = None,
) -> Path:
    path = tmp_path / name
    hashes = base_hashes
    if hashes is None and harness is not None:
        hashes = platform_file_hashes(harness)
    if hashes is None:
        hashes = {}
    payload: dict = {
        "task_id": "guidance-1",
        "k": 1,
        "ok": True,
        "smoke": smoke,
        "candidate_diff": candidate_diff,
        "production_harness_unchanged": True,
        "base_harness_hashes": hashes,
    }
    if eval_exit is not None:
        # 完整强绑定（#267）：内容哈希按报告现内容计算，acceptance 与
        # exit_code 自洽——门禁的篡改/acceptance 负向用例另行改写字段。
        payload["eval_binding"] = {
            "exit_code": eval_exit,
            "scratch_harness": "test-fixture",
            "candidate_sha256": candidate_diff_sha256(candidate_diff),
            "base_sha256": base_hashes_sha256(hashes),
            "eval_report_sha256": "0" * 64,
            "config_fingerprint": {
                "model": "function:test",
                "passRule": "fixture",
                "casesFile": {"path": "evals/golden_qa.jsonl", "count": 1},
                "corpus": {"documents": 1, "sha256": "0" * 64},
                "harnessDir": "test-fixture",
                "skills": [],
                "lessons": {"file": None, "count": 0},
                "harnessContentSha256": "0" * 64,
            },
            "case_coverage": {"total": 1, "scored": 1, "unscored": [], "blocked": []},
            # #274：apply 侧除 acceptance 外还查 judge 本体；与 stamp 的
            # 转写口径一致（acceptance 即 judge.passed）。
            "judge": {"passed": eval_exit == 0, "conditions": []},
            "acceptance": eval_exit == 0,
        }
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


def _rewrite_report(path: Path, mutate) -> None:  # type: ignore[no-untyped-def]
    payload = json.loads(path.read_text(encoding="utf-8"))
    mutate(payload)
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def test_load_candidate_diff_from_fixture(tmp_path: Path) -> None:
    body = "# Tool guidance\nnew line\n"
    report = _report(tmp_path, {EDITABLE_PLATFORM_FILE: body})
    diff = load_candidate_diff(report)
    assert diff == {EDITABLE_PLATFORM_FILE: body}


def test_validate_rejects_illegal_paths() -> None:
    with pytest.raises(ApplyCandidateError, match="escapes|allowlist|read-only"):
        validate_and_filter_writes({"../secret.md": "x\n"})

    with pytest.raises(ApplyCandidateError, match="read-only|allowlist"):
        validate_and_filter_writes({"background.md": "tamper\n"})

    with pytest.raises(ApplyCandidateError, match="allowlist"):
        validate_and_filter_writes({"skills/foo.md": "x\n"})

    with pytest.raises(ApplyCandidateError, match="read-only"):
        validate_and_filter_writes({"guardrails.md": "nope\n"})


def test_dry_run_does_not_touch_disk(tmp_path: Path) -> None:
    harness = _write_harness(tmp_path / "harness")
    before = platform_file_hashes(harness)
    guidance_before = (harness / "tool_guidance.md").read_text(encoding="utf-8")
    new_body = "# Tool guidance\napplied-by-h1\n"
    report = _report(tmp_path, {EDITABLE_PLATFORM_FILE: new_body}, harness=harness)

    code = main(
        [
            str(report),
            "--dry-run",
            "--harness-dir",
            str(harness),
        ]
    )
    assert code == OK_EXIT
    assert platform_file_hashes(harness) == before
    assert (harness / "tool_guidance.md").read_text(encoding="utf-8") == guidance_before


def test_apply_without_yes_refuses_write(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    harness = _write_harness(tmp_path / "harness")
    before = platform_file_hashes(harness)
    report = _report(
        tmp_path, {EDITABLE_PLATFORM_FILE: "# Tool guidance\nnew\n"}, harness=harness
    )

    code = main([str(report), "--apply", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "--yes" in captured.err
    assert platform_file_hashes(harness) == before


def test_apply_yes_writes_only_tool_guidance(tmp_path: Path) -> None:
    harness = _write_harness(tmp_path / "harness")
    bg_before = file_sha256(harness / "background.md")
    gr_before = file_sha256(harness / "guardrails.md")
    new_body = "# Tool guidance\nH1 applied content\n"
    report = _report(tmp_path, {EDITABLE_PLATFORM_FILE: new_body}, harness=harness)

    plan = build_plan(report, harness_dir=harness)
    result = apply_plan(plan, dry_run=False)

    assert result.applied
    assert result.readonly_unchanged
    assert result.backup_paths is not None
    assert EDITABLE_PLATFORM_FILE in result.backup_paths
    bak_path = Path(result.backup_paths[EDITABLE_PLATFORM_FILE])
    assert bak_path.is_file()
    assert harness not in bak_path.parents and bak_path.parent != harness
    assert file_sha256(harness / "background.md") == bg_before
    assert file_sha256(harness / "guardrails.md") == gr_before
    written = (harness / "tool_guidance.md").read_text(encoding="utf-8")
    assert written == new_body if new_body.endswith("\n") else new_body + "\n"
    assert "H1 applied content" in written
    expected = hashlib.sha256(written.encode("utf-8")).hexdigest()
    assert result.hashes_after[EDITABLE_PLATFORM_FILE] == expected
    assert result.hashes_before[EDITABLE_PLATFORM_FILE] != expected


def test_apply_cli_yes(tmp_path: Path) -> None:
    harness = _write_harness(tmp_path / "harness")
    before_ro = {
        "background.md": file_sha256(harness / "background.md"),
        "guardrails.md": file_sha256(harness / "guardrails.md"),
    }
    report = _report(
        tmp_path, {EDITABLE_PLATFORM_FILE: "# Tool guidance\nvia-cli\n"}, harness=harness
    )

    code = main(
        [
            str(report),
            "--apply",
            "--yes",
            "--harness-dir",
            str(harness),
        ]
    )
    assert code == OK_EXIT
    assert "via-cli" in (harness / "tool_guidance.md").read_text(encoding="utf-8")
    assert file_sha256(harness / "background.md") == before_ro["background.md"]
    assert file_sha256(harness / "guardrails.md") == before_ro["guardrails.md"]
    outside = list(harness.parent.glob(f".{harness.name}-bak-*/tool_guidance.md"))
    assert outside
    assert not list(harness.glob("tool_guidance.md.bak-*"))


def test_cli_rejects_illegal_path_in_report(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    harness = _write_harness(tmp_path / "harness")
    before = platform_file_hashes(harness)
    report = _report(
        tmp_path,
        {
            EDITABLE_PLATFORM_FILE: "# ok\n",
            "background.md": "evil\n",
        },
        harness=harness,
    )

    code = main([str(report), "--dry-run", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "ERROR" in captured.err
    assert platform_file_hashes(harness) == before


def test_cli_rejects_traversal(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    harness = _write_harness(tmp_path / "harness")
    report = _report(tmp_path, {"../outside.md": "nope\n"}, harness=harness)
    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "ERROR" in captured.err
    assert not (tmp_path / "outside.md").exists()


def test_refuse_smoke_report(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nsmoke\n"},
        harness=harness,
        smoke=True,
    )
    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "smoke" in captured.err.lower()


def test_refuse_hash_mismatch(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nnew\n"},
        harness=harness,
        base_hashes={
            "background.md": "0" * 64,
            "guardrails.md": "1" * 64,
            "tool_guidance.md": "2" * 64,
        },
    )
    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "hash mismatch" in captured.err.lower() or "mismatch" in captured.err.lower()


def test_require_eval_binding_unless_forced(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nforced\n"},
        harness=harness,
        eval_exit=None,
    )
    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "eval_binding" in captured.err

    code = main(
        [
            str(report),
            "--apply",
            "--yes",
            "--force-without-eval",
            "--harness-dir",
            str(harness),
        ]
    )
    assert code == OK_EXIT
    assert "forced" in (harness / "tool_guidance.md").read_text(encoding="utf-8")


def test_judge_failed_binding_rejected(tmp_path: Path) -> None:
    """#270：发布判定器未通过（judge.passed=False、acceptance=False）→
    H1 拒绝采纳；apply 侧消费方式不变，仍只认 acceptance is True。"""
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nnew\n"},
        harness=harness,
    )

    def mutate(payload: dict) -> None:
        payload["eval_binding"]["acceptance"] = False
        payload["eval_binding"]["judge"] = {
            "passed": False,
            "conditions": [
                {
                    "name": "key_cases_no_regression",
                    "status": "failed",
                    "detail": "pass→fail or missing: ['unans-wifi']",
                },
                {
                    "name": "latency_cost_within_limits",
                    "status": "unknown",
                    "detail": "candidate report carries no latency data",
                },
            ],
        }

    _rewrite_report(report, mutate)
    with pytest.raises(ApplyCandidateError, match="acceptance"):
        build_plan(report, harness_dir=harness)


def test_refuse_eval_binding_nonzero_exit(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    harness = _write_harness(tmp_path / "harness")
    before = (harness / "tool_guidance.md").read_text(encoding="utf-8")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nshould-not-apply\n"},
        harness=harness,
        eval_exit=3,
    )
    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "exit_code" in captured.err.lower() or "eval_binding" in captured.err
    assert (harness / "tool_guidance.md").read_text(encoding="utf-8") == before


def test_refuse_empty_candidate_diff_kept_base(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    harness = _write_harness(tmp_path / "harness")
    before = (harness / "tool_guidance.md").read_text(encoding="utf-8")
    report = _report(tmp_path, {}, harness=harness)
    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "empty" in captured.err.lower() or "kept_base" in captured.err.lower()
    assert (harness / "tool_guidance.md").read_text(encoding="utf-8") == before


def test_apply_rejects_candidate_diff_tampered_after_stamp(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """#267：盖章后改 candidate_diff 一个字节 → tamper 拒绝、零写入。"""
    harness = _write_harness(tmp_path / "harness")
    before = platform_file_hashes(harness)
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nstamped body\n"},
        harness=harness,
    )

    def _tamper(payload: dict) -> None:
        body = payload["candidate_diff"][EDITABLE_PLATFORM_FILE]
        payload["candidate_diff"][EDITABLE_PLATFORM_FILE] = body.replace(
            "stamped body", "stamped body!"
        )

    _rewrite_report(report, _tamper)

    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "tamper" in captured.err
    assert "candidate_sha256" in captured.err
    assert platform_file_hashes(harness) == before


def test_apply_rejects_base_hashes_tampered_after_stamp(tmp_path: Path) -> None:
    """#267：盖章后改 base_harness_hashes（仍与当前目标一致）→ base_sha256 拒绝。"""
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nbody\n"},
        harness=harness,
    )

    def _tamper(payload: dict) -> None:
        # 删掉一个只读文件的基线项：与当前目标的全等校验仍过（只比报告
        # 里有的项），但与盖章时的 base_sha256 对不上。
        payload["base_harness_hashes"].pop("background.md")

    _rewrite_report(report, _tamper)

    with pytest.raises(ApplyCandidateError, match="base_sha256"):
        build_plan(report, harness_dir=harness)


def test_apply_rejects_acceptance_false(tmp_path: Path) -> None:
    """#267：哈希全对但 acceptance 非 True（评测不干净）→ 拒绝。"""
    harness = _write_harness(tmp_path / "harness")
    before = platform_file_hashes(harness)
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nbody\n"},
        harness=harness,
    )
    _rewrite_report(
        report, lambda payload: payload["eval_binding"].__setitem__("acceptance", False)
    )

    with pytest.raises(ApplyCandidateError, match="acceptance"):
        build_plan(report, harness_dir=harness)
    assert platform_file_hashes(harness) == before


def test_apply_rejects_legacy_binding_without_judge(tmp_path: Path) -> None:
    """#274：#270 之前盖章的 binding 无 judge 字段（acceptance 即便为
    True）→ 拒绝，须重跑 eval_pipeline 重新盖章。"""
    harness = _write_harness(tmp_path / "harness")
    before = platform_file_hashes(harness)
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nbody\n"},
        harness=harness,
    )
    _rewrite_report(report, lambda payload: payload["eval_binding"].pop("judge"))

    with pytest.raises(ApplyCandidateError, match="release judge verdict"):
        build_plan(report, harness_dir=harness)
    assert platform_file_hashes(harness) == before


def test_apply_rejects_nonpassing_judge_despite_acceptance_true(
    tmp_path: Path,
) -> None:
    """#274：手工构造 acceptance=True 但 judge.passed=False 的不一致
    binding → 以 judge verdict 本体为准拒绝。"""
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nbody\n"},
        harness=harness,
    )

    def mutate(payload: dict) -> None:
        payload["eval_binding"]["judge"] = {"passed": False, "conditions": []}
        payload["eval_binding"]["acceptance"] = True

    _rewrite_report(report, mutate)
    with pytest.raises(ApplyCandidateError, match="release judge verdict"):
        build_plan(report, harness_dir=harness)


def test_apply_plan_refuses_when_target_drifts_after_plan(tmp_path: Path) -> None:
    """#267：plan 构造后目标被改 → execute 抛错且零写入（不落候选、不建备份）。"""
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\ncandidate body\n"},
        harness=harness,
    )
    plan = build_plan(report, harness_dir=harness)
    (harness / "tool_guidance.md").write_text(
        "drifted by someone else\n", encoding="utf-8"
    )

    with pytest.raises(ApplyCandidateError, match="drift"):
        apply_plan(plan, dry_run=False)

    assert (harness / "tool_guidance.md").read_text(encoding="utf-8") == (
        "drifted by someone else\n"
    )
    assert not list(tmp_path.glob(f".{harness.name}-bak-*"))
    assert not (tmp_path / ".harness-apply.lock").exists()


def test_apply_refuses_when_lock_file_exists(tmp_path: Path) -> None:
    """#267：锁文件已存在 → 拒绝写入，且不删别人的锁。"""
    harness = _write_harness(tmp_path / "harness")
    before = platform_file_hashes(harness)
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\ncandidate body\n"},
        harness=harness,
    )
    plan = build_plan(report, harness_dir=harness)
    lock = tmp_path / ".harness-apply.lock"
    lock.write_text("pid=999999\n", encoding="utf-8")

    with pytest.raises(ApplyCandidateError, match="lock"):
        apply_plan(plan, dry_run=False)

    assert platform_file_hashes(harness) == before
    assert lock.exists()


def test_apply_releases_lock_after_success(tmp_path: Path) -> None:
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\ncandidate body\n"},
        harness=harness,
    )
    plan = build_plan(report, harness_dir=harness)
    result = apply_plan(plan, dry_run=False)
    assert result.applied
    assert not (tmp_path / ".harness-apply.lock").exists()


def test_rollback_restores_bytes_after_apply(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """#267：apply 后 --rollback → 目标文件字节与 apply 前逐字节一致。"""
    harness = _write_harness(tmp_path / "harness", guidance="original guidance\n")
    names = ("background.md", "guardrails.md", "tool_guidance.md")
    original = {name: (harness / name).read_bytes() for name in names}
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nreplacement body\n"},
        harness=harness,
    )

    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    assert code == OK_EXIT
    assert (harness / "tool_guidance.md").read_bytes() != original["tool_guidance.md"]
    backups = list(tmp_path.glob(f".{harness.name}-bak-*"))
    assert len(backups) == 1
    capsys.readouterr()

    code = main(["--rollback", str(backups[0]), "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == OK_EXIT
    expected_sha = hashlib.sha256(original["tool_guidance.md"]).hexdigest()
    assert f"rollback tool_guidance.md: sha256={expected_sha}" in captured.out
    for name, data in original.items():
        assert (harness / name).read_bytes() == data


def test_rollback_rejects_missing_or_empty_backup_dir(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    harness = _write_harness(tmp_path / "harness")
    code = main(
        ["--rollback", str(tmp_path / "no-such-dir"), "--harness-dir", str(harness)]
    )
    assert code == FAIL_EXIT

    empty = tmp_path / "empty-bak"
    empty.mkdir()
    code = main(["--rollback", str(empty), "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "ERROR" in captured.err


def test_rollback_mutually_exclusive_with_report(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nbody\n"},
        harness=harness,
    )
    backup = tmp_path / "bak"
    backup.mkdir()
    (backup / "tool_guidance.md").write_text("old\n", encoding="utf-8")

    code = main(
        [str(report), "--rollback", str(backup), "--harness-dir", str(harness)]
    )
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "mutually exclusive" in captured.err
    assert (harness / "tool_guidance.md").read_text(encoding="utf-8") == "old guidance\n"


def test_production_chat_sources_do_not_import_harness2() -> None:
    """C′ 门闩：生产 chat 装配路径不得加载 harness2 / evals.harness2。"""
    root = Path(__file__).resolve().parents[1] / "src" / "agent_services"
    forbidden = ("harness2", "evals.harness2", "litellm")
    scanned = 0
    for rel in ("agent", "api"):
        for path in (root / rel).rglob("*.py"):
            scanned += 1
            text = path.read_text(encoding="utf-8")
            for needle in forbidden:
                assert needle not in text, f"{path.relative_to(root)} contains {needle!r}"
    assert scanned > 0


def test_apply_lock_records_pid_and_created(tmp_path: Path) -> None:
    """#273 D3：锁文件含 pid 与 created（ISO 时间），供争用方判断来历。"""
    import os

    from agent_services.evals.harness2.apply_candidate import (
        _acquire_apply_lock,
        _release_apply_lock,
    )

    harness = _write_harness(tmp_path / "harness")
    lock_path, fd = _acquire_apply_lock(harness)
    try:
        content = lock_path.read_text(encoding="utf-8")
    finally:
        _release_apply_lock(lock_path, fd)
    assert f"pid={os.getpid()}" in content
    assert "created=" in content
    assert not lock_path.exists()


def test_apply_lock_contention_error_includes_existing_content(
    tmp_path: Path,
) -> None:
    """#273 D3：争用报错带出既有锁内容，而不只有路径。"""
    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\ncandidate body\n"},
        harness=harness,
    )
    plan = build_plan(report, harness_dir=harness)
    lock = tmp_path / ".harness-apply.lock"
    lock.write_text(
        "pid=424242\ncreated=2026-01-01T00:00:00+00:00\n", encoding="utf-8"
    )

    with pytest.raises(ApplyCandidateError) as excinfo:
        apply_plan(plan, dry_run=False)

    assert "424242" in str(excinfo.value)
    assert lock.exists()


def test_force_unlock_removes_stale_lock_then_apply_proceeds(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """#273 D3：--force-unlock 打印锁内容并删除，之后 apply 可正常进行。"""
    harness = _write_harness(tmp_path / "harness")
    lock = tmp_path / ".harness-apply.lock"
    lock.write_text(
        "pid=424242\ncreated=2026-01-01T00:00:00+00:00\n", encoding="utf-8"
    )

    code = main(["--force-unlock", "--harness-dir", str(harness)])
    assert code == OK_EXIT
    out = capsys.readouterr().out
    assert "424242" in out
    assert not lock.exists()

    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\ncandidate body\n"},
        harness=harness,
    )
    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    assert code == OK_EXIT
    assert (harness / "tool_guidance.md").read_text(encoding="utf-8") == (
        "# Tool guidance\ncandidate body\n"
    )


def test_force_unlock_without_lock_fails(tmp_path: Path) -> None:
    """#273 D3：无锁时 --force-unlock 报错退出非零，不静默成功。"""
    harness = _write_harness(tmp_path / "harness")
    code = main(["--force-unlock", "--harness-dir", str(harness)])
    assert code == FAIL_EXIT


def test_force_unlock_mutually_exclusive_with_report_and_rollback(
    tmp_path: Path,
) -> None:
    """#273 D3：--force-unlock 与 report / --rollback 互斥，且不删锁。"""
    harness = _write_harness(tmp_path / "harness")
    lock = tmp_path / ".harness-apply.lock"
    lock.write_text("pid=424242\n", encoding="utf-8")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\ncandidate body\n"},
        harness=harness,
    )
    assert (
        main([str(report), "--force-unlock", "--harness-dir", str(harness)])
        == FAIL_EXIT
    )
    assert (
        main(
            [
                "--force-unlock",
                "--rollback",
                str(tmp_path),
                "--harness-dir",
                str(harness),
            ]
        )
        == FAIL_EXIT
    )
    assert lock.exists()


def test_apply_backup_dir_name_carries_milliseconds(tmp_path: Path) -> None:
    """备份目录戳带毫秒（#275 L-05）：同秒两次顺序 apply 不再同名覆写。"""
    import re

    harness = _write_harness(tmp_path / "harness")
    report = _report(
        tmp_path,
        {EDITABLE_PLATFORM_FILE: "# Tool guidance\nnew\n"},
        harness=harness,
    )
    code = main([str(report), "--apply", "--yes", "--harness-dir", str(harness)])
    assert code == OK_EXIT
    backups = list(tmp_path.glob(f".{harness.name}-bak-*"))
    assert len(backups) == 1
    assert re.search(r"-bak-\d{8}T\d{6}\.\d{3}Z$", backups[0].name)


def test_rollback_takes_apply_lock(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """rollback 取锁（#275 L-06）：有锁时拒绝且零写入；成功后锁被释放。"""
    harness = _write_harness(tmp_path / "harness")
    backup = tmp_path / "bak"
    backup.mkdir()
    (backup / "tool_guidance.md").write_text("old\n", encoding="utf-8")

    lock = tmp_path / ".harness-apply.lock"
    lock.write_text("pid=999\ncreated=fixture\n", encoding="utf-8")
    code = main(["--rollback", str(backup), "--harness-dir", str(harness)])
    captured = capsys.readouterr()
    assert code == FAIL_EXIT
    assert "apply lock already exists" in captured.err
    assert (harness / "tool_guidance.md").read_text(encoding="utf-8") == (
        "old guidance\n"
    )

    lock.unlink()
    code = main(["--rollback", str(backup), "--harness-dir", str(harness)])
    assert code == OK_EXIT
    assert (harness / "tool_guidance.md").read_text(encoding="utf-8") == "old\n"
    assert not lock.exists()
