package com.mywebsite.admin.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.mywebsite.infra.entity.AbstractAuditableEntity;

/** V6 意图命令层审计（表 {@code intent_audit}，V84）。 */
@TableName("intent_audit")
public class AdminIntentAuditEntity extends AbstractAuditableEntity {

    private String action;
    private String detail;
    /** 操作者快照：後端從登入態寫入，不接受前端自報身份。 */
    private Long actorUserId;
    private String actorUsername;
    /** 內容來源：目前固定 CLIENT_REPORTED（action/detail 為前端自報）。 */
    private String contentSource;

    public String getAction() {
        return action;
    }

    public void setAction(String action) {
        this.action = action;
    }

    public String getDetail() {
        return detail;
    }

    public void setDetail(String detail) {
        this.detail = detail;
    }

    public Long getActorUserId() {
        return actorUserId;
    }

    public void setActorUserId(Long actorUserId) {
        this.actorUserId = actorUserId;
    }

    public String getActorUsername() {
        return actorUsername;
    }

    public void setActorUsername(String actorUsername) {
        this.actorUsername = actorUsername;
    }

    public String getContentSource() {
        return contentSource;
    }

    public void setContentSource(String contentSource) {
        this.contentSource = contentSource;
    }
}
