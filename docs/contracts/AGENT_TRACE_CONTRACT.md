# AGENT_TRACE_CONTRACT

```yaml
artifact_type: CONTRACT
status: CURRENT
last_verified: 2026-12-16
```

单轮 Agent run 的执行观测 Trace（**生产 schemaVersion=2**，V4 FE-3b；schemaVersion=1 旧数据读侧继续接受）。**生产方**：`agent-services`（DONE / 失败终态 ERROR）。**持久化**：Java 将 `DONE.trace` 写入 ASSISTANT `agent_ai_message.agent_meta.trace`（嵌 JSON，不建独立 Trace 表）；ADMIN_PREVIEW 有非空 `DONE.reply` 时落库，并回填 `conversationId` / `assistantMessageId`。**BE-1b（Q5）**：Portal 也落库 `trace`，但**只留结构与时钟**——Java 落库前把所有节点 `input`/`output` 置 null 并去掉 `ioTruncated`/`ioDropped`/`outputOmitted`（Python 本就不为 Portal 采集 I/O）；Portal 站点 SSE 白名单与站点消息 DTO 仍不下发 `trace`，只在管理端会话页（`GET .../conversations/{id}/messages`、`.../traces`，`admin:ai-conversation:list`）可见。旧消息无 `trace` → null，读侧不得合成树。ERROR 事件可带 `status=error` 同形 trace（形状兼容）。**BE-1a**：ADMIN_PREVIEW 中 ERROR 无 DONE 且带**可信失败 trace**（`status` ∈ error/cancelled/interrupted、`rootSpanId` 在 `spans` 中）时，Java 落 USER + 空 `content` 的 ASSISTANT（`agent_meta.trace` 为该失败树、`usage` 归零、不记账），回填 id 并在 ERROR **之前**发 `CONVERSATION`；无 trace / trace 不可信时仍不落消息。读侧以"ASSISTANT 空 content + 失败 trace"识别失败轮，续聊 history 剔除该轮。

## 粒度与事件

| 项 | 约定 |
|----|------|
| 粒度 | 单轮 run（ADMIN_PREVIEW 为首要；`source` 亦可为 `PORTAL`） |
| 流式 | **不**加 `SPAN_*` 事件；整棵树挂在最终 `DONE.data.trace` |
| 失败 | 无 Provider → HTTP 503 `EXTERNAL_DEPENDENCY_BLOCKED`（无 SSE DONE）；中途失败 → `ERROR`，可带 `status=error` 的同形 `trace`（仅真实根 / 已发生 TOOL），**不得** `completed` + 假满树（ADR-0004）；带可信失败 trace 的 ADMIN_PREVIEW 失败轮会落库（见上文 BE-1a） |
| 生产节点 | `AGENT` 根 + 真实发生的 `TOOL` + 真实计时的 `MODEL`（v2）：主 run 的模型被 `TimedModel` 包住，**每次实际模型请求**（流式到响应读完、非流式到返回或抛错）记一个 `MODEL` 节点，挂 AGENT 根、按真实开始顺序与 TOOL 交错；`name="Model call"`，`attributes` 只写真实值：`requestIndex`、`model`（该次响应回报的模型名）、`inputTokens`/`outputTokens`（该次 usage 回报且 >0 才写）；失败的请求 `status=error`；未结束即终止的保持 `running` 且无 `endedAt`。MODEL 的 `input`/`output` 恒 `null`（任何来源都不记模型 I/O）。仍禁止 `PREPARE` 等无证据 kind；v1 里出现 `MODEL` 视为坏数据由读侧丢弃 |
| I/O | `input` / `output` 默认 `null`。**BE-1d**：仅 `ADMIN_PREVIEW` 的 TOOL 节点带**文本摘录**（字符串）：`input`=工具参数、`output`=工具返回；先按敏感键名（password/secret/token/api_key/authorization/cookie/credential…）把值替换为 `[redacted]`，再按 `AGENT_TRACE_IO_MAX_CHARS`（默认 2000，`0` 关闭）截断并追加 `…[truncated]`、标 `attributes.ioTruncated=true`；知识检索（`search_site_knowledge`）不摘录输出，标 `attributes.outputOmitted=true`（引用另走 citations）。AGENT 根恒 `null`；Portal 恒不采集。Java 落库前再兜底：单字段 `AGENT_TRACE_IO_STORE_MAX_CHARS`（默认 4000）截断同上，整树 I/O 总预算 `AGENT_TRACE_IO_STORE_MAX_TOTAL_CHARS`（默认 64000）超出的节点 I/O 置 `null` 并标 `attributes.ioDropped=true`。**保留期（Q7）**：摘录默认保留 30 天（`AGENT_TRACE_IO_RETENTION_DAYS`，`<=0` 关闭），到期由 admin 定时任务把 `input`/`output` 置 `null`、去掉 `ioTruncated`/`ioDropped`、标 `attributes.ioExpired=true`；Trace 其余部分保留。`schemaVersion` 与此无关（字段形状不变，只是可非空） |
| 对齐 | TOOL span 的 `attributes.toolCallId` 必须对上本轮 `TOOL_START` / `TOOL_RESULT` |

