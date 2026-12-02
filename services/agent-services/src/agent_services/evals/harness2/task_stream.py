"""多题串跑：题 N 的采纳经官方 Selection/Reflection 入上游 Library，供题 N+1 读取。"""

from __future__ import annotations

from pathlib import Path
from typing import TYPE_CHECKING, Sequence

from agent_services.evals.harness2.adapter import OfflineChatAdapter
from agent_services.evals.harness2.proposer import OfflineProposer
from agent_services.evals.harness2.runner import OfflineSequentialReport, run_sequential_k1
from agent_services.evals.harness2.validate import assert_safe_task_id

if TYPE_CHECKING:
    from harness2.core.library import Library


def _stage_decisions(report: OfflineSequentialReport) -> dict[str, str]:
    """与上游 schedule 同口径：decisions = {stage.label: notes or error}。"""
    stages = report.result.get("stages") if isinstance(report.result, dict) else None
    decisions: dict[str, str] = {}
    if isinstance(stages, list):
        for stage in stages:
            if not isinstance(stage, dict):
                continue
            label = str(stage.get("label", "") or "")
            if label:
                decisions[label] = str(stage.get("notes") or stage.get("error") or "")
    return decisions


async def run_offline_task_stream(
    adapter: OfflineChatAdapter,
    proposer: OfflineProposer,
    task_ids: Sequence[str],
    *,
    work_dir: Path,
    production_harness: Path,
    library: Library | None,
    retain_library: bool,
    k: int = 1,
    smoke: bool = False,
) -> list[OfflineSequentialReport]:
    """逐题 ``run_sequential_k1``；选中候选经官方 reflect 提炼后入上游 Library。"""
    work = Path(work_dir)
    work.mkdir(parents=True, exist_ok=True)
    reports: list[OfflineSequentialReport] = []

    for raw_id in task_ids:
        task_id = assert_safe_task_id(raw_id)
        # context_dir() 仅在库非空（INDEX.md＋任一 EXPERIENCE.md）时返回目录；
        # 空库不传，避免给下题塞空 library/。
        library_dir: Path | None = library.context_dir() if library is not None else None

        report = await run_sequential_k1(
            adapter,
            proposer,
            task_id=task_id,
            k=k,
            work_dir=work / "tasks" / task_id,
            production_harness=production_harness,
            library_dir=library_dir,
            smoke=smoke,
        )
        reports.append(report)

        # 为下一题积累：须成功、非 smoke、Selection 成功且有选中候选；
        # reflect 无有效经验（{}）时 Library.add 本身也不落盘。
        sel = report.selection_obj
        if (
            retain_library
            and library is not None
            and report.ok
            and not report.smoke
            and sel is not None
            and sel.ok
            and report.chosen_tree is not None
        ):
            from harness2.core.library import has_experience
            from harness2.core.selection import reflect_adoption

            experience = reflect_adoption(
                task_id,
                sel,
                report.rollouts,
                adapter=adapter,
                prop=proposer,  # type: ignore[arg-type] — 鸭子类型 call(...)
                work_dir=work / "tasks" / task_id,
                decisions=_stage_decisions(report),
            )
            if has_experience(experience):
                library.add(
                    task_id,
                    report.chosen_tree,
                    why=sel.why,
                    label=sel.chosen_label,
                    run_id=sel.chosen_run_id,
                    experience=experience,
                )

    return reports
