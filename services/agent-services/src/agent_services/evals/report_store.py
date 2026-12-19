"""报告仓库（只读）：枚举 / 分类 / 解析 ``evals/reports`` 目录（Issue #276 UoW-1）。

供内部端点 ``GET /internal/v1/evals/reports[/{name}]`` 使用，是后台
「实验与评测」页（Harness 只读查看页 v1）的数据面。本模块只读本地磁盘，
不写任何文件、不改评测管线行为。

分类口径（设计稿 R4）：文件名模式优先、内容嗅探兜底，不认识的归
``other`` 照常列出、不隐藏。内容嗅探里 rescore 留痕的结构标记优先于
``cases``（留痕本身也带 cases，先判 cases 会把留痕误分到 eval）。

容错口径：单个文件 JSON 损坏 / 顶层非 dict / 读失败，只跳过该文件，
枚举绝不因一个坏文件整体失败；目录不存在返回空清单、不报错。
"""

from __future__ import annotations

import hashlib
import json
import os
import re
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

MAX_REPORTS = 200
REPORTS_DIR_ENV = "AGENT_EVALS_REPORTS_DIR"

_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_EVAL_HEADLINE_KEYS = (
    "passed",
    "refusal_correct",
    "retrieval_hit",
    "citation_precision",
    "keyword_coverage",
    "count",
)


def default_reports_dir() -> Path:
    """包内默认报告目录（与 ``rescore_baseline._REPORTS_DIR`` 同口径）。"""
    return Path(__file__).resolve().parents[3] / "evals" / "reports"


def resolve_reports_dir(override: str | Path | None = None) -> Path:
    """报告目录解析：显式参数 > 环境变量 ``AGENT_EVALS_REPORTS_DIR`` > 包内默认。

    Settings 暂无报告目录字段，覆盖面就落在这里（与 ``_skills_dir`` 的
    「配置优先、包内默认兜底」同口径，只是配置载体是 env 而非 Settings）。
    """
    if override is not None and str(override).strip():
        return Path(override)
    env = os.environ.get(REPORTS_DIR_ENV, "").strip()
    if env:
        return Path(env)
    return default_reports_dir()


def is_safe_report_name(name: str) -> bool:
    """详情端点的名字白名单：只许单段文件名，拒绝 ``..`` 与任何路径分隔符。"""
    return bool(name) and ".." not in name and _NAME_RE.match(name) is not None


def _is_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _has_rescore_marker(data: Mapping[str, Any]) -> bool:
    """rescore 留痕结构标记：``generatedBy`` 指向 rescore 模块，或 summary 带原判率。"""
    generated_by = data.get("generatedBy")
    if isinstance(generated_by, str) and "rescore" in generated_by:
        return True
    summary = data.get("summary")
    return isinstance(summary, Mapping) and "original_refusal_correct_rate" in summary


def _classify_by_content(data: Mapping[str, Any]) -> str:
    if _has_rescore_marker(data):
        return "rescore"
    if isinstance(data.get("arms"), Mapping):
        return "experiment"
    if isinstance(data.get("cases"), list):
        return "eval"
    if isinstance(data.get("candidate_diff"), Mapping):
        return "run"
    return "other"


def classify_report(name: str, data: Mapping[str, Any]) -> str:
    """kind 分类：文件名模式优先，其余（含 baseline*）走内容嗅探。"""
    if name == "experiment-summary.json":
        return "experiment"
    if name.startswith("answer-eval-"):
        return "eval"
    if name.startswith("harness2-h0b-"):
        return "run"
    return _classify_by_content(data)


def _eval_headline(data: Mapping[str, Any]) -> dict[str, Any]:
    summary = data.get("summary")
    overall = summary.get("overall") if isinstance(summary, Mapping) else None
    if not isinstance(overall, Mapping):
        return {key: None for key in _EVAL_HEADLINE_KEYS}
    return {
        key: (overall.get(key) if _is_number(overall.get(key)) else None)
        for key in _EVAL_HEADLINE_KEYS
    }


def _experiment_headline(data: Mapping[str, Any]) -> dict[str, Any]:
    arms = data.get("arms")
    rates: dict[str, Any] = {}
    if isinstance(arms, Mapping):
        for arm, payload in arms.items():
            rate: Any = None
            if isinstance(payload, Mapping):
                metrics = payload.get("metrics")
                if isinstance(metrics, Mapping) and _is_number(metrics.get("pass_rate")):
                    rate = metrics["pass_rate"]
            rates[str(arm)] = rate
    return {"arms": rates}


