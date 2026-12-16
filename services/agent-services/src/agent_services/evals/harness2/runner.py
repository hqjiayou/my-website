"""直接调 ``recursion.run_sequential``（workers=1），经 ``asyncio.to_thread``。"""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

from agent_services.evals.harness2.adapter import OfflineChatAdapter, read_run_status
from agent_services.evals.harness2.budget import OptimizationBudget
from agent_services.evals.harness2.hashing import dir_sha256, platform_file_hashes
from agent_services.evals.harness2.proposer import OfflineProposer

if TYPE_CHECKING:
    from harness2.core.recursion import ModeResult
    from harness2.core.selection import Selection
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
    proposer_calls: int = 0
    # 官方 Selection 结果（#266）：selection 为 to_dict 形态进 JSON；
    # selection_obj / candidates / rollouts / chosen_tree 是活对象，只供
    # task_stream 调 reflect_adoption / Library.add，不序列化。
    selection: dict[str, Any] = field(default_factory=dict)
    selection_failed: bool = False
    chosen_label: str = ""
    chosen_tree: dict[str, str] | None = None
    selection_obj: Selection | None = None
    candidates: dict[str, RunView] = field(default_factory=dict)
    rollouts: dict[str, RunView] = field(default_factory=dict)
    # 全局预算快照（#269）：run 结束时 OptimizationBudget.snapshot()；
    # 未传预算时为空 dict。
    budget: dict[str, Any] = field(default_factory=dict)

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
            "proposer_calls": self.proposer_calls,
            "selection": dict(self.selection),
            "selection_failed": self.selection_failed,
            "chosen_label": self.chosen_label,
            "budget": dict(self.budget),
            "result": self.result,
        }
        path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _snapshot_execution_statuses(adapter_root: Path) -> dict[str, int]:
    """快照 ``executions/`` 下全部 ``status.json`` 的（路径→mtime_ns）。

    供 M-05 跨轮隔离：run 开始时拍下，汇总时只认本轮新建/改写的条目。
    """
    executions = Path(adapter_root) / "executions"
    snapshot: dict[str, int] = {}
    if not executions.is_dir():
        return snapshot
    for status_path in sorted(executions.rglob("status.json")):
        try:
            snapshot[str(status_path)] = status_path.stat().st_mtime_ns
        except OSError:
            continue
    return snapshot


