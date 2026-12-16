"""BenchmarkAdapter：execute → ``run_chat``；显式 RunBudget；工具 ⊆ {知识检索, todo}。"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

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
from agent_services.evals.harness2.budget import (
    BUDGET_ERROR_CODE,
    DEADLINE_ERROR_CODE,
    OptimizationBudget,
)
from agent_services.evals.harness2.constants import PLATFORM_FILES
from agent_services.evals.harness2.surface import PlatformSubstrate
from agent_services.evals.harness2.validate import (
    assert_safe_task_id,
    collect_tree_problems,
    normalize_tree,
)

if TYPE_CHECKING:
    from harness2.core.spec import BenchSpec
    from harness2.core.tree import Tree

    from agent_services.retrieval.service import RetrievalService

_DEFAULT_TASK_ID = "guidance-1"
_DEFAULT_TASK_PROMPT = (
    "The user needs a multi-step site procedure. Prefer planning with "
    "todo tools before opening long tool chains; answer from tool results."
)
_DEFAULT_TASK_BRIEF = "User asks for a multi-step site procedure.\n"
_TODO_CONTENT_MAX = 80
_EXTERNAL_BLOCKED = "EXTERNAL_DEPENDENCY_BLOCKED"

# rollout 总超时缺省（#275 M-06）：与 run_answer_eval 的
# CASE_TIMEOUT_SECONDS（300s）对齐，经构造参数 rollout_timeout_seconds
# 覆盖。超时落 status.json 的 error_code 取 "TIMEOUT"（Issue #275 定）：
# 该字段是自由字符串（read_run_status 不做枚举校验，delivered/score
# 只看 ok），与既有字面量（BUDGET_EXCEEDED / EXTERNAL_DEPENDENCY_BLOCKED
# 等）同为大写标记风格，无枚举约束冲突。
DEFAULT_ROLLOUT_TIMEOUT_SECONDS = 300.0
_TIMEOUT_ERROR_CODE = "TIMEOUT"


@dataclass
class ProbeChatResult:
    """``_run_chat_sync`` 返回值：答句 + 工具/检索/todo 探针态。"""

    reply_text: str
    ok: bool
    error_code: str | None = None
    tools: list[dict[str, object]] = field(default_factory=list)
    usage: dict[str, int] = field(default_factory=dict)
    collector: KnowledgeSearchCollector = field(default_factory=KnowledgeSearchCollector)
    todo_store: TodoStore = field(default_factory=TodoStore)


def _format_probe_trajectory(
    *,
    reply_text: str,
    ok: bool,
    tools: list[dict[str, object]],
    collector: KnowledgeSearchCollector,
    todo_store: TodoStore,
) -> str:
    """把探针态写成 trajectory.md：tools / searches / todos 摘要，无工具正文。"""
    lines: list[str] = ["[TOOLS]"]
    if not tools:
        lines.append("tools=[]")
    else:
        for tool in tools:
            name = str(tool.get("name", "") or "")
            ok_flag = "true" if tool.get("ok") is True else "false"
            lines.append(f"{name} ok={ok_flag}")

    searches = list(collector.searches)
    if searches:
        lines.append("[SEARCHES]")
        for item in searches:
            query = str(item.get("query", "") or "")
            hits = item.get("hitCount", 0)
            lines.append(f"query={query} hits={hits}")

    todos = list(todo_store.items)
    if todos:
        lines.append("[TODOS]")
        for item in todos:
            content = item.title.strip()
            if len(content) > _TODO_CONTENT_MAX:
                content = content[:_TODO_CONTENT_MAX] + "…"
            lines.append(f"id={item.id} status={item.status} content={content}")

    lines.append("[OBSERVATION]")
    lines.append(reply_text)
    lines.append("[STATUS]")
    lines.append("ok" if ok else "blocked")
    return "\n".join(lines) + "\n"


def _require_platform_files(harness_dir: Path) -> None:
    missing = [name for name in PLATFORM_FILES if not (harness_dir / name).is_file()]
    if missing:
        raise FileNotFoundError(
            "platform harness missing required file(s): "
            + ", ".join(missing)
            + f" under {harness_dir} (silent empty guardrails are forbidden)"
        )


def seed_base_harness(dest: Path, *, source: Path | None = None) -> Path:
    """把生产（或给定）平台三文件复制到 dest；缺文件抛错。

    平台文件为 symlink 时拒绝（#275 L-03）：``shutil.copy2`` 默认跟随
    链接，会把目录外目标的内容拷进 scratch 且不留痕；生产 harness 的
    平台文件应当是普通文件，遇链接直接报错、由操作者处理。
    """
    src = Path(source) if source is not None else Path(default_harness_directory())
    _require_platform_files(src)
    linked = [name for name in PLATFORM_FILES if (src / name).is_symlink()]
    if linked:
        raise ValueError(
            "platform harness file(s) must not be symlinks: "
            + ", ".join(linked)
            + f" under {src} (refusing to seed through a link)"
        )
    dest.mkdir(parents=True, exist_ok=True)
    for name in PLATFORM_FILES:
        shutil.copy2(src / name, dest / name)
    return dest


def _normalize_catalog(task_catalog: list[dict[str, Any]] | None) -> list[dict[str, str]]:
    if task_catalog is None:
        return [
            {
                "id": _DEFAULT_TASK_ID,
                "prompt": _DEFAULT_TASK_PROMPT,
                "brief": _DEFAULT_TASK_BRIEF,
            }
        ]
    normalized: list[dict[str, str]] = []
    seen: set[str] = set()
    for raw in task_catalog:
        task_id = assert_safe_task_id(str(raw.get("id", "") or "").strip())
        prompt = str(raw.get("prompt", "") or "")
        if not prompt.strip():
            raise ValueError(f"task_catalog entry {task_id!r} missing prompt")
        if task_id in seen:
            raise ValueError(f"duplicate task id in catalog: {task_id!r}")
        seen.add(task_id)
        entry: dict[str, str] = {"id": task_id, "prompt": prompt}
        brief = raw.get("brief")
        if brief is not None:
            entry["brief"] = str(brief)
        normalized.append(entry)
    if not normalized:
        raise ValueError("task_catalog is empty")
    return normalized


def _atomic_write_text(path: Path, body: str) -> None:
    """同目录临时文件＋``os.replace`` 原子写（手法同 apply_candidate）。

    ``status.json`` 是 delivered()/score() 的唯一状态真源，写一半损坏
    会让读端拿到空 dict——原子写关掉这个窗口（#273 D1 附带）；
    answer.txt / trajectory.md 自 #275 L-13 起同走此路。
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{path.name}.",
        suffix=".tmp",
        dir=str(path.parent),
    )
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(body)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_path, path)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise


