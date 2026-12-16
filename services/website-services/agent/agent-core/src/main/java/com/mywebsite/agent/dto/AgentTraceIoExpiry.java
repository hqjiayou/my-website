package com.mywebsite.agent.dto;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;

/**
 * Trace 节点 I/O 摘录的保留期清理（V4 Q7 保留期）：只改 {@code agent_meta.trace.spans[*]} 的摘录字段，
 * Trace 本身（结构、时钟、状态、其余属性）保留。
 *
 * <p>对带非空 {@code input}/{@code output} 的节点：两者置 null，去掉 {@code ioTruncated}/{@code ioDropped}，
 * 标 {@code attributes.ioExpired=true}。{@code outputOmitted} 是"按设计不摘录"，保留。只动 JSON 树，
 * 不经 {@link AgentTrace} 反序列化，未知字段原样保留；不改 schemaVersion。
 */
public final class AgentTraceIoExpiry {

    public static final String EXPIRED_ATTRIBUTE = "ioExpired";

    private AgentTraceIoExpiry() {}

    /** 原地清理 {@code agentMeta}（ASSISTANT 消息的 agent_meta 根对象）；有改动返回 true。 */
    public static boolean expire(JsonNode agentMeta) {
        if (agentMeta == null || !agentMeta.isObject()) {
            return false;
        }
        JsonNode spans = agentMeta.path("trace").path("spans");
        if (!spans.isArray()) {
            return false;
        }
        boolean changed = false;
        for (JsonNode span : spans) {
            if (!(span instanceof ObjectNode node) || !(hasValue(node.get("input")) || hasValue(node.get("output")))) {
                continue;
            }
            node.putNull("input");
            node.putNull("output");
            JsonNode attributes = node.get("attributes");
            ObjectNode attrs = attributes instanceof ObjectNode existing ? existing : node.putObject("attributes");
            attrs.remove("ioTruncated");
            attrs.remove("ioDropped");
            attrs.put(EXPIRED_ATTRIBUTE, true);
            changed = true;
        }
        return changed;
    }

    private static boolean hasValue(JsonNode value) {
        return value != null && !value.isNull() && !value.isMissingNode();
    }
}
