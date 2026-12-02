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
    build_plan,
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
        payload["eval_binding"] = {"exit_code": eval_exit}
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path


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
