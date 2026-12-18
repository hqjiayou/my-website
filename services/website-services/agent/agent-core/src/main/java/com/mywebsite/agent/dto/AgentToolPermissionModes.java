package com.mywebsite.agent.dto;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * 工具（技能）三态权限（#296，V83 {@code agent.tool_permission_modes} JSON map）。
 *
 * <ul>
 *   <li>{@link #RUN}：可运行（默认，等于现行为）；</li>
 *   <li>{@link #APPROVAL}：需批准——无批准通道时不得静默放行（ADR-0004）：
 *       Portal 正式对话中不注册该技能，预览显式选中时明确报错；</li>
 *   <li>{@link #OFF}：关闭，不注册/不可调用。</li>
 * </ul>
 */
public final class AgentToolPermissionModes {

    public static final String RUN = "RUN";
    public static final String APPROVAL = "APPROVAL";
    public static final String OFF = "OFF";

    public static final Set<String> ALL = Set.of(RUN, APPROVAL, OFF);

    private AgentToolPermissionModes() {}

    /** 规范化：只保留非 RUN 的合法条目（RUN 是默认，不落盘，避免 hash 抖动）。 */
    public static Map<String, String> normalize(Map<String, String> raw) {
        if (raw == null || raw.isEmpty()) {
            return Map.of();
        }
        Map<String, String> out = new LinkedHashMap<>();
        raw.entrySet().stream()
                .filter(e -> e.getKey() != null && !e.getKey().isBlank() && e.getValue() != null)
                .sorted(Map.Entry.comparingByKey())
                .forEach(e -> {
                    String mode = e.getValue().trim().toUpperCase(Locale.ROOT);
                    // fail-closed：非法模式值按 OFF 处理，绝不静默变 RUN
                    if (!ALL.contains(mode)) {
                        out.put(e.getKey().trim(), OFF);
                    } else if (!RUN.equals(mode)) {
                        out.put(e.getKey().trim(), mode);
                    }
                });
        // 保序不可变：Map.copyOf 迭代序随机，会让 bundle hash 不可复现（审查 H3）
        return java.util.Collections.unmodifiableMap(out);
    }

    public static String modeOf(Map<String, String> modes, String skillId) {
        if (modes == null || skillId == null) {
            return RUN;
        }
        String mode = modes.get(skillId);
        return mode != null && ALL.contains(mode) ? mode : RUN;
    }

    /** 被三态阻断的技能 id（OFF/APPROVAL）：下发执行层从自选 catalog 排除。 */
    public static List<String> blockedSkillIds(Map<String, String> modes) {
        if (modes == null || modes.isEmpty()) {
            return List.of();
        }
        return modes.entrySet().stream()
                .filter(e -> !RUN.equals(modeOf(modes, e.getKey())))
                .map(Map.Entry::getKey)
                .sorted()
                .toList();
    }

    /** 运行时可注册技能：只留 RUN（OFF 关闭、APPROVAL 无批准通道不放行）。 */
    public static List<String> runnableSkills(List<String> skillIds, Map<String, String> modes) {
        if (skillIds == null) {
            return List.of();
        }
        return skillIds.stream().filter(id -> RUN.equals(modeOf(modes, id))).toList();
    }
}
