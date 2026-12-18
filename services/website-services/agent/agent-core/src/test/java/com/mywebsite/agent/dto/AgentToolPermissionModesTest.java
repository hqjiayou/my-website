package com.mywebsite.agent.dto;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** #296 审查修复回归：hash 稳定、fail-closed、阻断集。 */
class AgentToolPermissionModesTest {

    @Test
    void normalizeKeepsSortedOrderForHashStability() {
        Map<String, String> normalized = AgentToolPermissionModes.normalize(
                Map.of("zeta", "OFF", "alpha", "APPROVAL", "mid", "OFF"));
        assertEquals(List.of("alpha", "mid", "zeta"), List.copyOf(normalized.keySet()));
    }

    @Test
    void invalidModeFailsClosedToOff() {
        Map<String, String> normalized =
                AgentToolPermissionModes.normalize(Map.of("weather", "OF"));
        assertEquals("OFF", normalized.get("weather"));
    }

    @Test
    void blockedSkillIdsListsNonRunSorted() {
        assertEquals(
                List.of("a", "b"),
                AgentToolPermissionModes.blockedSkillIds(Map.of("b", "OFF", "a", "APPROVAL")));
        assertTrue(AgentToolPermissionModes.blockedSkillIds(Map.of()).isEmpty());
    }

    @Test
    void runnableSkillsExcludesBlocked() {
        assertEquals(
                List.of("keep"),
                AgentToolPermissionModes.runnableSkills(
                        List.of("keep", "drop"), Map.of("drop", "OFF")));
    }
}
