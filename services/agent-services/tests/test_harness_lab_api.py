"""Harness 只读查看页 v1 的报告端点测试（Issue #276 UoW-1）。

两层：report_store 的枚举/分类/解析单元测试（tmp 目录注入），以及
/internal/v1/evals/reports 两端点的契约测试（信封与 404 扁平错误体）。
"""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime
from pathlib import Path

from conftest import TOKEN_HEADER, make_settings
from fastapi.testclient import TestClient

from agent_services.app import create_app
from agent_services.evals import report_store

EVAL_CONTENT: dict[str, object] = {
    "model": "openai:gpt-5.6-sol",
    "generatedAt": "2026-12-03T01:02:03+00:00",
    "summary": {
        "overall": {
            "count": 24,
            "retrieval_hit": 0.9,
            "citation_precision": 0.95,
            "keyword_coverage": 0.8,
            "refusal_correct": 1.0,
            "passed": 0.75,
        },
        "byCategory": {},
    },
    "cases": [{"id": "q1", "scores": {"passed": True}}],
}

RESCORE_CONTENT: dict[str, object] = {
    "generatedBy": "agent_services.evals.rescore_baseline",
    "model": "openai:gpt-5.6-sol",
    "summary": {
        "unanswerable_count": 5,
        "original_refusal_correct_rate": 0.2,
        "current_refusal_correct_rate": 1.0,
    },
    "cases": [
        {
            "id": "u1",
            "original_refusal_correct": False,
            "current_refusal_correct": True,
        }
    ],
}

EXPERIMENT_CONTENT: dict[str, object] = {
    "experiment": "harness2-three-arm",
    "arms": {
        "A": {"metrics": {"pass_rate": 0.75, "retrieval_hit": 0.9}},
        "B": {"metrics": {"pass_rate": 0.8}},
        "C": {"metrics": {}},
    },
    "comparison": {"baseline_arm": "A"},
}

RUN_CONTENT: dict[str, object] = {
    "task_id": "task-1",
    "ok": True,
    "candidate_diff": {"harness/tool_guidance.md": "guidance"},
}


def _write(directory: Path, name: str, content: object) -> Path:
    path = directory / name
    path.write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")
    return path


def _by_name(payload: dict) -> dict[str, dict]:
    return {entry["name"]: entry for entry in payload["reports"]}


# ---------------------------------------------------------------------------
# report_store：分类矩阵
# ---------------------------------------------------------------------------


def test_list_reports_classification_matrix(tmp_path: Path) -> None:
    _write(tmp_path, "baseline.json", EVAL_CONTENT)
    _write(tmp_path, "answer-eval-20261203T010203Z.json", EVAL_CONTENT)
    _write(tmp_path, "baseline-rescore-2026-12-02.json", RESCORE_CONTENT)
    _write(tmp_path, "experiment-summary.json", EXPERIMENT_CONTENT)
    _write(tmp_path, "harness2-h0b-20261203T010203Z.json", RUN_CONTENT)
    _write(tmp_path, "mystery.json", {"foo": 1})
    _write(tmp_path, "sniffed-eval.json", {"cases": []})
    _write(tmp_path, "sniffed-experiment.json", {"arms": {}})

    entries = _by_name(report_store.list_reports(tmp_path))

    assert entries["baseline.json"]["kind"] == "eval"
    assert entries["answer-eval-20261203T010203Z.json"]["kind"] == "eval"
    assert entries["baseline-rescore-2026-12-02.json"]["kind"] == "rescore"
    assert entries["experiment-summary.json"]["kind"] == "experiment"
    assert entries["harness2-h0b-20261203T010203Z.json"]["kind"] == "run"
    assert entries["mystery.json"]["kind"] == "other"
    assert entries["sniffed-eval.json"]["kind"] == "eval"
    assert entries["sniffed-experiment.json"]["kind"] == "experiment"


def test_list_reports_skips_broken_and_non_report_files(tmp_path: Path) -> None:
    _write(tmp_path, "baseline.json", EVAL_CONTENT)
    (tmp_path / "broken.json").write_text("{not json", encoding="utf-8")
    (tmp_path / "array.json").write_text("[1, 2, 3]", encoding="utf-8")
    (tmp_path / "notes.txt").write_text(
        json.dumps(EVAL_CONTENT), encoding="utf-8"
    )

    payload = report_store.list_reports(tmp_path)

    assert [entry["name"] for entry in payload["reports"]] == ["baseline.json"]
    assert payload["truncated"] is False