def _usage_summary_from_executions(
    adapter_root: Path,
    run_id_prefix: str,
    *,
    snapshot: Mapping[str, int] | None = None,
) -> dict[str, int]:
    """汇总本题全部 rollout 的 ``status.json`` usage（#268）。

    ``status.json`` 只由 ``adapter.execute`` 落在 ``<adapter_root>/executions/``
    下，目录名是 run_id 把 ``/`` 换成 ``__`` 的结果；按本题 run_id 前缀
    过滤，覆盖 shared bases、候选与各 stage 的 rollout（旧实现只汇总
    bases，系统性低估整个实验的消耗）。同流其他题的执行目录不计入。

    ``snapshot``（#275 M-05）：run 开始时的 executions 快照（见
    ``_snapshot_execution_statuses``）。给定时只汇总快照里没有（本轮
    新建）或 mtime_ns 已变（本轮改写）的 status.json——复用同一
    work-dir 再跑时，上一轮未被本轮覆盖的残留不再混入本轮汇总。
    None＝不隔离（直接调用方的旧口径）；runner 恒传快照。
    """
    totals = {"requests": 0, "toolCalls": 0, "inputTokens": 0, "outputTokens": 0}
    executions = Path(adapter_root) / "executions"
    if not executions.is_dir():
        return totals
    flat_prefix = run_id_prefix.replace("/", "__")
    for status_path in sorted(executions.rglob("status.json")):
        if not status_path.parent.name.startswith(flat_prefix):
            continue
        if snapshot is not None:
            try:
                mtime_ns = status_path.stat().st_mtime_ns
            except OSError:
                continue
            if snapshot.get(str(status_path)) == mtime_ns:
                continue  # 快照时已存在且未被本轮改写：上一轮残留
        status = read_run_status(status_path.parent)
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
        try:
            run_dir = adapter.execute(task_id, None, run_id)
        except Exception as exc:  # noqa: BLE001 — 与上游 _roll 同口径吸收
            # base 异常对称化（#275 M-07）：上游 _roll 对候选 execute 的
            # 任何异常都降为 RunView(ok=False)；本地此前直调无包裹，
            # 基建/编程类错误（平台文件缺失、工具集构建失败等）会掀翻
            # 整条多题串流、后续题连 skipped 都不标记。现 per-base
            # 吸收：ok=False / delivered=False、异常文本进 RunView.error，
            # 串流继续。run_dir 按 execute 的目录规则复刻（异常时
            # execute 未及返回）；execute 已在异常路径落 error 状态
            # （#275 L-12），该目录的 delivered 关断有双保险。
            run_dir = adapter.root / "executions" / run_id.replace("/", "__")
            bases.append(
                RunView(
                    label=label,
                    run_id=run_id,
                    run_dir=run_dir,
                    ok=False,
                    delivered=False,
                    error=f"{type(exc).__name__}: {exc}",
                )
            )
            continue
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
    budget: OptimizationBudget | None = None,
) -> OfflineSequentialReport:
    """同步跑 k 序贯链；生产 harness 只读哈希对照，绝不写入。"""
    from harness2.core import recursion
    from harness2.core import tree as harness_tree

    from agent_services.agent.harness import default_harness_directory

    if k < 1:
        raise ValueError(f"k must be positive, got {k!r}")

    # proposer 在多题串流里跨题共用同一实例：记增量而非绝对值（#268）。
    proposer_calls_before = int(getattr(proposer, "model_calls", 0))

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

    # 全局预算守门（#269）：新一轮递归开启前已耗尽/过期 → 抛
    # OptimizationBudgetExhausted，由 task_stream 记为 skipped 停跑。
    # 递归内部各 stage 的 rollout/propose 消耗由 adapter/proposer 的
    # consume 点硬约束，不在此处逐 stage 拦截。
    if budget is not None:
        budget.raise_if_exhausted()

    # usage 跨轮隔离（#275 M-05）：本轮任何 execute 落盘之前拍快照，
    # 汇总时只认本轮新建/改写的 status.json。
    executions_snapshot = _snapshot_execution_statuses(adapter.root)

    bases = _roll_shared_bases(adapter, task_id, k, run_id_of)
    # 单线程前提守护（#275 L-10）：OptimizationBudget 的 try_consume_*
    # 与 adapter/proposer 的计数都是无锁 check-then-act，线程安全完全
    # 依赖 workers 恒为 1。放宽任一参数前，先给预算与计数加锁。
    propose_workers = 1
    rollout_workers = 1
    assert propose_workers == 1 and rollout_workers == 1, (
        "offline sequential run requires workers == 1 "
        "(optimization budget and call counters are lock-free)"
    )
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
        propose_workers=propose_workers,
        rollout_workers=rollout_workers,
    )

    after = dir_sha256(prod)
    after_files = platform_file_hashes(prod)
    if before_files != after_files:
        raise RuntimeError(
            "production harness/ file hashes changed during offline run; "
            f"before={before_files} after={after_files}"
        )

    # 官方 Selection（#266）：池只含 c1..ck finals（selection_pool 排除 base）；
    # k=1 走 trivial_selection（无 selector 会话），k>1 走 run_selection。
    # 被 delivered() 堵住的 blocked 候选在 _render_pool 内被 dropped。
    from harness2.core import selection as selection_mod

    pool = selection_mod.selection_pool("seq", k, result.rollouts, bases)
    sel: Selection | None = None
    selection_failed = False
    chosen_label = ""
    chosen_tree: dict[str, str] | None = None
    candidate_diff: dict[str, str] = {}
    if pool:
        if k == 1:
            sel = selection_mod.trivial_selection(
                task_id, k, "seq", pool, adapter=adapter, work_dir=work
            )
        else:
            sel = selection_mod.run_selection(
                task_id,
                k,
                "seq",
                pool,
                adapter=adapter,
                prop=proposer,  # type: ignore[arg-type] — 鸭子类型 call(...)
                work_dir=work,
                pool_kind="finals",
            )
        if sel.ok and sel.chosen_label:
            chosen_label = sel.chosen_label
            chosen_tree = dict(result.trees.get(chosen_label, {}))
            candidate_diff = {
                rel: chosen_tree[rel]
                for rel in sorted(chosen_tree)
                if chosen_tree.get(rel) != base_tree.get(rel)
            }
        else:
            # 全部候选被 dropped / selector 失败：显式标记，不伪装成 kept_base。
            selection_failed = True
    else:
        selection_failed = True

    # kept_base 只指「Selection 成功且选中树与 base 无差异」这一合法结果。
    kept_base = not selection_failed and not candidate_diff
    fell_back = list(result.fell_back)
    result_dict = result.to_dict()
    usage_summary = _usage_summary_from_executions(
        adapter.root,
        f"{adapter.spec.name}-{adapter.substrate.name}-seq{k}/{task_id}/",
        snapshot=executions_snapshot,
    )
    proposer_calls = int(getattr(proposer, "model_calls", 0)) - proposer_calls_before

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
        proposer_calls=proposer_calls,
        selection=sel.to_dict() if sel is not None else {},
        selection_failed=selection_failed,
        chosen_label=chosen_label,
        chosen_tree=chosen_tree,
        selection_obj=sel,
        candidates=dict(pool),
        rollouts=dict(result.rollouts),
        budget=budget.snapshot() if budget is not None else {},
    )


async def run_sequential_k1(
    adapter: OfflineChatAdapter,
    proposer: OfflineProposer,
    **kwargs: Any,
) -> OfflineSequentialReport:
    """契约要求：经 ``asyncio.to_thread`` 调用同步序贯链。"""
    return await asyncio.to_thread(run_sequential_k1_sync, adapter, proposer, **kwargs)
