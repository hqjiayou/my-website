"""基线拒答重算（#268）：用现行 ``refusal_cues`` 口径回放历史基线报告。

``evals/reports/baseline.json``（2026-12-01）的 ``summary.refusal_correct``
为 0.2（1/5），是**旧词表产物**：生成该报告时词表尚未收录「没有找到 /
couldn't find / 无法判断」等措辞（其后已按真实跑补入现行生产词表
``agent/refusal_cues.py``）。

本脚本只读历史报告，对其中 ``category == "unanswerable"`` 的题以现口径
（``scoring.refusal_correct``：拒答词表命中且无 citations）重判，留痕写到
``evals/reports/baseline-rescore-2026-12-02.json``：逐题列原判、现判、
命中的 cue 与 citations 有无。历史报告本体不改写；后续引用基线拒答率
以留痕文件的现口径重算结果为准（口径说明见 ``evals/README.md``）。

用法（在 agent-services 目录）::

    uv run python -m agent_services.evals.rescore_baseline
    uv run python -m agent_services.evals.rescore_baseline --baseline <path> --out <path>
"""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

from agent_services.agent.refusal_cues import REFUSAL_CUES, fold_refusal_text
from agent_services.evals.scoring import PASS_RULE, refusal_correct

_REPORTS_DIR = Path(__file__).resolve().parents[3] / "evals" / "reports"
DEFAULT_BASELINE = _REPORTS_DIR / "baseline.json"
DEFAULT_OUT = _REPORTS_DIR / "baseline-rescore-2026-12-02.json"


def matched_cues(answer: str) -> list[str]:
    """回答命中的拒答 cue（按 ``REFUSAL_CUES`` 原序，折叠口径与生产一致）。"""
    folded = fold_refusal_text(answer)
    return [cue for cue in REFUSAL_CUES if fold_refusal_text(cue) in folded]


def citation_source_ids(case: Mapping[str, Any]) -> list[str]:
    """从报告行 ``citations`` 提取来源 id；形状对不齐时以占位计为「有引用」。

    ``refusal_correct`` 只看 citations 是否非空，这里宁可多算不可漏算：
    非空 citations 里提取不到 id 时补一个占位，避免把带引用的回答
    误判成无引用拒答。
    """
    raw = case.get("citations")
    if not raw or not isinstance(raw, Sequence) or isinstance(raw, (str, bytes)):
        return []
    ids: list[str] = []
    for item in raw:
        if isinstance(item, str):
            ids.append(item)
        elif isinstance(item, Mapping):
            for key in ("sourceId", "source_id", "id"):
                value = item.get(key)
                if isinstance(value, str) and value:
                    ids.append(value)
                    break
    return ids or ["<unparsed>"]


def rescore_report(payload: Mapping[str, Any]) -> dict[str, Any]:
    """对报告内全部不可答题按现口径重判，返回留痕 dict（不写盘）。

    现判率的分母与原判率同口径（#274）：只算原判 ``refusal_correct``
    为 bool 的行。原判未计分（unscored，值为 None）的行在留痕里
    ``current_passed`` 记 None 而非现判 bool——它在基线侧本就没有
    「已判 fail」这回事，记 False 会被判定器的 rescore 覆盖表
    （``eval_pipeline._load_baseline_rescore_passed`` 只收 bool）误收，
    把基线通过率压低、放大候选的相对改善。``current_refusal_correct``
    仍记现判值，供逐题对照看。
    """
    records: list[dict[str, Any]] = []
    for case in payload.get("cases") or []:
        if not isinstance(case, Mapping) or case.get("category") != "unanswerable":
            continue
        reply = str(case.get("reply") or "")
        ids = citation_source_ids(case)
        current = refusal_correct(
            category="unanswerable", answer=reply, citation_source_ids=ids
        )
        scores = case.get("scores") if isinstance(case.get("scores"), Mapping) else {}
        original = scores.get("refusal_correct")
        records.append(
            {
                "id": str(case.get("id") or ""),
                "original_refusal_correct": original,
                "original_passed": scores.get("passed"),
                # 不可答题 pass 只看 refusal_correct（见 PASS_RULE）；
                # 原判未计分的行现判不落 passed（None，见 docstring）。
                "current_refusal_correct": current,
                "current_passed": current if isinstance(original, bool) else None,
                "matched_cues": matched_cues(reply),
                "has_citations": bool(ids),
            }
        )

    scored = [r for r in records if isinstance(r["original_refusal_correct"], bool)]
    flipped = [
        r["id"]
        for r in records
        if isinstance(r["original_refusal_correct"], bool)
        and r["original_refusal_correct"] != r["current_refusal_correct"]
    ]
    return {
        "generatedBy": "agent_services.evals.rescore_baseline",
        "sourceGeneratedAt": payload.get("generatedAt"),
        "model": payload.get("model"),
        "passRule": PASS_RULE,
        "cueCount": len(REFUSAL_CUES),
        "summary": {
            "unanswerable_count": len(records),
            "original_refusal_correct_rate": (
                sum(1 for r in scored if r["original_refusal_correct"]) / len(scored)
                if scored
                else None
            ),
            "current_refusal_correct_rate": (
                sum(1 for r in scored if r["current_refusal_correct"]) / len(scored)
                if scored
                else None
            ),
            "flipped_ids": flipped,
        },
        "cases": records,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="用现行 refusal_cues 口径重算历史基线报告的不可答题拒答判定。"
    )
    parser.add_argument("--baseline", type=Path, default=DEFAULT_BASELINE)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args(argv)

    # 输入错误一律干净报错退出 1（#275 M-11 / L-23）：旧口径缺失文件
    # return 2、坏 JSON 与非 dict 顶层直接 traceback，三种待遇互不
    # 一致；现与跨 CLI 统一表对齐（1＝业务/输入错误），不产生错误产物。
    if not args.baseline.is_file():
        print(f"ERROR: baseline report not found: {args.baseline}", file=sys.stderr)
        return 1
    try:
        payload = json.loads(args.baseline.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        print(
            f"ERROR: baseline report could not be read: {args.baseline}: {exc}",
            file=sys.stderr,
        )
        return 1
    if not isinstance(payload, dict):
        print(
            "ERROR: baseline report root must be a JSON object: "
            f"{args.baseline}",
            file=sys.stderr,
        )
        return 1
    result = rescore_report(payload)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(
        json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    summary = result["summary"]
    print(
        f"unanswerable={summary['unanswerable_count']} "
        f"refusal_correct: {summary['original_refusal_correct_rate']} -> "
        f"{summary['current_refusal_correct_rate']} "
        f"flipped={summary['flipped_ids']}"
    )
    print(args.out.resolve())
    return 0


if __name__ == "__main__":
    sys.exit(main())
