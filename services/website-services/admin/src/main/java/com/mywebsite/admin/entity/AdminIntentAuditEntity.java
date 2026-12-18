package com.mywebsite.admin.entity;

import com.baomidou.mybatisplus.annotation.TableName;
import com.mywebsite.infra.entity.AbstractAuditableEntity;

/** V6 意图命令层审计（表 {@code intent_audit}，V84）。 */
@TableName("intent_audit")
public class AdminIntentAuditEntity extends AbstractAuditableEntity {

    private String action;
    private String detail;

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
}
