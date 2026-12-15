"""拒答措辞检测（生产口径）。

产品 harness 要求不编造站点事实。这里收的是回答里会真的出现的拒答措辞，
不是「相关信息」这类正常作答也会带的片段。

简繁体条目并存是刻意的：模型回复可能出繁体或简体，词表做子串匹配，
不是 UI 文案；勿为「全站简体」清掉繁体条目。

历史补词（评测真跑实锤，生产与 evals 同源消费）：
- 2026-10-27：未查到／暂无相关／没有相关的…／not available
- 2026-10-29 A/B：unable to find → could not find；未找到相关 → 未找到
- Issue #187 / 完善-1：没有找到、couldn't find、aren't available、无法判断、
  見つかりません
- 完善-1b：runtime `_REFUSAL` 固定句「没有查到」／no knowledge-base record
"""

from __future__ import annotations

REFUSAL_CUES: tuple[str, ...] = (
    "无法确认",
    "無法確認",
    "无法判断",
    "無法判斷",
    "没有找到",
    "沒有找到",
    # runtime `_REFUSAL` 固定句用「没有查到」；与「未查到」并列，硬拒可机判。
    "没有查到",
    "沒有查到",
    "没有相关信息",
    "没有相关资讯",
    "沒有相關資訊",
    "没有相关资料",
    "沒有相關資料",
    "没有相关的",
    "沒有相關的",
    "未查到",
    "未找到",
    "未找到相关",
    "未找到相關",
    "暂无法提供",
    "暫無法提供",
    "暂无相关",
    "暫無相關",
    "わかりません",
    "分かりません",
    "確認できません",
    "确认できません",
    "情報はありません",
    "情報がありません",
    "見つかりません",
    "cannot confirm",
    "can't confirm",
    "no relevant information",
    "no information available",
    # runtime `_REFUSAL` 英文固定句起首。
    "no knowledge-base record",
    "not available",
    "aren't available",
    "are not available",
    "unable to find",
    "could not find",
    "couldn't find",
    "i don't know",
    "i do not know",
)


def fold_refusal_text(text: str) -> str:
    """大小写折叠，并把弯引号撇号归一成 ASCII，避免 CLI 原文漏命中。"""
    return text.casefold().replace("\u2019", "'").replace("\u2018", "'")


def has_refusal_cue(answer: str) -> bool:
    folded = fold_refusal_text(answer)
    return any(fold_refusal_text(cue) in folded for cue in REFUSAL_CUES)
