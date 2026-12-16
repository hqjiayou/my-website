package com.mywebsite.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;

/** Agent 记忆策略与治理（V4 BE-2a / BE-2b）。 */
public final class AdminAgentMemoryDtos {

    private AdminAgentMemoryDtos() {}

    /** 工作副本里的记忆策略：OFF / READ_ONLY / ON。 */
    public record AdminAgentMemoryPolicyDto(String memoryMode) {}

    public record AdminAgentMemoryPolicyUpdateRequest(
            @NotBlank @Pattern(regexp = "OFF|READ_ONLY|ON") String memoryMode) {}
}