## DONE.trace 形状（示例为 schemaVersion=1 旧形状；v2 只是多了 MODEL 节点且 `schemaVersion` 为 2）

```json
{
  "traceId": "<uuidv7>",
  "schemaVersion": 1,
  "source": "ADMIN_PREVIEW",
  "status": "completed",
  "startedAt": "2026-12-10T12:00:00.000Z",
  "endedAt": "2026-12-10T12:00:01.200Z",
  "durationMs": 1200,
  "rootSpanId": "<uuid>",
  "spans": [
    {
      "spanId": "<uuid>",
      "parentSpanId": null,
      "kind": "AGENT",
      "name": "Agent execution",
      "status": "ok",
      "startedAt": "...",
      "endedAt": "...",
      "durationMs": 1200,
      "attributes": {},
      "input": null,
      "output": null
    },
    {
      "spanId": "<uuid>",
      "parentSpanId": "<rootSpanId>",
      "kind": "TOOL",
      "name": "search_site_knowledge",
      "status": "ok",
      "startedAt": "...",
      "endedAt": "...",
      "durationMs": 80,
      "attributes": { "toolCallId": "<same as SSE>", "ok": true },
      "input": null,
      "output": null
    }
  ],
  "summary": {
    "usage": { "requests": 2, "toolCalls": 1, "inputTokens": 0, "outputTokens": 0 },
    "tools": [{ "name": "search_site_knowledge", "ok": true }],
    "model": "optional-served-name",
    "skillsApplied": ["optional"]
  }
}
```

可选预留（本刀 Python 常缺省、不写 null 噪音）：`conversationId`、`assistantMessageId`（落库后由 Java 回填）。无工具轮：`spans` 仅 AGENT 根，不编造 TOOL。时钟 / `durationMs` 仅有证据才写。

## 下一刀（明确未做）

- 终端用户可见的 Portal Trace（不做：Portal trace 只给管理端排障）
- ERROR 轮（无 DONE）落库
- Conversations 冒充 Trace / Rollback

已落地：Python 生产 DONE.trace；Java Preview `agent_meta.trace` 落库／读回；admin-web 有真实 spans 才画轻量树（禁止假 PREPARE；MODEL 仅 v2 真实计时，FE-3b）；Preview TOOL 节点 I/O 摘录（BE-1d）；跨轮读 `GET .../conversations/{conversationId}/traces` 逐轮返回已落库 trace（BE-1c，不建表，见 ADMIN_API_CONTRACT）。

实现与测：Python `schemas/trace.py` / `run_trace.py` / `tests/test_trace_contract.py`；Java `AgentTrace` + Preview `agent_meta.trace` 落库／`GET .../messages` 读回（`AdminAiManagementMvcTest`、`AgentTraceWireTest`）；admin-web Inspector / e2e `04`。
