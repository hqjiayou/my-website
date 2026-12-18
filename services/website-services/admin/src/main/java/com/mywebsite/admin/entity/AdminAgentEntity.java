package com.mywebsite.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.mywebsite.infra.entity.AbstractAuditableEntity;
import java.math.BigDecimal;

/**
 * Admin 侧对平台 {@code agent} 表的双映射实体（与 agent-core {@code AgentEntity} 同表不同模块）。
 *
 * <p>字段对齐 V1 + V8（{@code templateId}）；Appearance CMS 已于 V79 移除；{@code templateId} 另案。
 * admin 不依赖 agent-core，后台 Agent Core CRUD 仅通过本 Entity / {@code AdminAgentMapper} 访问。
 */
@TableName("agent")
public class AdminAgentEntity extends AbstractAuditableEntity {

    private String agentCode;
    private String agentName;
    private String agentType;
    /** V65：类型维度（#213）：SITE＝站点型 / AI_ONLY＝纯 AI 型；与 agentType（自由文本用途标签）无关。 */
    private String agentKind;
    private String status;
    private String defaultDomain;
    private String description;
    /** V8：选用模板；可空。 */
    private Long templateId;

    /** V70：Prompt 本地副本（#214 UoW-4）；NULL＝未配置。清空副本须写 null，须 ALWAYS。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String promptSystemPrompt;

    /** V70：本地副本温度（0–2）；NULL 用 Provider 默认。须 ALWAYS 同上。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private BigDecimal promptTemperature;

    /** V70：来源模板留痕（套用/另存时写入）；仅记录出处，模板变更不联动本地副本。须 ALWAYS 同上。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private Long promptTemplateId;

    /** V70：自有默认 skill 集（有序 JSON 数组文本）；NULL/空＝无自有集，解析回退 env 兜底。须 ALWAYS 同上。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String defaultSkillIds;

    /** V69：自有对话链·KEY 模式有序 entry_ids（JSON 数组文本）；NULL＝该模式未配链。清空链须写 null，须 ALWAYS。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String chainKeyEntryIds;

    /** V69：自有对话链·CLI 模式有序 entry_ids（JSON 数组文本）；NULL＝该模式未配链。清空链须写 null，须 ALWAYS。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String chainCliEntryIds;

    /** V78：当前对 Portal 正式对话生效的已发布修订 id；NULL＝从未 Publish。 */
    private Long liveRevisionId;

    /** V78：live 修订号（与 liveRevisionId 同步；不复用 version 乐观锁）。 */
    private Integer liveRevisionNo;

    /** V81：记忆策略 OFF / READ_ONLY / ON（V4 BE-2a，默认 ON）。 */
    private String memoryMode;

    /** V83：工具三态权限 JSON map（#296，只存非 RUN 条目；空=全 RUN）。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String toolPermissionModes;

    public String getAgentCode() {
        return agentCode;
    }

    public void setAgentCode(String agentCode) {
        this.agentCode = agentCode;
    }

    public String getAgentName() {
        return agentName;
    }

    public void setAgentName(String agentName) {
        this.agentName = agentName;
    }

    public String getAgentType() {
        return agentType;
    }

    public void setAgentType(String agentType) {
        this.agentType = agentType;
    }

    public String getAgentKind() {
        return agentKind;
    }

    public void setAgentKind(String agentKind) {
        this.agentKind = agentKind;
    }

    public String getStatus() {
        return status;
    }

    public void setStatus(String status) {
        this.status = status;
    }

    public String getDefaultDomain() {
        return defaultDomain;
    }

    public void setDefaultDomain(String defaultDomain) {
        this.defaultDomain = defaultDomain;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public Long getTemplateId() {
        return templateId;
    }

    public void setTemplateId(Long templateId) {
        this.templateId = templateId;
    }

    public String getChainKeyEntryIds() {
        return chainKeyEntryIds;
    }

    public void setChainKeyEntryIds(String chainKeyEntryIds) {
        this.chainKeyEntryIds = chainKeyEntryIds;
    }

    public String getChainCliEntryIds() {
        return chainCliEntryIds;
    }

    public void setChainCliEntryIds(String chainCliEntryIds) {
        this.chainCliEntryIds = chainCliEntryIds;
    }

    public String getPromptSystemPrompt() {
        return promptSystemPrompt;
    }

    public void setPromptSystemPrompt(String promptSystemPrompt) {
        this.promptSystemPrompt = promptSystemPrompt;
    }

    public BigDecimal getPromptTemperature() {
        return promptTemperature;
    }

    public void setPromptTemperature(BigDecimal promptTemperature) {
        this.promptTemperature = promptTemperature;
    }

    public Long getPromptTemplateId() {
        return promptTemplateId;
    }

    public void setPromptTemplateId(Long promptTemplateId) {
        this.promptTemplateId = promptTemplateId;
    }

    public String getDefaultSkillIds() {
        return defaultSkillIds;
    }

    public void setDefaultSkillIds(String defaultSkillIds) {
        this.defaultSkillIds = defaultSkillIds;
    }

    public Long getLiveRevisionId() {
        return liveRevisionId;
    }

    public void setLiveRevisionId(Long liveRevisionId) {
        this.liveRevisionId = liveRevisionId;
    }

    public Integer getLiveRevisionNo() {
        return liveRevisionNo;
    }

    public void setLiveRevisionNo(Integer liveRevisionNo) {
        this.liveRevisionNo = liveRevisionNo;
    }

    public String getMemoryMode() {
        return memoryMode;
    }

    public void setMemoryMode(String memoryMode) {
        this.memoryMode = memoryMode;
    }

    public String getToolPermissionModes() {
        return toolPermissionModes;
    }

    public void setToolPermissionModes(String toolPermissionModes) {
        this.toolPermissionModes = toolPermissionModes;
    }
}
