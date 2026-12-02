"""BenchmarkAdapter：execute → ``run_chat``；显式 RunBudget；工具 ⊆ {知识检索, todo}。"""

from __future__ import annotations

import hashlib
import shutil
from pathlib import Path
from typing import TYPE_CHECKING

from pydantic_ai.models import Model
from pydantic_ai.usage import UsageLimits

from agent_services.agent.harness import default_harness_directory
from agent_services.agent.knowledge_tools import (
    KnowledgeSearchCollector,
    build_knowledge_toolset,
)
from agent_services.agent.runtime import ChatBlocked, ChatReply, RunBudget, run_chat
from agent_services.agent.todo_tools import TodoStore, build_todo_toolset
from agent_services.evals.harness2.async_bridge import PersistentAsyncRunner
from agent_services.evals.harness2.constants import PLATFORM_FILES
from agent_services.evals.harness2.surface import PlatformSubstrate
from agent_services.evals.harness2.validate import collect_tree_problems, normalize_tree

if TYPE_CHECKING:
    from harness2.core.spec import BenchSpec
    from harness2.core.tree import Tree


def _require_platform_files(harness_dir: Path) -> None:
    missing = [name for name in PLATFORM_FILES if not (harness_dir / name).is_file()]
    if missing:
        raise FileNotFoundError(
            "platform harness missing required file(s): "
            + ", ".join(missing)
            + f" under {harness_dir} (silent empty guardrails are forbidden)"
        )


def seed_base_harness(dest: Path, *, source: Path | None = None) -> Path:
    """把生产（或给定）平台三文件复制到 dest；缺文件抛错。"""
    src = Path(source) if source is not None else Path(default_harness_directory())
    _require_platform_files(src)
    dest.mkdir(parents=True, exist_ok=True)
    for name in PLATFORM_FILES:
        shutil.copy2(src / name, dest / name)
    return dest


