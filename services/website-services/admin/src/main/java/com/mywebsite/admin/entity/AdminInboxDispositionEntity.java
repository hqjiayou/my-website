package com.mywebsite.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.mywebsite.infra.entity.AbstractAuditableEntity;
import java.time.OffsetDateTime;

/** V6 收件箱处置（表 {@code inbox_disposition}，V84）：忽略/静音，dismissedUntil 空=永久。 */
@TableName("inbox_disposition")
public class AdminInboxDispositionEntity extends AbstractAuditableEntity {

    private String itemKey;
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private OffsetDateTime dismissedUntil;

    public String getItemKey() {
        return itemKey;
    }

    public void setItemKey(String itemKey) {
        this.itemKey = itemKey;
    }

    public OffsetDateTime getDismissedUntil() {
        return dismissedUntil;
    }

    public void setDismissedUntil(OffsetDateTime dismissedUntil) {
        this.dismissedUntil = dismissedUntil;
    }
}
