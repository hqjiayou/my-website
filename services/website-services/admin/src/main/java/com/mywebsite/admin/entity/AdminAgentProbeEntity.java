package com.mywebsite.admin.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.mywebsite.infra.entity.AbstractAuditableEntity;
import java.time.OffsetDateTime;

/** V6 探针台探针（表 {@code agent_probe}，V85，G10）。 */
@TableName("agent_probe")
public class AdminAgentProbeEntity extends AbstractAuditableEntity {

    private Long agentId;
    private String question;
    private String kind;
    private String expectContains;
    private Integer sortOrder;
    private String lastStatus;
    private String lastAnswer;
    private OffsetDateTime lastRunAt;
    /** 上輪運行前凍結的配置指紋（V87）；NULL=舊數據無指紋，結論判未知。 */
    private String fingerprint;

    public Long getAgentId() { return agentId; }
    public void setAgentId(Long agentId) { this.agentId = agentId; }
    public String getQuestion() { return question; }
    public void setQuestion(String question) { this.question = question; }
    public String getKind() { return kind; }
    public void setKind(String kind) { this.kind = kind; }
    public String getExpectContains() { return expectContains; }
    public void setExpectContains(String expectContains) { this.expectContains = expectContains; }
    public Integer getSortOrder() { return sortOrder; }
    public void setSortOrder(Integer sortOrder) { this.sortOrder = sortOrder; }
    public String getLastStatus() { return lastStatus; }
    public void setLastStatus(String lastStatus) { this.lastStatus = lastStatus; }
    public String getLastAnswer() { return lastAnswer; }
    public void setLastAnswer(String lastAnswer) { this.lastAnswer = lastAnswer; }
    public OffsetDateTime getLastRunAt() { return lastRunAt; }
    public void setLastRunAt(OffsetDateTime lastRunAt) { this.lastRunAt = lastRunAt; }
    public String getFingerprint() { return fingerprint; }
    public void setFingerprint(String fingerprint) { this.fingerprint = fingerprint; }
}
