"""多题串跑：题 N 可把题 N-1 的 adopted guidance 写入 OfflineLibrary。"""

from __future__ import annotations

from pathlib import Path
from typing import Sequence

from agent_services.evals.harness2.adapter import OfflineChatAdapter
from agent_services.evals.harness2.offline_library import OfflineLibrary
from agent_services.evals.harness2.proposer import OfflineProposer
from agent_services.evals.harness2.runner import OfflineSequentialReport, run_sequential_k1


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
) -> list[OfflineSequentialReport]:
    """逐题 ``run_sequential_k1``；可选把 candidate tool_guidance 写入离线库供下题。"""
    work = Path(work_dir)
    work.mkdir(parents=True, exist_ok=True)
    reports: list[OfflineSequentialReport] = []

    for task_id in task_ids:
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
        )
        reports.append(report)

        # 为下一题积累；最后一题无后继，仍写入以便持久库 / 多轮续跑可见。
        if (
            retain_library
            and library is not None
            and "tool_guidance.md" in report.candidate_diff
        ):
            guidance = report.candidate_diff["tool_guidance.md"]
            if str(guidance).strip():
                adopted = report.finals[-1] if report.finals else "c1"
                library.add_entry(
                    task_id,
                    guidance_body=guidance,
                    lesson=None,
                    adopted_label=adopted,
                    candidate_report=report,
                )

    return reports
