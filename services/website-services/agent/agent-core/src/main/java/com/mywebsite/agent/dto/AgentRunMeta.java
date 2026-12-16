package com.mywebsite.agent.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

/**
 * 单轮 Agent 运行元数据（§22.8）：用量、工具轨迹（仅工具名与成败，不含参数/返回内容）、生效 skills，
 * 知识搜索的安全摘要（查询词与命中数，不含片段正文），以及本轮实际请求的模型 spec。
 * agent 侧随 ASSISTANT 消息持久化到 {@code agent_ai_message.agent_meta}（JSON），admin 只读展示；
 * 其中工具名/成败与搜索摘要会对站点用户以过程摘要形式回放（与实时事件同一白名单）。
 * {@code model} 是执行层回报的**实际作答模型**名（Provider model_name），只给后台看；
 * {@code requestedModel} 是本轮请求的主用入口 spec，{@code mode} 是本轮模式（CLI/KEY）。
 * 三者分开记：发生备援切换时 model 与 requestedModel 不同，不得互相覆盖（Issue #145 F2）。
 * {@code trace} 为 schemaVersion=1 单轮观测树（见 {@link AgentTrace}）；仅 ADMIN_PREVIEW 落库，
 * Portal 写路径剥掉；旧消息无该字段时为 null，读侧不得合成。
 * {@code bundle} 记录本轮实际使用的配置来源（Portal 读 live 修订、Admin Preview 读工作副本），
 * Portal 与 Preview 都落库；null = 历史/未知，读侧不渲染归属行，不得回填猜测。
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record AgentRunMeta(
        Usage usage,
        List<ToolCall> tools,
        List<String> skillsApplied,
        List<SearchSummary> searches,
        String model,
        String requestedModel,
        String mode,
        List<AgentCitation> citations,
        AgentTrace trace,
        Bundle bundle) {

    public AgentRunMeta {
        usage = usage == null ? Usage.EMPTY : usage;
        tools = tools == null ? List.of() : List.copyOf(tools);
        skillsApplied = skillsApplied == null ? List.of() : List.copyOf(skillsApplied);
        searches = searches == null ? List.of() : List.copyOf(searches);
        model = model == null || model.isBlank() ? null : model.trim();
        requestedModel = requestedModel == null || requestedModel.isBlank() ? null : requestedModel.trim();
        mode = mode == null || mode.isBlank() ? null : mode.trim();
        citations = citations == null || citations.isEmpty() ? null : List.copyOf(citations);
    }

    /** 兼容旧构造点与旧 JSON（无 model 时缺省为 null）。 */
    public AgentRunMeta(
            Usage usage, List<ToolCall> tools, List<String> skillsApplied, List<SearchSummary> searches) {
        this(usage, tools, skillsApplied, searches, null, null, null, null, null);
    }

    /** 兼容只有实际模型、无归属字段的构造点（执行层回报走这条）。 */
    public AgentRunMeta(
            Usage usage,
            List<ToolCall> tools,
            List<String> skillsApplied,
            List<SearchSummary> searches,
            String model) {
        this(usage, tools, skillsApplied, searches, model, null, null, null, null);
    }

    /** 兼容旧构造点与旧 JSON（无 searches 字段时反序列化走规范构造、缺省为空）。 */
    public AgentRunMeta(Usage usage, List<ToolCall> tools, List<String> skillsApplied) {
        this(usage, tools, skillsApplied, List.of(), null, null, null, null, null);
    }

    /** 兼容尚无 citations / trace 字段的构造点。 */
    public AgentRunMeta(
            Usage usage,
            List<ToolCall> tools,
            List<String> skillsApplied,
            List<SearchSummary> searches,
            String model,
            String requestedModel,
            String mode) {
        this(usage, tools, skillsApplied, searches, model, requestedModel, mode, null, null);
    }

    /** 兼容尚无 trace 字段的构造点。 */
    public AgentRunMeta(
            Usage usage,
            List<ToolCall> tools,
            List<String> skillsApplied,
            List<SearchSummary> searches,
            String model,
            String requestedModel,
            String mode,
            List<AgentCitation> citations) {
        this(usage, tools, skillsApplied, searches, model, requestedModel, mode, citations, null);
    }

    /** 兼容尚无 bundle 字段的构造点与旧 JSON（缺省 null = 历史/未知）。 */
    public AgentRunMeta(
            Usage usage,
            List<ToolCall> tools,
            List<String> skillsApplied,
            List<SearchSummary> searches,
            String model,
            String requestedModel,
            String mode,
            List<AgentCitation> citations,
            AgentTrace trace) {
        this(usage, tools, skillsApplied, searches, model, requestedModel, mode, citations, trace, null);
    }

    public static final AgentRunMeta EMPTY = new AgentRunMeta(null, null, null, null);

    /**
     * Portal 落库（V4 BE-1b / Q5）：保留 trace 的结构与时钟，清空全部节点 I/O；站点 SSE 白名单与站点消息 DTO 仍不下发 trace。
     * bundle 是归属，必须保留。
     */
    public AgentRunMeta withPortalTrace() {
        if (trace == null) {
            return this;
        }
        AgentTrace stripped = trace.withoutIo();
        return stripped == trace
                ? this
                : new AgentRunMeta(
                        usage, tools, skillsApplied, searches, model, requestedModel, mode, citations, stripped, bundle);
    }

    /** 剥掉 trace（保留给只需过程摘要的调用方）。bundle 是归属，必须保留。 */
    public AgentRunMeta withoutTrace() {
        return trace == null
                ? this
                : new AgentRunMeta(
                        usage, tools, skillsApplied, searches, model, requestedModel, mode, citations, null, bundle);
    }

    /** 落库前由解析 bundle 的一方补上本轮配置来源；其余字段原样保留。 */
    public AgentRunMeta withBundle(Bundle bundle) {
        return new AgentRunMeta(
                usage, tools, skillsApplied, searches, model, requestedModel, mode, citations, trace, bundle);
    }

    public record Usage(int requests, int toolCalls, int inputTokens, int outputTokens) {
        public static final Usage EMPTY = new Usage(0, 0, 0, 0);
    }

    public record ToolCall(String name, boolean ok) {}

    public record SearchSummary(String query, int hitCount) {}

    /**
     * 本轮配置归属。{@code LIVE}：读已发布修订，带 {@code revisionNo} 与该修订快照的 contentHash；
     * {@code WORKING_COPY}：读工作副本，无修订号。工作副本可变且其装配只在 admin 侧，不记 hash
     * （contentHash 为 null）；不要为了补 hash 另造一份装配逻辑。
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Bundle(String source, Integer revisionNo, String contentHash) {
        public static final String SOURCE_LIVE = "LIVE";
        public static final String SOURCE_WORKING_COPY = "WORKING_COPY";

        public static Bundle live(int revisionNo, String contentHash) {
            return new Bundle(SOURCE_LIVE, revisionNo, contentHash);
        }

        public static Bundle workingCopy() {
            return new Bundle(SOURCE_WORKING_COPY, null, null);
        }
    }
}
