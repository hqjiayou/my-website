# Harness² `core.schedule` 接入评估（#269 UoW-4）

日期：2026-12-03。对象：上游固定 SHA `6868817518876de8fd170c6a8354daca273b6191`
的 `harness2/core/schedule.py`（918 行，下称 schedule.py，行号均指该文件）。
本地对照：`services/agent-services/src/agent_services/evals/harness2/` 的
`adapter.py`（OfflineChatAdapter）、`proposer.py`（OfflineProposer /
ModelOfflineProposer）、`runner.py`、`task_stream.py`、`run_offline.py`。

**结论：有阻塞，本单不接入。** schedule 不是一个可插拔的工具函数，而是
整套驱动（命名空间、双模式执行、summary 落盘/续跑、per-mode Library），
且它对 proposer 的契约假设与本地鸭子类型 proposer 直接冲突。接入等于
替换本地 runner/task_stream 驱动层，须另开单、先决下列事项后实施。

## 1. 公开入口清单

| 入口 | 行号 | 作用 |
|---|---|---|
| `MODES = ("agg", "seq")` | schedule.py:41 | 双模式（parallel/sequential） |
| `Namespace` / `ns()` | schedule.py:85 / :111 | run 命名空间 `<bench>-<substrate>-<mode><k>[-s<seed>][-<tag>]`；`Namespace.run_id` 在 :98 |
| `stream_order()` | schedule.py:130 | 跨 domain 任务流排序（seed 洗牌） |
| `run_task()` | schedule.py:619 | 单题：k 次 base rollout → 每 mode 递归 → 每 mode 选择/反思 → summary.json |
| `run_domain()` | schedule.py:737 | 单 domain 串行跑题并把 Library 往后传 |
| `task_stream()` | schedule.py:804 | 由 adapter.tasks()/domain_of() 解析有序题流 |
| `run_sweep()` | schedule.py:848 | 多 domain 并行 sweep（ThreadPoolExecutor，:880） |

## 2. Proposer 契约：阻塞项

schedule.py:38 `from .proposer import Proposer` —— 它按**上游 CLI 型
Proposer 类**的契约使用 prop，而非本地的鸭子类型 `call(...)`：

1. **`_selector_for` 读本地 proposer 没有的属性。** schedule.py:181-192：
   - :187 `adapter.spec.channels["selector"]` —— 本地 BenchSpec 有
     `channels={"proposer": ..., "selector": ...}`（adapter.py `__init__`
     构造 BenchSpec 处），此项**满足**；
   - :188 `if prop.spec == spec` —— 读 `prop.spec`；
   - :190 `Path(prop.audit_dir) / "selector"` —— 读 `prop.audit_dir`；
   - :191-192 spec 不匹配时以 `attempts=prop.attempts, project=prop.project,
     region=prop.region` **构造一个新的上游 `Proposer`**。
   
   本地 `OfflineProposer`（proposer.py）只有 `channel_name`、`_calls`、
   `model_calls`、`optimization_budget` 等属性，**没有** `spec` /
   `audit_dir` / `attempts` / `project` / `region` 中的任何一个。因此以
   本地 proposer 调 `run_task(..., selector_prop=None)` 会在
   `_selector_for` 抛 AttributeError。`run_task` 自身在 :654、
   `run_sweep` 在 :879 同样先调 `_selector_for`，同一阻塞。
2. **唯一绕法是恒传 `selector_prop`，但仍不干净。** `_selector_for` 在
   schedule.py:183-184 对非 None 的 selector_prop 提前返回，不再触碰
   `prop.spec`；`run_selection` / `reflect_adoption` 只用其 `call(...)`，
   本地 proposer 可鸭子顶替。但 `selector_prop` 的声明类型仍是上游
   Proposer，且这要求所有调用点纪律性地恒传参，漏一处即回到阻塞 1。
3. **兜底构造与本地政策冲突。** 上游 `Proposer` 本体是 CLI 通道
   （harness2/core/proposer.py:81 class Proposer；:92-112 按
   `spec.kind` 拼 claude_cli / Vertex 环境变量驱动子进程）。本地口径
   明文禁止上游 CLI Proposer（constants.py 禁止名单含
   `harness2.cli.bridge` 等、proposer.py 文件头 docstring「禁止上游
   CLI」）。`_selector_for` 的兜底路径一旦被触发，就会构造出一个
   本地政策不允许的 proposer——接入时必须保证该路径永不达。

## 3. Adapter 契约：基本满足

schedule 对 adapter 的调用面，本地 OfflineChatAdapter 逐项对照：