def test_list_reports_missing_directory_is_empty(tmp_path: Path) -> None:
    payload = report_store.list_reports(tmp_path / "does-not-exist")
    assert payload == {"reports": [], "truncated": False}


# ---------------------------------------------------------------------------
# report_store：headline / generated_at / model / 排序 / 截断
# ---------------------------------------------------------------------------


def test_eval_headline_takes_overall_six_keys(tmp_path: Path) -> None:
    _write(tmp_path, "baseline.json", EVAL_CONTENT)
    entry = _by_name(report_store.list_reports(tmp_path))["baseline.json"]
    assert entry["headline"] == {
        "passed": 0.75,
        "refusal_correct": 1.0,
        "retrieval_hit": 0.9,
        "citation_precision": 0.95,
        "keyword_coverage": 0.8,
        "count": 24,
    }
    assert entry["model"] == "openai:gpt-5.6-sol"
    assert entry["generated_at"] == "2026-12-03T01:02:03+00:00"


def test_eval_headline_missing_keys_become_none(tmp_path: Path) -> None:
    _write(tmp_path, "answer-eval-x.json", {"cases": [], "summary": {"overall": {"passed": 0.5}}})
    entry = _by_name(report_store.list_reports(tmp_path))["answer-eval-x.json"]
    assert entry["headline"]["passed"] == 0.5
    assert entry["headline"]["refusal_correct"] is None
    assert entry["headline"]["count"] is None
    assert entry["model"] is None


def test_dataset_fingerprint_and_rule_version_producers(tmp_path: Path) -> None:
    base = {
        "cases": [{"id": "q1"}, {"id": "q2"}],
        "passRule": "rule-v1",
        "fingerprint": {"corpus": {"sha256": "abc"}, "casesFile": {"count": 2}},
        "summary": {"overall": {"passed": 0.5}},
    }
    _write(tmp_path, "answer-eval-a.json", base)
    _write(tmp_path, "answer-eval-b.json", {**base, "cases": [{"id": "q2"}, {"id": "q1"}]})
    _write(tmp_path, "answer-eval-c.json", {**base, "cases": [{"id": "q1"}, {"id": "q3"}]})
    _write(tmp_path, "answer-eval-d.json", {"cases": [], "summary": {}})
    entries = _by_name(report_store.list_reports(tmp_path))
    fp_a = entries["answer-eval-a.json"]["dataset_fingerprint"]
    assert fp_a and len(fp_a) == 64
    # 題目順序不影響指紋；題集變化指紋必變
    assert entries["answer-eval-b.json"]["dataset_fingerprint"] == fp_a
    assert entries["answer-eval-c.json"]["dataset_fingerprint"] != fp_a
    assert entries["answer-eval-a.json"]["rule_version"].startswith("passRule-")
    # 無真值來源不編造
    assert entries["answer-eval-d.json"]["dataset_fingerprint"] is None
    assert entries["answer-eval-d.json"]["rule_version"] is None


def test_experiment_headline_takes_arm_pass_rates(tmp_path: Path) -> None:
    _write(tmp_path, "experiment-summary.json", EXPERIMENT_CONTENT)
    entry = _by_name(report_store.list_reports(tmp_path))["experiment-summary.json"]
    assert entry["headline"] == {"arms": {"A": 0.75, "B": 0.8, "C": None}}


def test_non_eval_kinds_have_empty_headline(tmp_path: Path) -> None:
    _write(tmp_path, "harness2-h0b-x.json", RUN_CONTENT)
    _write(tmp_path, "baseline-rescore-2026-12-02.json", RESCORE_CONTENT)
    entries = _by_name(report_store.list_reports(tmp_path))
    assert entries["harness2-h0b-x.json"]["headline"] == {}
    assert entries["baseline-rescore-2026-12-02.json"]["headline"] == {}


def test_generated_at_falls_back_to_mtime(tmp_path: Path) -> None:
    path = _write(tmp_path, "harness2-h0b-x.json", RUN_CONTENT)
    epoch = 1_764_000_000
    os.utime(path, (epoch, epoch))
    entry = _by_name(report_store.list_reports(tmp_path))["harness2-h0b-x.json"]
    assert entry["generated_at"] == datetime.fromtimestamp(epoch, tz=UTC).isoformat()


