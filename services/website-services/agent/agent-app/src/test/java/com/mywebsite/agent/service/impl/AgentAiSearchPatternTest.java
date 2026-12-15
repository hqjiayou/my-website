package com.mywebsite.agent.service.impl;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

/** 全文搜索的 LIKE 模式转义：用户输入里的通配符必须按字面量匹配，不能放大结果集。 */
class AgentAiSearchPatternTest {

    @Test
    void wrapsPlainQuery() {
        assertThat(AgentAiConversationServiceImpl.likePattern("关键")).isEqualTo("%关键%");
    }

    @Test
    void escapesPercentAndUnderscore() {
        assertThat(AgentAiConversationServiceImpl.likePattern("50%_")).isEqualTo("%50\\%\\_%");
    }

    @Test
    void escapesBackslashFirst() {
        assertThat(AgentAiConversationServiceImpl.likePattern("a\\b")).isEqualTo("%a\\\\b%");
    }
}