def read_run_status(run_dir: Path) -> dict[str, Any]:
    """读取 execute 落盘的 ``status.json``；缺失时返回空 dict。"""
    path = Path(run_dir) / "status.json"
    if not path.is_file():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return raw if isinstance(raw, dict) else {}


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
        task_catalog: list[dict[str, Any]] | None = None,
        retrieval: RetrievalService | None = None,
        knowledge_client: Any | None = None,
        experience_lessons: list | None = None,
        experience_lessons_enabled: bool | None = None,
        optimization_budget: OptimizationBudget | None = None,
        rollout_timeout_seconds: float | None = DEFAULT_ROLLOUT_TIMEOUT_SECONDS,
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
        # 全局预算（#269）：与 proposer 共享同一实例；None 表示不限。
        self.optimization_budget = optimization_budget
        # rollout 总超时（#275 M-06）：None 表示不限（回到旧行为需显式传）。
        self.rollout_timeout_seconds = rollout_timeout_seconds
        self.async_runner = async_runner or PersistentAsyncRunner(name="harness2-adapter")
        self.substrate = PlatformSubstrate()
        self.execution_count = 0
        self._readonly_hashes: dict[str, str] = {}
        self._task_catalog = _normalize_catalog(task_catalog)
        self._tasks_by_id = {entry["id"]: entry for entry in self._task_catalog}
        self.retrieval = retrieval
        self.knowledge_client = knowledge_client
        self.experience_lessons = experience_lessons
        # None：缺省关；若注入了非空 lessons 则开（与未注入时 False 兼容）。
        if experience_lessons_enabled is None:
            self.experience_lessons_enabled = bool(experience_lessons)
        else:
            self.experience_lessons_enabled = experience_lessons_enabled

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

        for entry in self._task_catalog:
            tid = assert_safe_task_id(entry["id"])
            task_dir = self.root / "sources" / tid
            task_dir.mkdir(parents=True, exist_ok=True)
            brief = entry.get("brief", _DEFAULT_TASK_BRIEF)
            (task_dir / "brief.txt").write_text(brief, encoding="utf-8")

    def _require_task(self, task_id: str) -> dict[str, str]:
        tid = assert_safe_task_id(task_id)
        entry = self._tasks_by_id.get(tid)
        if entry is None:
            raise ValueError(f"unknown task id: {task_id!r}")
        return entry

    def tasks(self, split: str = "all") -> list[str]:
        del split
        return [entry["id"] for entry in self._task_catalog]

    def domain_of(self, task_id: str) -> str:
        self._require_task(task_id)
        return "site-ops"

    def task_prompt(self, task_id: str) -> str:
        return self._require_task(task_id)["prompt"]

    def task_files(self, task_id: str) -> Path:
        tid = self._require_task(task_id)["id"]
        return self.root / "sources" / tid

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
        self._require_task(task_id)
        self.execution_count += 1
        run_dir = self.root / "executions" / run_id.replace("/", "__")
        run_dir.mkdir(parents=True, exist_ok=True)

        hdir = Path(harness_dir) if harness_dir is not None else self.base_harness()
        _require_platform_files(hdir)

        if (
            self.optimization_budget is not None
            and not self.optimization_budget.try_consume_rollout()
        ):
            # 全局预算耗尽（#269）：不真跑 run_chat，落 ok=False 的
            # status.json 后照常返回 run_dir——目录存在但 ok=false，
            # delivered()/score() 的既有关断口径自动生效。error_code 按
            # 耗尽原因分（#275 L-27）：墙钟截止落 DEADLINE_EXCEEDED、
            # 计数耗尽落 BUDGET_EXCEEDED，逐 run 归因不再缺一维。
            exhausted_code = (
                DEADLINE_ERROR_CODE
                if self.optimization_budget.exhausted_reason() == "deadline"
                else BUDGET_ERROR_CODE
            )
            probe = ProbeChatResult(
                reply_text="blocked: optimization budget exhausted",
                ok=False,
                error_code=exhausted_code,
                tools=[],
                usage={},
            )
        else:
            try:
                probe = self._run_chat_sync(task_id, hdir, timeout=timeout)
            except TimeoutError:
                # rollout 总超时（#275 M-06）：桥层 future.result 超时后
                # 已请求取消底层 Task；落 TIMEOUT 状态照常返回 run_dir，
                # 与 blocked 同口径（目录在、ok=False、交付关断）。
                probe = ProbeChatResult(
                    reply_text="blocked: rollout timed out",
                    ok=False,
                    error_code=_TIMEOUT_ERROR_CODE,
                    tools=[],
                    usage={},
                )
            except Exception as exc:
                # 异常路径落盘（#275 L-12）：预算已消费却不落状态时，
                # usage 汇总里没有这条 rollout、run_dir 只剩空目录；
                # 先落一条 error 状态（ok=False，delivered 关断更稳）
                # 再原样上抛，异常语义不被吞。
                self._write_error_status(run_dir, exc)
                raise
        # 写入顺序（#275 L-13）：trajectory → answer → status，三者全走
        # 原子写且 status 最后落盘——崩在中途只会留下「有正文无状态」，
        # 由 fail-closed 的 delivered()/score() 关断，不会出现「新
        # answer＋上一轮 ok 状态」的错配。
        _atomic_write_text(
            run_dir / "trajectory.md",
            _format_probe_trajectory(
                reply_text=probe.reply_text,
                ok=probe.ok,
                tools=probe.tools,
                collector=probe.collector,
                todo_store=probe.todo_store,
            ),
        )
        _atomic_write_text(run_dir / "answer.txt", probe.reply_text)
        status = {
            "ok": probe.ok,
            "error_code": probe.error_code,
            "usage": dict(probe.usage),
        }
        _atomic_write_text(
            run_dir / "status.json",
            json.dumps(status, indent=2, ensure_ascii=False) + "\n",
        )
        return run_dir

    def _write_error_status(self, run_dir: Path, exc: BaseException) -> None:
        """execute 异常路径的兜底状态（#275 L-12）：ok=False＋异常文本。

        形状与正常 status 对齐（多一个 ``error`` 键记异常类型与消息），
        供 usage 汇总与事后归因读到这条失败的 rollout。
        """
        status = {
            "ok": False,
            "error_code": _EXTERNAL_BLOCKED,
            "usage": {},
            "error": f"{type(exc).__name__}: {exc}",
        }
        _atomic_write_text(
            run_dir / "status.json",
            json.dumps(status, indent=2, ensure_ascii=False) + "\n",
        )

    def _run_chat_sync(
        self,
        task_id: str,
        harness_dir: Path,
        *,
        timeout: int | None = None,
    ) -> ProbeChatResult:
        async def _go() -> ProbeChatResult:
            collector = KnowledgeSearchCollector()
            todo_store = TodoStore()
            toolsets: list[object] = [
                build_knowledge_toolset(
                    self.agent_id,
                    self.retrieval,
                    collector=collector,
                    client=self.knowledge_client,
                    knowledge_base_ids=[self.agent_id],
                ),
                build_todo_toolset(todo_store),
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
                experience_lessons=self.experience_lessons,
                experience_lessons_enabled=self.experience_lessons_enabled,
                knowledge_collector=collector,
            )
            if isinstance(outcome, ChatReply):
                return ProbeChatResult(
                    reply_text=outcome.reply,
                    ok=True,
                    error_code=None,
                    tools=list(outcome.tools),
                    usage=dict(outcome.usage or {}),
                    collector=collector,
                    todo_store=todo_store,
                )
            if isinstance(outcome, ChatBlocked):
                return ProbeChatResult(
                    reply_text=outcome.message or "blocked",
                    ok=False,
                    error_code=outcome.error_code or _EXTERNAL_BLOCKED,
                    tools=[],
                    usage={},
                    collector=collector,
                    todo_store=todo_store,
                )
            return ProbeChatResult(
                reply_text="no reply",
                ok=False,
                error_code=_EXTERNAL_BLOCKED,
                tools=[],
                usage={},
                collector=collector,
                todo_store=todo_store,
            )

        # 真模型 httpx 客户端绑 loop：同一次离线 run 必须复用 PersistentAsyncRunner。
        # rollout 总超时（#275 M-06）：调用方 timeout 与构造期默认上限取
        # 较小者。上游 _roll 从不传 timeout，旧口径下 run_timeout 恒
        # None、单个 rollout 可无限等；现在缺省也受
        # DEFAULT_ROLLOUT_TIMEOUT_SECONDS 约束（显式传
        # rollout_timeout_seconds=None 才回到不限）。
        candidates = [
            float(value)
            for value in (timeout, self.rollout_timeout_seconds)
            if value is not None and value > 0
        ]
        run_timeout = min(candidates) if candidates else None
        return self.async_runner.run(_go(), timeout=run_timeout)

    def delivered(self, run_dir: Path) -> bool:
        """只有 ``status.json`` 可解析且 ``ok is True`` 才可能算交付。

        上游 ``recursion._roll`` 以「目录存在」定候选 RunView.ok，失败 rollout
        的目录与错误正文都在；唯一能堵住选择池的口子是这里：任何 blocked
        （EXTERNAL / 预算耗尽 / provider 等）都不算交付。正当拒答走 ChatReply
        （ok=true），不受影响。

        状态未知同样关断（#273 D1，fail-closed）：status.json 缺失或损坏时
        ``read_run_status`` 返回空 dict，旧口径只在 ``ok is False`` 时关断，
        会把无状态的错误正文（如手造目录里的 "blocked: ..."）误判为已交付；
        现要求 ``ok is True`` 才放行。
        """
        path = Path(run_dir) / "answer.txt"
        if not path.is_file():
            return False
        # 非法 UTF-8 以替换字符读入（#275 L-14）：解码抛错会经 _roll 的
        # 吸收面之外的路径升级为整轮崩溃；内容本身仍受 status 关断。
        body = path.read_text(encoding="utf-8", errors="replace").strip()
        if not body:
            return False
        status = read_run_status(run_dir)
        if status.get("ok") is not True:
            return False
        return True

    def trajectory(self, run_dir: Path, *, obs_trunc: int) -> str:
        text = (Path(run_dir) / "trajectory.md").read_text(encoding="utf-8")
        if obs_trunc > 0 and len(text) > obs_trunc:
            return text[:obs_trunc] + f"\n…(+{len(text) - obs_trunc} chars)"
        return text

    def deliverable_text(self, run_dir: Path) -> str:
        # 与 delivered() 同口径（#275 L-14）：非法 UTF-8 替换读入，
        # 不让 score() 在 delivered 已放行后因解码再抛错。
        return (Path(run_dir) / "answer.txt").read_text(
            encoding="utf-8", errors="replace"
        )

    def deliverable_files(self, run_dir: Path) -> dict[str, str]:
        return {"answer.txt": self.deliverable_text(run_dir)}

    def score(self, run_dir: Path, task_id: str) -> dict | None:
        del task_id
        status = read_run_status(run_dir)
        # 与 delivered() 同口径（#273 D1）：状态未知（缺失/损坏）不给分。
        if status.get("ok") is not True:
            return None
        if not self.delivered(run_dir):
            return None
        body = self.deliverable_text(run_dir)
        return {
            "ok": True,
            "chars": len(body),
            "sha256": hashlib.sha256(body.encode("utf-8")).hexdigest()[:16],
        }
