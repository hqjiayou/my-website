"""多题串跑：题 N 可把题 N-1 的 adopted guidance 写入 OfflineLibrary。"""

from __future__ import annotations

from pathlib import Path
from typing import Sequence

from agent_services.evals.harness2.adapter import OfflineChatAdapter
from agent_services.evals.harness2.offline_library import (
    OfflineLibrary,
    has_experience,
    reflect_adoption_offline,
)
from agent_services.evals.harness2.proposer import OfflineProposer
from agent_services.evals.harness2.runner import OfflineSequentialReport, run_sequential_k1
from agent_services.evals.harness2.validate import assert_safe_task_id


def _compose_notes(report: OfflineSequentialReport) -> str:
    """从 result.stages 取最终 compose 备注（无则空）。"""
    stages = report.result.get("stages") if isinstance(report.result, dict) else None
    if not isinstance(stages, list):
        return ""
    for stage in reversed(stages):
        if not isinstance(stage, dict):
            continue
        label = str(stage.get("label", "") or "")
        if label.startswith("c") and label[1:].isdigit():
            notes = str(stage.get("notes", "") or "").strip()
            if notes:
                return notes
    return ""


async def run_offline_task_stream(
    adapter: OfflineChatAdapter,
    proposer: OfflineProposer,
    task_ids: Sequence[str],
    *,
    work_dir: Path,
    production_harness: Path,
    library: OfflineLibrary | None,
    retain_library: bool,
    k: int = 1,
    smoke: bool = False,
) -> list[OfflineSequentialReport]:
    """逐题 ``run_sequential_k1``；仅 reflect 过门才写入离线库供下题。"""
    work = Path(work_dir)
    work.mkdir(parents=True, exist_ok=True)
    reports: list[OfflineSequentialReport] = []

    for raw_id in task_ids:
        task_id = assert_safe_task_id(raw_id)
        library_dir: Path | None = None
        # 仅当离线库已有条目时才 materialize；空库（含上题无 guidance）不传空目录。
        if library is not None and library.entry_count > 0:
            library_dir = library.materialize(work / "library_ctx" / f"before-{task_id}")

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

        # 为下一题积累：须成功、非 smoke、有 guidance，且 reflect 过形状门。
        if (
            retain_library
            and library is not None
            and report.ok
            and not report.smoke
            and "tool_guidance.md" in report.candidate_diff
        ):
            guidance = report.candidate_diff["tool_guidance.md"]
            if str(guidance).strip():
                adopted = report.finals[-1] if report.finals else "c1"
                lesson = reflect_adoption_offline(
                    task_id,
                    guidance_body=guidance,
                    adopted_label=adopted,
                    task_prompt=adapter.task_prompt(task_id),
                    stage_notes=_compose_notes(report),
                )
                if has_experience(lesson):
                    library.add_entry(
                        task_id,
                        guidance_body=guidance,
                        lesson=lesson,
                        adopted_label=adopted,
                        candidate_report=report,
                    )

    return reports
