package com.mywebsite.agent.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.mywebsite.agent.mapper.JsonbStringTypeHandler;
import java.io.Serial;
import java.io.Serializable;
import java.time.OffsetDateTime;

/**
 * 已发布 AI 配置修订（表 {@code agent_ai_published_revision}，Flyway V78）。
 * append-only：无更新／删除业务路径；不继承 {@code AbstractAuditableEntity}。
 */
@TableName(value = "agent_ai_published_revision", autoResultMap = true)
public class AgentAiPublishedRevisionEntity implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    @TableId(value = "id", type = IdType.AUTO)
    private Long id;

    private Long agentId;

    private Integer revisionNo;

    @TableField(value = "snapshot_json", typeHandler = JsonbStringTypeHandler.class)
    private String snapshotJson;

    private Integer snapshotSchemaVersion;

    private String contentHash;

    private String note;

    private OffsetDateTime publishedAt;

    private Long publishedBy;

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public Long getAgentId() {
        return agentId;
    }

    public void setAgentId(Long agentId) {
        this.agentId = agentId;
    }

    public Integer getRevisionNo() {
        return revisionNo;
    }

    public void setRevisionNo(Integer revisionNo) {
        this.revisionNo = revisionNo;
    }

    public String getSnapshotJson() {
        return snapshotJson;
    }

    public void setSnapshotJson(String snapshotJson) {
        this.snapshotJson = snapshotJson;
    }

    public Integer getSnapshotSchemaVersion() {
        return snapshotSchemaVersion;
    }

    public void setSnapshotSchemaVersion(Integer snapshotSchemaVersion) {
        this.snapshotSchemaVersion = snapshotSchemaVersion;
    }

    public String getContentHash() {
        return contentHash;
    }

    public void setContentHash(String contentHash) {
        this.contentHash = contentHash;
    }

    public String getNote() {
        return note;
    }

    public void setNote(String note) {
        this.note = note;
    }

    public OffsetDateTime getPublishedAt() {
        return publishedAt;
    }

    public void setPublishedAt(OffsetDateTime publishedAt) {
        this.publishedAt = publishedAt;
    }

    public Long getPublishedBy() {
        return publishedBy;
    }

    public void setPublishedBy(Long publishedBy) {
        this.publishedBy = publishedBy;
    }
}
