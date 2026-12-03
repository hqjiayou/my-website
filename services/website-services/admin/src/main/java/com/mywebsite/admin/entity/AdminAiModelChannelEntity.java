package com.mywebsite.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.mywebsite.infra.entity.AbstractAuditableEntity;

/** 模型通道（表 {@code agent_model_channel}，Flyway V75）。{@code apiKey} 不得写入接口响应。 */
@TableName("agent_model_channel")
public class AdminAiModelChannelEntity extends AbstractAuditableEntity {

    private String channelType;
    private String displayName;

    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String apiKey;

    /** 可清空：null 必须写入 DB，不能被 NOT_NULL 策略跳过。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String baseUrl;

    public String getChannelType() {
        return channelType;
    }

    public void setChannelType(String channelType) {
        this.channelType = channelType;
    }

    public String getDisplayName() {
        return displayName;
    }

    public void setDisplayName(String displayName) {
        this.displayName = displayName;
    }

    public String getApiKey() {
        return apiKey;
    }

    public void setApiKey(String apiKey) {
        this.apiKey = apiKey;
    }

    public String getBaseUrl() {
        return baseUrl;
    }

    public void setBaseUrl(String baseUrl) {
        this.baseUrl = baseUrl;
    }
}
