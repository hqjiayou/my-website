"""V3-R 检索分段 profiling：embedding→vector→lexical→fusion→rerank。"""

from __future__ import annotations

import json

import pytest

from agent_services.evals.profile_retrieval import (
    PROFILE_SEGMENTS,
    NEXT_PRIORITY_HINT,
    ProfileBlocked,
    percentile,
    profile_report_to_dict,
    run_retrieval_profile,
    summarize_segment_ms,
)


def test_profile_segments_cover_pipeline_order() -> None:
    assert PROFILE_SEGMENTS == (
        "embedding",
        "vector",
        "lexical",
        "fusion",
        "rerank",
    )


def test_percentile_p50_p95() -> None:
    samples = [10.0, 20.0, 30.0, 40.0, 50.0, 60.0, 70.0, 80.0, 90.0, 100.0]
    assert percentile(samples, 50) == 55.0
    assert percentile(samples, 95) == 95.5


def test_summarize_segment_ms_includes_p50_p95() -> None:
    summary = summarize_segment_ms([1.0, 2.0, 3.0, 4.0])
    assert summary["p50_ms"] == percentile([1.0, 2.0, 3.0, 4.0], 50)
    assert summary["p95_ms"] == percentile([1.0, 2.0, 3.0, 4.0], 95)
    assert summary["samples_ms"] == [1.0, 2.0, 3.0, 4.0]


async def test_mock_profile_returns_all_segments_and_hint() -> None:
    report = await run_retrieval_profile(mode="mock", iterations=3)
    assert report.mode == "mock"
    assert report.iterations == 3
    assert report.blocked is False
    assert set(report.segments) == set(PROFILE_SEGMENTS)
    for name in PROFILE_SEGMENTS:
        stats = report.segments[name]
        assert len(stats["samples_ms"]) == 3
        assert "p50_ms" in stats
        assert "p95_ms" in stats
        assert stats["p50_ms"] >= 0
        assert stats["p95_ms"] >= stats["p50_ms"]
    assert report.next_priority_hint == NEXT_PRIORITY_HINT
    payload = profile_report_to_dict(report)
    assert payload["segments"]["embedding"]["p50_ms"] is not None
    assert "nextPriorityHint" in payload


async def test_live_without_dsn_is_honest_blocked() -> None:
    with pytest.raises(ProfileBlocked, match="RETRIEVAL_DATABASE_URL"):
        await run_retrieval_profile(mode="live", iterations=1, database_url="")


def test_cli_mock_prints_json(capsys: pytest.CaptureFixture[str]) -> None:
    from agent_services.evals.profile_retrieval import main

    code = main(["--mode", "mock", "--iterations", "2", "--format", "json"])
    assert code == 0
    out = capsys.readouterr().out
    payload = json.loads(out)
    assert payload["mode"] == "mock"
    assert set(payload["segments"]) == set(PROFILE_SEGMENTS)
    assert payload["nextPriorityHint"] == NEXT_PRIORITY_HINT


def test_cli_live_without_dsn_exits_blocked(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    from agent_services.evals.profile_retrieval import main

    monkeypatch.delenv("RETRIEVAL_DATABASE_URL", raising=False)
    code = main(["--mode", "live", "--iterations", "1"])
    assert code == 2
    err = capsys.readouterr().err
    assert "BLOCKED" in err
    assert "RETRIEVAL_DATABASE_URL" in err
