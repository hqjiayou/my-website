"""检索管线分段 profiling（V3-R 首包）。

对 ``embedding → vector → lexical → fusion → rerank`` 分段计时，输出 p50/p95。
默认 ``--mode mock``（dry-run，无 PG）；``--mode live`` 无
``RETRIEVAL_DATABASE_URL`` 时诚实 ``BLOCKED``（退出码 2）。

本模块是离线工具，**不**改生产 ``RetrievalService.search`` 默认行为；
分段编排复用生产纯函数与 store/embedder 接口，仅在本脚本内计时。

用法（在 agent-services 目录）::

    uv run python -m agent_services.evals.profile_retrieval
    uv run python -m agent_services.evals.profile_retrieval --mode mock --iterations 20
    uv run python -m agent_services.evals.profile_retrieval --mode live --iterations 10
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import sys
import time
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from pydantic_ai.messages import ModelMessage, ModelResponse, TextPart
from pydantic_ai.models.function import AgentInfo, FunctionModel

from agent_services.retrieval.service import (
    DEFAULT_MIN_SCORE,
    DEFAULT_SCORE_RATIO_FLOOR,
    DEFAULT_TOP_K,
    LEXICAL_CANDIDATE_LIMIT,
    RetrievalService,
    _ranked_hits,
    apply_min_score,
    apply_per_source_cap,
    apply_score_ratio_floor,
    query_terms,
)
from agent_services.retrieval.store import RetrievedChunk

PROFILE_SEGMENTS = ("embedding", "vector", "lexical", "fusion", "rerank")

# 下一优先单变量建议：先看本 profile 哪段 p95 占主导，再只动那一项。
NEXT_PRIORITY_HINT = (
    "下一优先单变量：先看本 profile 哪段 p95 占主导——"
    "embedding 偏高则优先查询向量复用；vector/lexical 偏高则有界并发/"
    "候选窗口；rerank 偏高则收紧 max_candidates 或超时。"
)

_MOCK_QUERY = "XJ-900 maintenance schedule"
_MOCK_BASE_ID = "profile-base"
_MOCK_TOP_K = 2
_MOCK_EMBEDDING_MODEL = "profile-mock"


class ProfileBlocked(RuntimeError):
    """live 模式缺 PG / 缺嵌入等诚实阻断。"""


@dataclass(frozen=True)
class SegmentTimings:
    """单次检索各段耗时（毫秒）。"""

    embedding_ms: float
    vector_ms: float
    lexical_ms: float
    fusion_ms: float
    rerank_ms: float

    def as_dict(self) -> dict[str, float]:
        return {
            "embedding": self.embedding_ms,
            "vector": self.vector_ms,
            "lexical": self.lexical_ms,
            "fusion": self.fusion_ms,
            "rerank": self.rerank_ms,
        }


@dataclass
class ProfileReport:
    mode: str
    iterations: int
    segments: dict[str, dict[str, Any]]
    next_priority_hint: str = NEXT_PRIORITY_HINT
    blocked: bool = False
    samples: list[SegmentTimings] = field(default_factory=list)


class _MockEmbedder:
    """确定性假嵌入；只服务 profiling dry-run。"""

    def __init__(self, dims: int = 3) -> None:
        self._dims = dims

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [[0.1 + (index * 0.01), 0.2, 0.3][: self._dims] for index, _ in enumerate(texts)]

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return await self.embed(texts)

    async def embed_query(self, text: str) -> list[float]:
        vectors = await self.embed([text])
        return vectors[0]


class _MockStore:
    """in-memory store：向量与词法都返回足够候选，保证 fusion/rerank 有工作量。"""

    def __init__(self) -> None:
        self._chunks = [
            RetrievedChunk("kb:a", 0, "model XJ-900 maintenance schedule weekly", 0.91),
            RetrievedChunk("kb:b", 0, "XJ-900 torque specs and oil grade", 0.82),
            RetrievedChunk("kb:c", 0, "general workshop safety checklist", 0.55),
            RetrievedChunk("kb:d", 0, "unrelated cafe roast guide", 0.21),
            RetrievedChunk("kb:e", 0, "XJ-900 spare parts catalog", 0.74),
        ]

    async def search(
        self, *, base_id: str, embedding: list[float], top_k: int, embedding_model: str = ""
    ) -> list[RetrievedChunk]:
        del embedding, embedding_model
        return [chunk.with_base_id(base_id) for chunk in self._chunks[:top_k]]

    async def search_lexical(
        self,
        *,
        base_id: str,
        tokens: list[str],
        limit: int,
        embedding_models: list[str] | None = None,
    ) -> list[RetrievedChunk]:
        del embedding_models
        if not tokens:
            return []
        hits = [
            RetrievedChunk("kb:a", 0, "model XJ-900 maintenance schedule weekly", 2.0),
            RetrievedChunk("kb:e", 0, "XJ-900 spare parts catalog", 1.0),
        ]
        return [chunk.with_base_id(base_id) for chunk in hits[:limit]]

    async def close(self) -> None:
        return None


def percentile(samples: Sequence[float], pct: float) -> float:
    """线性插值百分位。空序列返回 0。"""
    if not samples:
        return 0.0
    if pct <= 0:
        return float(min(samples))
    if pct >= 100:
        return float(max(samples))
    ordered = sorted(float(value) for value in samples)
    if len(ordered) == 1:
        return ordered[0]
    rank = (pct / 100.0) * (len(ordered) - 1)
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return ordered[low]
    weight = rank - low
    return ordered[low] * (1.0 - weight) + ordered[high] * weight


def summarize_segment_ms(samples_ms: Sequence[float]) -> dict[str, Any]:
    values = [float(value) for value in samples_ms]
    return {
        "p50_ms": percentile(values, 50),
        "p95_ms": percentile(values, 95),
        "samples_ms": values,
    }


def profile_report_to_dict(report: ProfileReport) -> dict[str, Any]:
    return {
        "mode": report.mode,
        "iterations": report.iterations,
        "blocked": report.blocked,
        "segments": report.segments,
        "nextPriorityHint": report.next_priority_hint,
    }


def format_segment_table(report: ProfileReport) -> str:
    """人类可读 p50/p95 表。"""
    lines = [
        f"mode={report.mode} iterations={report.iterations}",
        f"{'segment':<12} {'p50_ms':>12} {'p95_ms':>12}",
        "-" * 38,
    ]
    for name in PROFILE_SEGMENTS:
        stats = report.segments[name]
        lines.append(
            f"{name:<12} {stats['p50_ms']:>12.3f} {stats['p95_ms']:>12.3f}"
        )
    lines.append("")
    lines.append(report.next_priority_hint)
    return "\n".join(lines) + "\n"


def _rerank_function_model() -> FunctionModel:
    def reorder(_messages: list[ModelMessage], _info: AgentInfo) -> ModelResponse:
        # 候选编号 1-based；返回足以触发重排解析的数组。
        return ModelResponse(parts=[TextPart(content="[2, 1, 3, 4, 5]")])

    return FunctionModel(reorder)


async def profile_search_once(
    *,
    embedder: Any,
    store: Any,
    query: str,
    base_id: str,
    top_k: int = DEFAULT_TOP_K,
    min_score: float = DEFAULT_MIN_SCORE,
    score_ratio_floor: float = DEFAULT_SCORE_RATIO_FLOOR,
    max_chunks_per_source: int = 2,
    embedding_model: str = _MOCK_EMBEDDING_MODEL,
    service: RetrievalService | None = None,
) -> tuple[SegmentTimings, list[RetrievedChunk]]:
    """按生产单类路径分段执行并计时。不改 RetrievalService.search。"""
    t0 = time.perf_counter()
    embedding = await embedder.embed_query(query)
    embedding_ms = (time.perf_counter() - t0) * 1000.0

    t0 = time.perf_counter()
    raw_vector = await store.search(
        base_id=base_id,
        embedding=embedding,
        top_k=top_k,
        embedding_model=embedding_model,
    )
    vector_hits = apply_min_score(raw_vector, min_score)
    vector_ms = (time.perf_counter() - t0) * 1000.0

    t0 = time.perf_counter()
    terms = query_terms(query)
    if terms:
        lexical_hits = await store.search_lexical(
            base_id=base_id,
            tokens=terms,
            limit=LEXICAL_CANDIDATE_LIMIT,
            embedding_models=[embedding_model],
        )
    else:
        lexical_hits = []
    lexical_ms = (time.perf_counter() - t0) * 1000.0

    t0 = time.perf_counter()
    fused = apply_per_source_cap(
        apply_score_ratio_floor(
            _ranked_hits(vector_hits, lexical_hits, terms),
            score_ratio_floor,
        ),
        max_chunks_per_source,
    )
    fusion_ms = (time.perf_counter() - t0) * 1000.0

    t0 = time.perf_counter()
    if service is None:
        ordered = fused[:top_k]
    else:
        ordered = await service._finish_with_rerank(  # noqa: SLF001 — 离线 profiling 复用收尾
            fused, query=query, top_k=top_k, model_selection=None
        )
    rerank_ms = (time.perf_counter() - t0) * 1000.0

    timings = SegmentTimings(
        embedding_ms=embedding_ms,
        vector_ms=vector_ms,
        lexical_ms=lexical_ms,
        fusion_ms=fusion_ms,
        rerank_ms=rerank_ms,
    )
    return timings, ordered


def _build_mock_stack() -> tuple[Any, Any, RetrievalService]:
    embedder = _MockEmbedder()
    store = _MockStore()
    # vector top_k 用更大窗口，保证 fused 候选 > top_k，从而触发 rerank。
    service = RetrievalService(
        embedder,
        store,
        min_score=0.0,
        score_ratio_floor=0.0,
        max_chunks_per_source=4,
        rerank_enabled=True,
        rerank_model=_rerank_function_model(),
        rerank_max_candidates=8,
        embedding_model=_MOCK_EMBEDDING_MODEL,
    )
    return embedder, store, service


def _resolve_live_stack(
    *,
    database_url: str | None,
) -> tuple[Any, Any, RetrievalService]:
    dsn = (database_url if database_url is not None else os.environ.get("RETRIEVAL_DATABASE_URL", "")).strip()
    if not dsn:
        raise ProfileBlocked(
            "BLOCKED: RETRIEVAL_DATABASE_URL is missing; "
            "use --mode mock for dry-run without Postgres."
        )
    from agent_services.config import Settings
    from agent_services.retrieval.embeddings import create_embedding_client
    from agent_services.retrieval.store import PgVectorRetrievalStore

    settings = Settings()
    embedder, blocked = create_embedding_client(settings)
    if embedder is None:
        reason = blocked or "embedding client is not configured"
        raise ProfileBlocked(f"BLOCKED: {reason}")
    store = PgVectorRetrievalStore(
        dsn,
        dimensions=settings.ai_embedding_dimensions,
        hnsw_ef_search=settings.retrieval_hnsw_ef_search,
        legacy_embedding_model=settings.ai_embedding_model,
    )
    service = RetrievalService(
        embedder,
        store,
        min_score=settings.retrieval_min_score,
        score_ratio_floor=settings.retrieval_score_ratio_floor,
        max_chunks_per_source=settings.retrieval_max_chunks_per_source,
        settings=settings,
        embedding_model=settings.ai_embedding_model,
    )
    return embedder, store, service


async def run_retrieval_profile(
    *,
    mode: str = "mock",
    iterations: int = 5,
    query: str = _MOCK_QUERY,
    base_id: str = _MOCK_BASE_ID,
    top_k: int = _MOCK_TOP_K,
    database_url: str | None = None,
) -> ProfileReport:
    """跑 N 次分段计时，汇总 p50/p95。

    ``mode=mock``：内存假嵌入/假 store（无 PG）。
    ``mode=live``：真实 PG + 进程嵌入配置；缺 DSN/嵌入 → ``ProfileBlocked``。
    """
    normalized = mode.strip().lower()
    if normalized in {"dry-run", "dryrun"}:
        normalized = "mock"
    if normalized not in {"mock", "live"}:
        raise ValueError(f"unsupported mode: {mode!r} (expected mock|live)")
    if iterations < 1:
        raise ValueError("iterations must be >= 1")

    samples: list[SegmentTimings] = []
    if normalized == "mock":
        embedder, store, service = _build_mock_stack()
        try:
            for _ in range(iterations):
                timings, _hits = await _profile_mock_once(
                    embedder=embedder,
                    store=store,
                    service=service,
                    query=query,
                    base_id=base_id,
                    top_k=top_k,
                )
                samples.append(timings)
        finally:
            await store.close()
    else:
        embedder, store, service = _resolve_live_stack(database_url=database_url)
        embedding_model = service._embedding_model or _MOCK_EMBEDDING_MODEL  # noqa: SLF001
        try:
            for _ in range(iterations):
                timings, _hits = await profile_search_once(
                    embedder=embedder,
                    store=store,
                    query=query,
                    base_id=base_id,
                    top_k=top_k,
                    min_score=service._min_score,  # noqa: SLF001
                    score_ratio_floor=service._score_ratio_floor,  # noqa: SLF001
                    max_chunks_per_source=service._max_chunks_per_source,  # noqa: SLF001
                    embedding_model=embedding_model,
                    service=service,
                )
                samples.append(timings)
        finally:
            await store.close()
            embed_close = getattr(embedder, "aclose", None)
            if embed_close is not None:
                await embed_close()

    by_segment: dict[str, list[float]] = {name: [] for name in PROFILE_SEGMENTS}
    for sample in samples:
        for name, value in sample.as_dict().items():
            by_segment[name].append(value)

    return ProfileReport(
        mode=normalized,
        iterations=iterations,
        segments={name: summarize_segment_ms(by_segment[name]) for name in PROFILE_SEGMENTS},
        samples=samples,
    )


async def _profile_mock_once(
    *,
    embedder: Any,
    store: Any,
    service: RetrievalService,
    query: str,
    base_id: str,
    top_k: int,
) -> tuple[SegmentTimings, list[RetrievedChunk]]:
    """mock 专用：向量取更大窗口，rerank finish 用请求 top_k。"""
    vector_window = max(top_k * 3, 5)

    t0 = time.perf_counter()
    embedding = await embedder.embed_query(query)
    embedding_ms = (time.perf_counter() - t0) * 1000.0

    t0 = time.perf_counter()
    raw_vector = await store.search(
        base_id=base_id,
        embedding=embedding,
        top_k=vector_window,
        embedding_model=_MOCK_EMBEDDING_MODEL,
    )
    vector_hits = apply_min_score(raw_vector, 0.0)
    vector_ms = (time.perf_counter() - t0) * 1000.0

    t0 = time.perf_counter()
    terms = query_terms(query)
    lexical_hits = (
        await store.search_lexical(
            base_id=base_id,
            tokens=terms,
            limit=LEXICAL_CANDIDATE_LIMIT,
            embedding_models=[_MOCK_EMBEDDING_MODEL],
        )
        if terms
        else []
    )
    lexical_ms = (time.perf_counter() - t0) * 1000.0

    t0 = time.perf_counter()
    fused = apply_per_source_cap(
        apply_score_ratio_floor(_ranked_hits(vector_hits, lexical_hits, terms), 0.0),
        4,
    )
    fusion_ms = (time.perf_counter() - t0) * 1000.0

    t0 = time.perf_counter()
    ordered = await service._finish_with_rerank(  # noqa: SLF001
        fused, query=query, top_k=top_k, model_selection=None
    )
    rerank_ms = (time.perf_counter() - t0) * 1000.0

    return (
        SegmentTimings(
            embedding_ms=embedding_ms,
            vector_ms=vector_ms,
            lexical_ms=lexical_ms,
            fusion_ms=fusion_ms,
            rerank_ms=rerank_ms,
        ),
        ordered,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Profile retrieval stages: embedding→vector→lexical→fusion→rerank"
    )
    parser.add_argument(
        "--mode",
        choices=("mock", "live", "dry-run"),
        default="mock",
        help="mock/dry-run = in-memory (default); live = real PG (BLOCKED if unset)",
    )
    parser.add_argument("--iterations", type=int, default=5)
    parser.add_argument("--query", default=_MOCK_QUERY)
    parser.add_argument("--base-id", default=_MOCK_BASE_ID)
    parser.add_argument("--top-k", type=int, default=_MOCK_TOP_K)
    parser.add_argument(
        "--format",
        choices=("json", "table"),
        default="table",
        help="stdout shape (default table; json for structured p50/p95)",
    )
    parser.add_argument("--out", default="", help="optional path to write JSON report")
    args = parser.parse_args(argv)

    mode = "mock" if args.mode == "dry-run" else args.mode
    try:
        report = asyncio.run(
            run_retrieval_profile(
                mode=mode,
                iterations=args.iterations,
                query=args.query,
                base_id=args.base_id,
                top_k=args.top_k,
            )
        )
    except ProfileBlocked as exc:
        sys.stderr.write(f"{exc}\n")
        return 2
    except ValueError as exc:
        sys.stderr.write(f"ERROR: {exc}\n")
        return 2

    payload = profile_report_to_dict(report)
    if args.out:
        out_path = args.out
        with open(out_path, "w", encoding="utf-8") as handle:
            json.dump(payload, handle, ensure_ascii=False, indent=2)
            handle.write("\n")

    if args.format == "json":
        sys.stdout.write(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    else:
        sys.stdout.write(format_segment_table(report))
        if args.out:
            sys.stdout.write(f"wrote {args.out}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