| schedule 调用面 | 行号 | 本地状态 |
|---|---|---|
| `adapter.spec.name` / `adapter.substrate.name` | :627、:98（经 Namespace） | 有 |
| `adapter.spec.channels["selector"]` | :187 | 有（BenchSpec 构造含 selector channel） |
| `adapter.domain_of(task_id)` | :627 | 有 |
| `adapter.tasks(split)` | :819（task_stream 内） | 有 |
| `adapter.task_prompt` / `task_files` | :267 `_task_inputs`（task_files 经 getattr 守卫） | 有 |
| `adapter.base_harness()` | :651 | 有 |
| `adapter.execute(task_id, None, run_id)` | :508（_roll_bases 单条路径） | 有 |
| `adapter.execute_many`（可选） | :476 getattr 守卫 | 无，走单条路径，不阻塞 |
| `adapter.delivered` / `deliverable_text` / `trajectory` | :442、:444（_resume 内） | 有 |
| `adapter.spec.state_deliverable` / `obs_trunc` | :442、:444 | 有（上游 BenchSpec 字段，本地未改） |
| `adapter.reference_domain_order`（可选） | :171 getattr 守卫 | 无，用默认序（按题数降序），不阻塞 |
| `adapter.artifacts_intact`（可选） | _resume 内 getattr 守卫 | 无，跳过该校验，不阻塞 |

## 4. 驱动模型差异：替换级改动（非契约阻塞，但决定接入成本）

1. **schedule 自带 summary/续跑层。** `run_task` 每题在
   `runs_root/<namespace>/<task>/summary.json` 落盘（`_write_summary`
   schedule.py:306，内用 fcntl flock，:315），重跑时
   `_resume`（:380）按任务输入指纹与已采纳产物完整性决定跳过并经
   `_restore_libraries` 回放 Library。本地 task_stream/runner 没有
   这一层，接入即引入新的持久化布局与缓存语义，须单独验收。
2. **run-id 方案不同。** schedule 的 run_id 是
   `Namespace.run_id`（:98）：`<bench>-<substrate>-<mode><k>[-s<seed>][-<tag>]/<task>/<label>`；
   本地 runner 是 `<spec>-<substrate>-seq<k>/<task>/<label>`，无 seed/tag
   段。#268 的 usage 汇总按本地 run_id 前缀过滤 `executions/` 下的
   status.json——换驱动必须同步改记账过滤，否则用量统计 silently 归零。
3. **Library 布局不同。** `run_domain` 在 schedule.py:755 自建
   per-mode Library：`Library(root=library_root / mode, ...)`；本地
   run_offline 用 `root_for(base, benchmark=spec.name, k=k)` 布局。
   两套布局互不兼容，接入须做存量库迁移或弃旧库决策。
4. **默认双模式。** schedule 默认 `modes=MODES`（agg＋seq 都跑，
   `_run_one_mode` :523，经 `recursion.run_mode` :543 与
   `selection.reflect_adoption` :580），本地只跑 seq 且刻意
   propose_workers=1/rollout_workers=1。agg 模式的并行语义本地未验收。
5. **并发与本地 adapter 的事件循环亲和冲突。** `_roll_bases` 对
   pending>1 用 ThreadPoolExecutor 并发 `adapter.execute`
   （schedule.py:519），`run_sweep` 再以 domain_parallel 并发 domain
   （:880）。本地 adapter 的 rollout 与 proposer 共用单个
   PersistentAsyncRunner（模型 httpx 客户端绑 loop），runner 现行
   刻意 workers=1。k=1 时 pending 只有一条、走串行路径；**k>1 或
   domain_parallel>1 接入前必须先解决 adapter 线程安全**，不能直接放开。

## 5. 先决事项（另开单，按序）

1. proposer 契约决策：给本地 OfflineProposer 补 `spec`/`audit_dir` 等
   垫片属性，或封装一个恒传 `selector_prop` 的 schedule 适配层，
   并以测试钉死「上游 CLI Proposer 兜底构造永不达」。
2. 驱动替换范围拍板：schedule 替换 runner/task_stream 后，run-id
   方案、#268 usage 记账前缀、Library 布局三者的迁移方案。
3. adapter 并发安全：PersistentAsyncRunner 的跨线程 execute 语义
   （或接入时硬限制 k=1 且 domain_parallel=1 并写入校验）。
4. constants.py 解禁 `harness2.core.schedule` 并同步
   `.cursor/rules/agent-services.mdc` 白名单（与 #266 解禁
   selection/library 同流程）。

在 1–4 落地前，本地全局预算（本单 #269 的 OptimizationBudget）已在
adapter/proposer/runner/task_stream 四层完成硬上限执行，不依赖
schedule；schedule 的 Ledger USD 记账（次数恒等式）也不是硬预算，
两者不互相替代。
