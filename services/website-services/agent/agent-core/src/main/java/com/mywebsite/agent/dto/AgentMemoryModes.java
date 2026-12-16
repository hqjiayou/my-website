package com.mywebsite.agent.dto;

import java.util.Locale;
import java.util.Set;

/**
 * Agent 记忆策略（V81 {@code agent.memory_mode}，V4 BE-2a）。
 *
 * <ul>
 *   <li>{@link #OFF}：不注入已有记忆，也不抽取新记忆；</li>
 *   <li>{@link #READ_ONLY}：只注入已有记忆，不抽取；</li>
 *   <li>{@link #ON}：注入＋抽取（默认，等于 V81 之前的行为）。</li>
 * </ul>
 */
public final class AgentMemoryModes {

    public static final String OFF = "OFF";
    public static final String READ_ONLY = "READ_ONLY";
    public static final String ON = "ON";

    public static final Set<String> ALL = Set.of(OFF, READ_ONLY, ON);

    private AgentMemoryModes() {}

    /** 空 / 未知值一律按默认 {@link #ON}（与列默认一致，脏数据不改变现行为）。 */
    public static String normalize(String raw) {
        if (raw == null || raw.isBlank()) {
            return ON;
        }
        String upper = raw.trim().toUpperCase(Locale.ROOT);
        return ALL.contains(upper) ? upper : ON;
    }

    /** 是否向执行层注入该用户的已有记忆。 */
    public static boolean injects(String mode) {
        return !OFF.equals(normalize(mode));
    }

    /** 是否允许执行层抽取并回写新记忆。 */
    public static boolean extracts(String mode) {
        return ON.equals(normalize(mode));
    }
}