def test_list_reports_sorted_by_generated_at_desc(tmp_path: Path) -> None:
    older = dict(EVAL_CONTENT, generatedAt="2026-12-01T00:00:00+00:00")
    newer = dict(EVAL_CONTENT, generatedAt="2026-12-03T00:00:00+00:00")
    _write(tmp_path, "answer-eval-a.json", older)
    _write(tmp_path, "answer-eval-b.json", newer)
    names = [e["name"] for e in report_store.list_reports(tmp_path)["reports"]]
    assert names == ["answer-eval-b.json", "answer-eval-a.json"]


def test_list_reports_truncates_at_max(tmp_path: Path) -> None:
    for index in range(report_store.MAX_REPORTS + 5):
        _write(tmp_path, f"answer-eval-{index:03d}.json", EVAL_CONTENT)
    payload = report_store.list_reports(tmp_path)
    assert len(payload["reports"]) == report_store.MAX_REPORTS
    assert payload["truncated"] is True


# ---------------------------------------------------------------------------
# report_store：详情（load_report）
# ---------------------------------------------------------------------------


def test_load_report_returns_full_payload(tmp_path: Path) -> None:
    content = dict(EVAL_CONTENT, extraField={"nested": [1, 2]})
    _write(tmp_path, "baseline.json", content)
    assert report_store.load_report(tmp_path, "baseline.json") == content


def test_load_report_rejects_names_outside_enumeration(tmp_path: Path) -> None:
    _write(tmp_path, "baseline.json", EVAL_CONTENT)
    assert report_store.load_report(tmp_path, "nonexistent.json") is None
    assert report_store.load_report(tmp_path, "broken.json") is None


def test_load_report_rejects_traversal_names(tmp_path: Path) -> None:
    _write(tmp_path, "baseline.json", EVAL_CONTENT)
    for bad in (
        "../baseline.json",
        "..\\baseline.json",
        "sub/baseline.json",
        "..",
        "",
        "baseline.json/extra",
    ):
        assert report_store.load_report(tmp_path, bad) is None, bad
        assert report_store.is_safe_report_name(bad) is False, bad


# ---------------------------------------------------------------------------
# 端点契约
# ---------------------------------------------------------------------------


def _client(tmp_path: Path, monkeypatch) -> TestClient:
    monkeypatch.setenv(report_store.REPORTS_DIR_ENV, str(tmp_path))
    return TestClient(create_app(make_settings()))


def test_reports_endpoint_lists_and_reads(tmp_path: Path, monkeypatch) -> None:
    _write(tmp_path, "baseline.json", EVAL_CONTENT)
    client = _client(tmp_path, monkeypatch)

    listing = client.get("/internal/v1/evals/reports", headers=TOKEN_HEADER)
    assert listing.status_code == 200
    body = listing.json()
    assert body["ok"] is True
    assert [e["name"] for e in body["data"]["reports"]] == ["baseline.json"]
    assert body["data"]["reports"][0]["kind"] == "eval"

    detail = client.get(
        "/internal/v1/evals/reports/baseline.json", headers=TOKEN_HEADER
    )
    assert detail.status_code == 200
    assert detail.json() == {"ok": True, "data": EVAL_CONTENT}


def test_reports_endpoint_missing_directory_lists_empty(
    tmp_path: Path, monkeypatch
) -> None:
    client = _client(tmp_path / "absent", monkeypatch)
    response = client.get("/internal/v1/evals/reports", headers=TOKEN_HEADER)
    assert response.status_code == 200
    assert response.json()["data"] == {"reports": [], "truncated": False}


def test_report_detail_unknown_name_is_flat_404(tmp_path: Path, monkeypatch) -> None:
    _write(tmp_path, "baseline.json", EVAL_CONTENT)
    client = _client(tmp_path, monkeypatch)
    response = client.get(
        "/internal/v1/evals/reports/nonexistent.json", headers=TOKEN_HEADER
    )
    assert response.status_code == 404
    body = response.json()
    assert body["ok"] is False
    assert body["errorCode"] == "REPORT_NOT_FOUND"
    assert "detail" not in body


def test_report_routes_are_registered() -> None:
    # internal router 以 _IncludedRouter 惰性挂载，顶层 app.routes 枚举不到；
    # 直接查 router 本体的路由表（prefix 已含在 route.path 内）。
    from agent_services.api.internal import router

    paths = {route.path for route in router.routes}
    assert "/internal/v1/evals/reports" in paths
    assert "/internal/v1/evals/reports/{name}" in paths