def _dataset_fingerprint(data: Mapping[str, Any]) -> str | None:
    """數據集指紋（真值生產者）：題目 id 集 + 報告自帶 fingerprint 的 corpus/casesFile。

    任一來源缺失仍以現有真值算；全無（無 cases 且無 fingerprint）回 None，
    前端據此判不可比，絕不編造。
    """
    parts: list[str] = []
    cases = data.get("cases")
    if isinstance(cases, list):
        ids = sorted(
            str(case["id"]) for case in cases if isinstance(case, Mapping) and case.get("id")
        )
        if ids:
            parts.append("cases:" + ",".join(ids))
    fingerprint = data.get("fingerprint")
    if isinstance(fingerprint, Mapping):
        corpus = fingerprint.get("corpus")
        if isinstance(corpus, Mapping) and isinstance(corpus.get("sha256"), str):
            parts.append("corpus:" + corpus["sha256"])
        cases_file = fingerprint.get("casesFile")
        if isinstance(cases_file, Mapping) and isinstance(cases_file.get("count"), int):
            parts.append(f"casesFileCount:{cases_file['count']}")
    if not parts:
        return None
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()


def _rule_version(data: Mapping[str, Any]) -> str | None:
    """評測規則版本：passRule 原文的 sha256 前 16 位；無 passRule 回 None。"""
    rule = data.get("passRule")
    if not isinstance(rule, str) or not rule.strip():
        return None
    return "passRule-" + hashlib.sha256(rule.encode("utf-8")).hexdigest()[:16]


def _headline_for(kind: str, data: Mapping[str, Any]) -> dict[str, Any]:
    if kind == "eval":
        return _eval_headline(data)
    if kind == "experiment":
        return _experiment_headline(data)
    return {}


def _parse_iso_epoch(raw: str, fallback: float) -> float:
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return fallback
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.timestamp()


def _iter_parsed_reports(root: Path) -> list[tuple[Path, dict[str, Any]]]:
    """目录内可解析的报告（顶层 dict 的 .json）；坏文件静默跳过。"""
    parsed: list[tuple[Path, dict[str, Any]]] = []
    if not root.is_dir():
        return parsed
    for path in sorted(root.glob("*.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, ValueError):
            continue
        if isinstance(data, dict):
            parsed.append((path, data))
    return parsed


def list_reports(reports_dir: str | Path) -> dict[str, Any]:
    """枚举报告目录 → ``{"reports": [...], "truncated": bool}``。

    每项 ``{name, kind, generated_at, model, headline, dataset_fingerprint, rule_version}``；按 generated_at
    降序（同刻按文件名），超过 ``MAX_REPORTS`` 截断并置 ``truncated``。
    """
    root = Path(reports_dir)
    entries: list[tuple[float, str, dict[str, Any]]] = []
    for path, data in _iter_parsed_reports(root):
        try:
            mtime = path.stat().st_mtime
        except OSError:
            continue
        raw_generated = data.get("generatedAt")
        if isinstance(raw_generated, str) and raw_generated.strip():
            generated_at = raw_generated
            sort_key = _parse_iso_epoch(raw_generated, mtime)
        else:
            generated_at = datetime.fromtimestamp(mtime, tz=UTC).isoformat()
            sort_key = mtime
        model = data.get("model")
        kind = classify_report(path.name, data)
        entries.append(
            (
                sort_key,
                path.name,
                {
                    "name": path.name,
                    "kind": kind,
                    "generated_at": generated_at,
                    "model": model if isinstance(model, str) else None,
                    "headline": _headline_for(kind, data),
                    "dataset_fingerprint": _dataset_fingerprint(data),
                    "rule_version": _rule_version(data),
                },
            )
        )
    entries.sort(key=lambda item: (-item[0], item[1]))
    truncated = len(entries) > MAX_REPORTS
    return {
        "reports": [entry for _key, _name, entry in entries[:MAX_REPORTS]],
        "truncated": truncated,
    }


def load_report(reports_dir: str | Path, name: str) -> dict[str, Any] | None:
    """按名取单份报告全量 JSON（透传解析结果，不裁剪字段）。

    名字不安全、或不在枚举集合内（R5：只接受枚举结果中的名字）、或
    读取失败，一律返回 None（端点侧转 404）。
    """
    if not is_safe_report_name(name):
        return None
    root = Path(reports_dir)
    for path, data in _iter_parsed_reports(root):
        if path.name == name:
            return data
    return None
