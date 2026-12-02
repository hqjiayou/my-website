"""直接调 ``recursion.run_sequential``（workers=1），经 ``asyncio.to_thread``。"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

from agent_services.evals.harness2.adapter import OfflineChatAdapter, read_run_status
from agent_services.evals.harness2.hashing import dir_sha256, platform_file_hashes
from agent_services.evals.harness2.proposer import OfflineProposer

if TYPE_CHECKING:
    from harness2.core.recursion import ModeResult
    from harness2.core.spec import RunView


@dataclass(frozen=True)
class OfflineSequentialReport:
    task_id: str
    k: int
    ok: bool
    ledger: dict[str, Any] | None
    finals: list[str]
    stage_labels: list[str]
    production_harness_hash_before: str
    production_harness_hash_after: str
    production_harness_unchanged: bool
    candidate_diff: dict[str, str]
    result: dict[str, Any]
    base_harness_hashes: dict[str, str] = field(default_factory=dict)
    smoke: bool = False
    kept_base: bool = False
    fell_back: list[str] = field(default_factory=list)
    usage_summary: dict[str, int] = field(default_factory=dict)

    def write_json(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "task_id": self.task_id,
            "k": self.k,
            "ok": self.ok,
            "smoke": self.smoke,
            "kept_base": self.kept_base,
            "fell_back": list(self.fell_back),
            "ledger": self.ledger,
            "finals": self.finals,
            "stage_labels": self.stage_labels,
            "production_harness_hash_before": self.production_harness_hash_before,
            "production_harness_hash_after": self.production_harness_hash_after,
            "production_harness_unchanged": self.production_harness_unchanged,
            "base_harness_hashes": dict(self.base_harness_hashes),
            "candidate_diff": self.candidate_diff,
            "usage_summary": dict(self.usage_summary),
            "result": self.result,
        }
        path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _usage_summary_from_bases(bases: list[RunView]) -> dict[str, int]:
    totals = {"requests": 0, "toolCalls": 0, "inputTokens": 0, "outputTokens": 0}
    for view in bases:
        status = read_run_status(Path(view.run_dir))
        usage = status.get("usage") if isinstance(status.get("usage"), dict) else {}
        for key in totals:
            totals[key] += int(usage.get(key, 0) or 0)
    return totals


def _roll_shared_bases(
    adapter: OfflineChatAdapter,
    task_id: str,
    k: int,
    run_id_of: Callable[[str], str],
) -> list[RunView]:
    from harness2.core.spec import RunView

    bases: list[RunView] = []
    for index in range(1, k + 1):
        label = f"base{index}" if k > 1 else "base1"
        run_id = run_id_of(label)
        run_dir = adapter.execute(task_id, None, run_id)
        status = read_run_status(run_dir)
        ok = bool(status.get("ok")) if status else False
        bases.append(
            RunView(
                label=label,
                run_id=run_id,
                run_dir=run_dir,
                ok=ok,
                delivered=adapter.delivered(run_dir),
            )
        )
    return bases


def run_sequential_k1_sync(
    adapter: OfflineChatAdapter,
    proposer: OfflineProposer,
    *,
    task_id: str = "guidance-1",
    k: int = 1,
    work_dir: Path | None = None,
    production_harness: Path | None = None,
    library_dir: Path | None = None,
    smoke: bool = False,
) -> OfflineSequentialReport:
    """同步跑 k 序贯链；生产 harness 只读哈希对照，绝不写入。"""
    from agent_services.agent.harness import default_harness_directory
    from harness2.core import recursion
    from harness2.core import tree as harness_tree

    if k < 1:
        raise ValueError(f"k must be positive, got {k!r}")

    prod = Path(production_harness) if production_harness else Path(default_harness_directory())
    before = dir_sha256(prod)
    before_files = platform_file_hashes(prod)

    work = Path(work_dir) if work_dir is not None else adapter.root / "work" / f"seq-k{k}"
    work.mkdir(parents=True, exist_ok=True)
    surface = adapter.substrate.surface()
    base_tree = harness_tree.read_tree(surface, adapter.base_harness())
    adapter.validate_tree(base_tree)
    base_hashes = platform_file_hashes(adapter.base_harness())

    def run_id_of(label: str) -> str:
        return f"{adapter.spec.name}-{adapter.substrate.name}-seq{k}/{task_id}/{label}"

    bases = _roll_shared_bases(adapter, task_id, k, run_id_of)
    result: ModeResult = recursion.run_sequential(
        task_id,
        k,
        bases,
        adapter=adapter,
        prop=proposer,  # type: ignore[arg-type] — 鸭子类型 call(...)
        work_dir=work,
        run_id_of=run_id_of,
        base_tree=base_tree,
        library_dir=Path(library_dir) if library_dir is not None else None,
        propose_workers=1,
        rollout_workers=1,
    )

    after = dir_sha256(prod)
    after_files = platform_file_hashes(prod)
    if before_files != after_files:
        raise RuntimeError(
            "production harness/ file hashes changed during offline run; "
            f"before={before_files} after={after_files}"
        )

    final_label = result.finals[-1] if result.finals else ""
    final_tree = result.trees.get(final_label, {})
    candidate_diff = {
        rel: final_tree[rel]
        for rel in sorted(final_tree)
        if final_tree.get(rel) != base_tree.get(rel)
    }

    # 本地等价：不 import selection；从 ModeResult / diff 派生。
    kept_base = bool(result.ok) and not candidate_diff
    fell_back = list(result.fell_back)
    result_dict = result.to_dict()
    usage_summary = _usage_summary_from_bases(bases)

    return OfflineSequentialReport(
        task_id=task_id,
        k=k,
        ok=result.ok,
        ledger=result.ledger.to_dict() if result.ledger else None,
        finals=list(result.finals),
        stage_labels=[stage.label for stage in result.stages],
        production_harness_hash_before=before,
        production_harness_hash_after=after,
        production_harness_unchanged=before == after,
        candidate_diff=candidate_diff,
        result=result_dict,
        base_harness_hashes=base_hashes,
        smoke=smoke,
        kept_base=kept_base,
        fell_back=fell_back,
        usage_summary=usage_summary,
    )


async def run_sequential_k1(
    adapter: OfflineChatAdapter,
    proposer: OfflineProposer,
    **kwargs: Any,
) -> OfflineSequentialReport:
    """契约要求：经 ``asyncio.to_thread`` 调用同步序贯链。"""
    return await asyncio.to_thread(run_sequential_k1_sync, adapter, proposer, **kwargs)
