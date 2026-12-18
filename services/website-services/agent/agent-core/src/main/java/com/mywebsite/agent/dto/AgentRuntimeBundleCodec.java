package com.mywebsite.agent.dto;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Runtime Bundle ↔ 规范化 JSON / content_hash。字段键集合闭集；未知键拒绝解析。
 */
public final class AgentRuntimeBundleCodec {

    private static final ObjectMapper CANONICAL = new ObjectMapper()
            .configure(SerializationFeature.ORDER_MAP_ENTRIES_BY_KEYS, true);

    private static final java.util.Set<String> ROOT_KEYS = java.util.Set.of(
            "systemPrompt",
            "temperature",
            "promptTemplateId",
            "defaultSkillIds",
            "chainKeyEntryIds",
            "chainCliEntryIds",
            "mcp",
            "knowledgeBaseIds");

    /** 可选根键（V4 BE-2c）：仅非默认值时出现；缺省＝ON。 */
    private static final String MEMORY_MODE_KEY = "memoryMode";

    /** 可选根键（#296）：仅非空（有非 RUN 条目）时出现；缺省＝全 RUN。 */
    private static final String TOOL_PERMISSION_MODES_KEY = "toolPermissionModes";

    private static final java.util.Set<String> MCP_KEYS = java.util.Set.of("mode", "serverNames");

    private AgentRuntimeBundleCodec() {}

    public static String toCanonicalJson(AgentRuntimeBundle bundle) {
        try {
            return CANONICAL.writeValueAsString(toCanonicalNode(bundle));
        } catch (JsonProcessingException ex) {
            throw new BusinessException(ErrorCode.SYSTEM_ERROR);
        }
    }

    public static String contentHash(AgentRuntimeBundle bundle) {
        return sha256Hex(toCanonicalJson(bundle));
    }

    public static AgentRuntimeBundle parse(String snapshotJson) {
        if (snapshotJson == null || snapshotJson.isBlank()) {
            throw new BusinessException(ErrorCode.SYSTEM_ERROR);
        }
        try {
            JsonNode root = CANONICAL.readTree(snapshotJson);
            requireObject(root, "snapshot");
            requireRootKeys(root);
            ObjectNode mcpNode = requireObject(root.get("mcp"), "mcp");
            requireExactKeys(mcpNode, MCP_KEYS, "mcp");
            String mode = textOrNull(mcpNode.get("mode"));
            if (mode == null || mode.isBlank()) {
                mode = AgentAiMcpModes.INHERIT;
            }
            return new AgentRuntimeBundle(
                    textOrNull(root.get("systemPrompt")),
                    decimalOrNull(root.get("temperature")),
                    longOrNull(root.get("promptTemplateId")),
                    stringList(root.get("defaultSkillIds")),
                    longList(root.get("chainKeyEntryIds")),
                    longList(root.get("chainCliEntryIds")),
                    new AgentMcpSelection(mode.trim().toUpperCase(java.util.Locale.ROOT), stringList(mcpNode.get("serverNames"))),
                    longList(root.get("knowledgeBaseIds")),
                    memoryModeOrDefault(root.get(MEMORY_MODE_KEY)),
                    toolPermissionModesOrEmpty(root.get(TOOL_PERMISSION_MODES_KEY)));
        } catch (JsonProcessingException | IllegalArgumentException ex) {
            throw new BusinessException(ErrorCode.SYSTEM_ERROR);
        }
    }

    private static ObjectNode toCanonicalNode(AgentRuntimeBundle bundle) {
        ObjectNode root = CANONICAL.createObjectNode();
        if (bundle.systemPrompt() == null) {
            root.putNull("systemPrompt");
        } else {
            root.put("systemPrompt", bundle.systemPrompt());
        }
        if (bundle.temperature() == null) {
            root.putNull("temperature");
        } else {
            // 用纯小数文本落盘，避免 BigDecimal 节点的 scale／工程计数法抖动。
            root.put("temperature", bundle.temperature().toPlainString());
        }
        if (bundle.promptTemplateId() == null) {
            root.putNull("promptTemplateId");
        } else {
            root.put("promptTemplateId", bundle.promptTemplateId());
        }
        root.set("defaultSkillIds", stringArray(bundle.defaultSkillIds()));
        root.set("chainKeyEntryIds", longArray(bundle.chainKeyEntryIds()));
        root.set("chainCliEntryIds", longArray(bundle.chainCliEntryIds()));
        ObjectNode mcp = CANONICAL.createObjectNode();
        mcp.put("mode", bundle.mcp().mode());
        mcp.set("serverNames", stringArray(bundle.mcp().serverNames()));
        root.set("mcp", mcp);
        root.set("knowledgeBaseIds", longArray(bundle.knowledgeBaseIds()));
        // 默认 ON 不落键：存量 agent 的工作副本 / live hash 逐字不变，「与 live 同 hash → 409」照旧成立。
        if (!AgentMemoryModes.ON.equals(bundle.memoryMode())) {
            root.put(MEMORY_MODE_KEY, bundle.memoryMode());
        }
        if (!bundle.toolPermissionModes().isEmpty()) {
            ObjectNode modes = CANONICAL.createObjectNode();
            // 按键排序写入：hash 必须可复现，不依赖 Map 迭代序（审查 H3）
            bundle.toolPermissionModes().entrySet().stream()
                    .sorted(Map.Entry.comparingByKey())
                    .forEach(e -> modes.put(e.getKey(), e.getValue()));
            root.set(TOOL_PERMISSION_MODES_KEY, modes);
        }
        return root;
    }