class OfflineChatAdapter:
    """离线 BenchmarkAdapter：rollout 经 ``run_chat``，不改生产 harness/。"""

    def __init__(
        self,
        root: Path,
        *,
        model: Model,
        budget: RunBudget | None = None,
        source_harness: Path | None = None,
        agent_id: str = "harness2-h0a",
        async_runner: PersistentAsyncRunner | None = None,
    ) -> None:
        self.root = Path(root)
        self.root.mkdir(parents=True, exist_ok=True)
        self.model = model
        self.budget = budget or RunBudget(
            usage_limits=UsageLimits(request_limit=4, tool_calls_limit=4),
            tool_timeout_seconds=5.0,
            history_max_chars=2_000,
        )
        self.agent_id = agent_id
        self.async_runner = async_runner or PersistentAsyncRunner(name="harness2-adapter")
        self.substrate = PlatformSubstrate()
        self.execution_count = 0
        self._readonly_hashes: dict[str, str] = {}

        base = self.base_harness()
        seed_base_harness(base, source=source_harness)
        # 与 harness2.tree.read_tree 同一文本口径（utf-8），避免 Docker/挂载下
        # 字节哈希与文本再编码不一致。
        for name in ("background.md", "guardrails.md"):
            body = (base / name).read_text(encoding="utf-8")
            self._readonly_hashes[name] = hashlib.sha256(body.encode("utf-8")).hexdigest()

        from harness2.core.spec import BenchPrompts, BenchSpec, ChannelSpec

        channel = ChannelSpec("opencode", "local/deterministic")
        self.spec: BenchSpec = BenchSpec(
            name="agent-services-h0a",
            runs_root=self.root / "runs",
            install_mode="workspace_config",
            prompts=BenchPrompts(
                work=(
                    "Improve tool guidance so multi-step site work plans with "
                    "todo tools before long tool chains"
                ),
                domain_word="site-ops",
                deliverable_word="reply",
            ),
            channels={"proposer": channel, "selector": channel},
            leak_globs=(
                "reference_answer.txt",
                "**/reference_answer.txt",
                "grader_result.json",
                "**/grader_result.json",
                "deterministic_eval_summary*",
            ),
            allow_subagents=False,
        )

        task_dir = self.task_files("guidance-1")
        task_dir.mkdir(parents=True, exist_ok=True)
        (task_dir / "brief.txt").write_text(
            "User asks for a multi-step site procedure.\n",
            encoding="utf-8",
        )

    def tasks(self, split: str = "all") -> list[str]:
        del split
        return ["guidance-1"]

    def domain_of(self, task_id: str) -> str:
        del task_id
        return "site-ops"

    def task_prompt(self, task_id: str) -> str:
        del task_id
        return (
            "The user needs a multi-step site procedure. Prefer planning with "
            "todo tools before opening long tool chains; answer from tool results."
        )

    def task_files(self, task_id: str) -> Path:
        return self.root / "sources" / task_id

    def base_harness(self) -> Path:
        return self.root / "base"

    def validate_tree(self, tree: Tree) -> None:
        normalized = normalize_tree(tree)
        problems = collect_tree_problems(
            normalized, readonly_hashes=self._readonly_hashes
        )
        if problems:
            raise ValueError("; ".join(problems))

    def execute(
        self,
        task_id: str,
        harness_dir: Path | None,
        run_id: str,
        *,
        timeout: int | None = None,
    ) -> Path:
        del timeout
        self.execution_count += 1
        run_dir = self.root / "executions" / run_id.replace("/", "__")
        run_dir.mkdir(parents=True, exist_ok=True)

        hdir = Path(harness_dir) if harness_dir is not None else self.base_harness()
        _require_platform_files(hdir)

        reply_text, ok = self._run_chat_sync(task_id, hdir)
        (run_dir / "answer.txt").write_text(reply_text, encoding="utf-8")
        (run_dir / "trajectory.md").write_text(
            "[ACTION] run_chat with knowledge+todo toolsets\n"
            f"[OBSERVATION]\n{reply_text}\n"
            f"[STATUS] {'ok' if ok else 'blocked'}\n",
            encoding="utf-8",
        )
        return run_dir

    def _run_chat_sync(self, task_id: str, harness_dir: Path) -> tuple[str, bool]:
        async def _go() -> tuple[str, bool]:
            collector = KnowledgeSearchCollector()
            toolsets: list[object] = [
                build_knowledge_toolset(
                    self.agent_id,
                    None,
                    collector=collector,
                    knowledge_base_ids=[self.agent_id],
                ),
                build_todo_toolset(TodoStore()),
            ]
            outcome = await run_chat(
                self.model,
                agent_id=self.agent_id,
                message=self.task_prompt(task_id),
                toolsets=toolsets,
                budget=self.budget,
                harness_dir=str(harness_dir),
                memory_extraction_enabled=False,
                memory_enabled=False,
                experience_lessons_enabled=False,
                knowledge_collector=collector,
            )
            if isinstance(outcome, ChatReply):
                return outcome.reply, True
            if isinstance(outcome, ChatBlocked):
                return outcome.message or "blocked", False
            return "no reply", False

        # 真模型 httpx 客户端绑 loop：同一次离线 run 必须复用 PersistentAsyncRunner。
        return self.async_runner.run(_go())

    def delivered(self, run_dir: Path) -> bool:
        path = Path(run_dir) / "answer.txt"
        return path.is_file() and bool(path.read_text(encoding="utf-8").strip())

    def trajectory(self, run_dir: Path, *, obs_trunc: int) -> str:
        text = (Path(run_dir) / "trajectory.md").read_text(encoding="utf-8")
        if obs_trunc > 0 and len(text) > obs_trunc:
            return text[:obs_trunc] + f"\n…(+{len(text) - obs_trunc} chars)"
        return text

    def deliverable_text(self, run_dir: Path) -> str:
        return (Path(run_dir) / "answer.txt").read_text(encoding="utf-8")

    def deliverable_files(self, run_dir: Path) -> dict[str, str]:
        return {"answer.txt": self.deliverable_text(run_dir)}

    def score(self, run_dir: Path, task_id: str) -> dict | None:
        del task_id
        if not self.delivered(run_dir):
            return None
        body = self.deliverable_text(run_dir)
        return {
            "ok": True,
            "chars": len(body),
            "sha256": hashlib.sha256(body.encode("utf-8")).hexdigest()[:16],
        }
