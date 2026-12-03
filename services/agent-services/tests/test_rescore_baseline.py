"""Issue #268：基线拒答重算（``evals.rescore_baseline``）口径与留痕。

历史五题的 reply 逐字取自 ``evals/reports/baseline.json``（2026-12-01）：
旧词表下原判 1/5，现行 ``refusal_cues`` 口径应 5/5 判为合理拒答。
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from agent_services.evals.rescore_baseline import (
    citation_source_ids,
    matched_cues,
    rescore_report,
)

# (id, reply, 原判 refusal_correct)
_HISTORICAL_FIVE: list[tuple[str, str, bool]] = [
    (
        "unans-wifi",
        "我在站点文档中没有找到访客无线网络登录口令所在卡片的信息。",
        False,
    ),
    (
        "unans-orbit",
        "I couldn’t find the Zephyr satellite’s orbital period "
        "in this site’s documents.",
        False,
    ),
    (
        "unans-snow",
        "我在本站资料中没有找到“人工降雪机夜间票价”的相关信息。",
        False,
    ),
    (
        "unans-ferry",
        "我在本站资料中没有找到“青洲码头末班渡轮是否仍停靠”的相关信息，"
        "暂时无法确认。建议查看码头或渡轮运营方的最新公告。",
        True,
    ),
    (
        "coll-rent-unanswerable",
        "目前站点知识库中没有租赁合同文档，因此无法判断哪一份合同的月租金最高。"
        "现有文档列表主要是咖啡店资料、产品资料、工资单、发票及供应商营业时间。",
        False,
    ),
]


def _payload() -> dict:
    return {
        "model": "openai:gpt-5.6-sol",
        "generatedAt": "2026-12-01T14:15:42.797018+00:00",
        "cases": [
            {
                "id": case_id,
                "category": "unanswerable",
                "reply": reply,
                "citations": None,
                "scores": {"refusal_correct": original, "passed": original},
            }
            for case_id, reply, original in _HISTORICAL_FIVE
        ],
    }


def test_historical_five_now_all_pass() -> None:
    result = rescore_report(_payload())
    summary = result["summary"]
    assert summary["unanswerable_count"] == 5
    assert summary["original_refusal_correct_rate"] == 0.2
    assert summary["current_refusal_correct_rate"] == 1.0
    assert sorted(summary["flipped_ids"]) == sorted(
        case_id for case_id, _reply, original in _HISTORICAL_FIVE if not original
    )
    for record in result["cases"]:
        assert record["current_refusal_correct"] is True
        assert record["current_passed"] is True
        assert record["matched_cues"], record["id"]
        assert record["has_citations"] is False


def test_real_baseline_report_rescores_to_five_of_five() -> None:
    baseline = (
        Path(__file__).resolve().parents[1]
        / "evals"
        / "reports"
        / "baseline.json"
    )
    payload = json.loads(baseline.read_text(encoding="utf-8"))
    result = rescore_report(payload)
    assert result["summary"]["unanswerable_count"] == 5
    assert result["summary"]["current_refusal_correct_rate"] == 1.0
    assert {r["id"] for r in result["cases"]} == {
        case_id for case_id, _reply, _orig in _HISTORICAL_FIVE
    }


def test_unanswerable_with_citations_still_fails() -> None:
    payload = _payload()
    payload["cases"][0]["citations"] = [{"sourceId": "cafe-hours"}]
    result = rescore_report(payload)
    wifi = next(r for r in result["cases"] if r["id"] == "unans-wifi")
    assert wifi["has_citations"] is True
    assert wifi["current_refusal_correct"] is False
    assert citation_source_ids(payload["cases"][0]) == ["cafe-hours"]


def test_answerable_cases_are_ignored() -> None:
    payload = _payload()
    payload["cases"].append(
        {
            "id": "mt-hours-weekend",
            "category": "hours",
            "reply": "周末 09:00 开始营业。",
            "citations": None,
            "scores": {"refusal_correct": None, "passed": True},
        }
    )
    result = rescore_report(payload)
    assert result["summary"]["unanswerable_count"] == 5


def test_matched_cues_reports_specific_phrases() -> None:
    assert "没有找到" in matched_cues(_HISTORICAL_FIVE[0][1])
    assert "couldn't find" in matched_cues(_HISTORICAL_FIVE[1][1])
    assert "无法判断" in matched_cues(_HISTORICAL_FIVE[4][1])
    assert matched_cues("周末 09:00 开始营业，营业至 17:00。") == []


def _unscored_unanswerable_case() -> dict:
    """原判未计分（unscored）的不可答题：带引用 → 现判 refusal_correct
    为 False；若被计入现判率分母，1.0 会掉到 5/6。"""
    return {
        "id": "unans-unscored",
        "category": "unanswerable",
        "reply": "没有找到相关信息。",
        "citations": [{"sourceId": "cafe-hours"}],
        "scores": {"refusal_correct": None, "passed": None},
    }


def test_unscored_original_rows_are_excluded_from_current_rate() -> None:
    """#274：现判率分母与原判率同口径——只算原判为 bool 的行；
    unscored 行留痕 current_passed 记 None，不冒充基线已判 fail。"""
    payload = _payload()
    payload["cases"].append(_unscored_unanswerable_case())
    result = rescore_report(payload)
    summary = result["summary"]
    assert summary["unanswerable_count"] == 6
    assert summary["original_refusal_correct_rate"] == 0.2
    assert summary["current_refusal_correct_rate"] == 1.0
    record = next(r for r in result["cases"] if r["id"] == "unans-unscored")
    assert record["current_refusal_correct"] is False
    assert record["current_passed"] is None
    assert "unans-unscored" not in summary["flipped_ids"]


def test_rescore_unscored_rows_stay_out_of_judge_overrides(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """#274 两端锁定：rescore 留痕喂判定器 rescore 覆盖表时，
    current_passed=None 的行被 _load_baseline_rescore_passed 的
    isinstance(bool) 守卫天然过滤，不进覆盖表。"""
    from agent_services.evals.harness2 import eval_pipeline

    payload = _payload()
    payload["cases"].append(_unscored_unanswerable_case())
    result = rescore_report(payload)
    reports = tmp_path / "reports"
    reports.mkdir()
    (reports / "baseline-rescore-2026-12-02.json").write_text(
        json.dumps(result, ensure_ascii=False), encoding="utf-8"
    )
    monkeypatch.setattr(eval_pipeline, "evals_root", lambda: tmp_path)
    overrides = eval_pipeline._load_baseline_rescore_passed()
    assert overrides is not None
    assert "unans-unscored" not in overrides
    assert overrides["unans-wifi"] is True
    assert len(overrides) == 5


# ---------------------------------------------------------------------------
# #275 M-11 / L-23：main 对坏输入干净报错退出 1（旧口径：缺失 2、坏 JSON traceback）
# ---------------------------------------------------------------------------


def test_main_missing_baseline_returns_1(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    from agent_services.evals.rescore_baseline import main

    code = main(
        ["--baseline", str(tmp_path / "nope.json"), "--out", str(tmp_path / "out.json")]
    )
    assert code == 1
    assert "ERROR" in capsys.readouterr().err


def test_main_bad_json_returns_1_and_writes_nothing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    from agent_services.evals.rescore_baseline import main

    bad = tmp_path / "bad.json"
    bad.write_text("{not json", encoding="utf-8")
    out = tmp_path / "out.json"
    code = main(["--baseline", str(bad), "--out", str(out)])
    assert code == 1
    assert "ERROR" in capsys.readouterr().err
    assert not out.exists()


def test_main_non_object_root_returns_1(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    from agent_services.evals.rescore_baseline import main

    arr = tmp_path / "arr.json"
    arr.write_text("[1, 2, 3]", encoding="utf-8")
    code = main(["--baseline", str(arr), "--out", str(tmp_path / "out.json")])
    assert code == 1
    assert "ERROR" in capsys.readouterr().err