    private static ArrayNode stringArray(List<String> values) {
        ArrayNode array = CANONICAL.createArrayNode();
        for (String value : values) {
            array.add(value);
        }
        return array;
    }

    private static ArrayNode longArray(List<Long> values) {
        ArrayNode array = CANONICAL.createArrayNode();
        for (Long value : values) {
            array.add(value);
        }
        return array;
    }

    private static ObjectNode requireObject(JsonNode node, String label) {
        if (node == null || !node.isObject()) {
            throw new IllegalArgumentException(label + " must be object");
        }
        return (ObjectNode) node;
    }

    private static void requireRootKeys(JsonNode root) {
        java.util.Set<String> expected = new java.util.HashSet<>(ROOT_KEYS);
        if (root.has(MEMORY_MODE_KEY)) {
            expected.add(MEMORY_MODE_KEY);
        }
        if (root.has(TOOL_PERMISSION_MODES_KEY)) {
            expected.add(TOOL_PERMISSION_MODES_KEY);
        }
        requireExactKeys(root, expected, "snapshot");
    }

    /** 显式写入的模式必须是闭集成员，否则视为损坏快照。 */
    private static Map<String, String> toolPermissionModesOrEmpty(JsonNode node) {
        if (node == null || node.isNull()) {
            return Map.of();
        }
        if (!node.isObject()) {
            throw new IllegalArgumentException("toolPermissionModes must be object");
        }
        Map<String, String> modes = new java.util.LinkedHashMap<>();
        Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
        while (fields.hasNext()) {
            Map.Entry<String, JsonNode> field = fields.next();
            String raw = field.getValue().asText();
            if (!AgentToolPermissionModes.ALL.contains(raw)) {
                throw new IllegalArgumentException("unknown tool permission mode " + raw);
            }
            modes.put(field.getKey(), raw);
        }
        return AgentToolPermissionModes.normalize(modes);
    }

    /** 显式写入的值必须是闭集成员（含 ON），否则视为损坏快照。 */
    private static String memoryModeOrDefault(JsonNode node) {
        if (node == null || node.isNull()) {
            return AgentMemoryModes.ON;
        }
        String raw = node.asText();
        if (!AgentMemoryModes.ALL.contains(raw)) {
            throw new IllegalArgumentException("unknown memoryMode " + raw);
        }
        return raw;
    }

    private static void requireExactKeys(JsonNode node, java.util.Set<String> expected, String label) {
        java.util.Set<String> actual = new java.util.LinkedHashSet<>();
        Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
        while (fields.hasNext()) {
            actual.add(fields.next().getKey());
        }
        if (!actual.equals(expected)) {
            throw new IllegalArgumentException(label + " keys must be closed set " + expected + " but was " + actual);
        }
    }

    private static String textOrNull(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        return node.asText();
    }

    private static BigDecimal decimalOrNull(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        if (node.isNumber()) {
            return node.decimalValue();
        }
        return new BigDecimal(node.asText());
    }

    private static Long longOrNull(JsonNode node) {
        if (node == null || node.isNull()) {
            return null;
        }
        return node.longValue();
    }

    private static List<String> stringList(JsonNode node) {
        if (node == null || node.isNull()) {
            return List.of();
        }
        if (!node.isArray()) {
            throw new IllegalArgumentException("expected array");
        }
        List<String> values = new ArrayList<>();
        for (JsonNode item : node) {
            if (item != null && !item.isNull()) {
                values.add(item.asText());
            }
        }
        return values;
    }

    private static List<Long> longList(JsonNode node) {
        if (node == null || node.isNull()) {
            return List.of();
        }
        if (!node.isArray()) {
            throw new IllegalArgumentException("expected array");
        }
        List<Long> values = new ArrayList<>();
        for (JsonNode item : node) {
            if (item != null && !item.isNull()) {
                values.add(item.longValue());
            }
        }
        return values;
    }

    private static String sha256Hex(String canonicalJson) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(canonicalJson.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    /** MCP mode 常量（避免 entity 循环依赖进 codec）。 */
    private static final class AgentAiMcpModes {
        static final String INHERIT = "INHERIT";

        private AgentAiMcpModes() {}
    }
}
