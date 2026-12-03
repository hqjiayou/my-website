package com.mywebsite.agent.client;

import com.fasterxml.jackson.databind.JsonNode;
import com.mywebsite.agent.dto.AgentChatRequest;
import com.mywebsite.agent.dto.AgentChatResponse;
import com.mywebsite.agent.dto.AgentEvalReports;
import com.mywebsite.agent.dto.AgentExperienceExtractRequest;
import com.mywebsite.agent.dto.AgentExperienceExtractResult;
import com.mywebsite.agent.dto.AgentMcpReady;
import com.mywebsite.agent.dto.AgentModelSelection;
import com.mywebsite.agent.dto.AgentOcrImageRequest;
import com.mywebsite.agent.dto.AgentOcrPdfRequest;
import com.mywebsite.agent.dto.AgentOcrPdfResult;
import com.mywebsite.agent.dto.AgentPingResponse;
import com.mywebsite.agent.dto.AgentReembedPrepareResult;
import com.mywebsite.agent.dto.AgentRetrievalDocument;
import com.mywebsite.agent.dto.AgentRetrievalPartitionStats;
import com.mywebsite.agent.dto.AgentRetrievalSearchRequest;
import com.mywebsite.agent.dto.AgentRetrievalSearchResult;
import com.mywebsite.agent.dto.AgentIndexedDocument;
import com.mywebsite.agent.dto.AgentRuntimeConfigPayload;
import com.mywebsite.agent.dto.AgentRuntimeConfigPushResult;
import com.mywebsite.agent.dto.AgentRuntimeStatus;
import com.mywebsite.agent.dto.AgentSkillCatalog;
import com.mywebsite.agent.dto.AgentSkillSummary;
import java.util.List;

public interface AgentClient {

    AgentPingResponse ping();

    /** 运行时快照（Provider / Fallback / MCP / 预算）；不可达时抛 BusinessException。 */
    AgentRuntimeStatus runtimeStatus();

    /**
     * MCP 深检（全局启用集）。进程可达时返回探测明细（含 503 的 servers）；连不上 agent-services 才抛 BusinessException。
     */
    AgentMcpReady mcpReady();

    /**
     * 按名字限制的 MCP 深检。{@code onlyNames} 为空列表时不探任何 server；
     * 非空时只探这些名字与全局启用集的交集。
     */
    AgentMcpReady mcpReady(List<String> onlyNames);

    AgentChatResponse chat(AgentChatRequest request);

    /** agent-services 技能目录（平台能力，与站点无关）。 */
    List<AgentSkillSummary> listSkills();

    /**
     * 技能目录全量快照（Issue #214 UoW-6）：条目元数据全量＋自选开关进程状态，
     * 供平台货架页；与 {@link #listSkills()} 同一 Python 端点，旧方法口径不变。
     */
    AgentSkillCatalog skillCatalog();

    /**
     * 评测报告清单（Issue #276 UoW-2）：枚举 agent-services 本地 evals/reports
     * 目录的只读摘要（评测/运行/实验/rescore 四类＋other），供后台「实验与
     * 评测」页列表；与 {@link #skillCatalog()} 同口径，agent-services 不可用
     * 时抛 BusinessException。
     */
    AgentEvalReports evalReports();

    /**
     * 单份评测报告全量 JSON（Issue #276 UoW-2，设计稿 R3 透传口径）：不做
     * 全字段 DTO，原文 JsonNode 透传给管理面。报告不存在（Python 404
     * REPORT_NOT_FOUND）时返回 {@code null}、不抛异常，由调用方转管理面
     * not-found；其余失败抛 BusinessException。
     */
    JsonNode evalReport(String name);

    /**
     * 流式 chat：转发 agent-services 的应用层 SSE 事件。
     * 连接前校验失败抛 BusinessException；流中错误以 ERROR 事件送达 listener。
     */
    void chatStream(AgentChatRequest request, AgentStreamListener listener);

    /** KB 派生索引同步（同 sourceId 覆盖）；检索未配置时抛 RETRIEVAL_NOT_CONFIGURED，message 列出缺的键。 */
    void upsertRetrievalDocument(AgentRetrievalDocument document);

    /**
     * 重嵌前探针。维度不一致且未确认重建时抛 {@link AgentDimensionChangeRequiredException}，
     * 携带目标维度与当前列维度。
     */
    AgentReembedPrepareResult prepareReembed(AgentModelSelection selection, boolean confirmRecreate);

    /** 从派生索引移除文档（按其所属空间分区，Issue #209 UoW-2）。 */
    void deleteRetrievalDocument(String baseId, String sourceId);

    /** 清空某知识空间的整个派生索引分区（删库/删站点时的兜底清扫，Issue #209 UoW-2）。 */
    void deleteRetrievalDocumentsByBase(String baseId);

    /** 某知识空间在派生索引中的已索引文档清单（按空间核对索引现状，Issue #209 UoW-2）。 */
    List<AgentIndexedDocument> listIndexedDocuments(String baseId);

    /**
     * 某分区在派生索引中的对账统计：已索引 sourceId 清单＋块行总数（Issue #209 UoW-5
     * 全量重建对账用）。分区键也可是旧 agent id（查遗留分区残留）。
     */
    AgentRetrievalPartitionStats retrievalPartitionStats(String baseId);

    /** 知识检索。检索未配置时抛 BusinessException（EXTERNAL_DEPENDENCY_BLOCKED，与 upsert 相同）。 */
    AgentRetrievalSearchResult searchRetrieval(AgentRetrievalSearchRequest request);

    /**
     * 扫描版 PDF 转写（模型原生文档理解）。模型链未配置或全部失败时抛
     * BusinessException（EXTERNAL_DEPENDENCY_BLOCKED）；调用方决定是否降级。
     */
    AgentOcrPdfResult ocrPdf(AgentOcrPdfRequest request);

    /**
     * 图片转写（知识库图片上传，模型原生视觉理解）。响应与 {@link #ocrPdf} 同形状，
     * 复用 AgentOcrPdfResult 承载。失败语义同 ocrPdf。
     */
    AgentOcrPdfResult ocrImage(AgentOcrImageRequest request);

    /**
     * 经验提炼（Issue #184 UoW-2）：对预筛出的信号轮跑一次独立提炼，返回结构化候选
     * 与用量。模型链未配置或提炼失败时抛 BusinessException（EXTERNAL_DEPENDENCY_BLOCKED），
     * 调用方按批次失败计；无可提炼时返回空候选列表，不是错误。
     */
    AgentExperienceExtractResult extractExperience(AgentExperienceExtractRequest request);

    /**
     * 推送运行配置四项到 agent-services 热替换（Issue #146 UoW-1）。
     * 与本接口其他方法不同：推送失败不抛异常，结果以
     * {@link AgentRuntimeConfigPushResult} 返回（APPLIED/BLOCKED/FAILED），
     * 由调用方落 last_push_* 状态列；载荷含密钥明文，实现不得写入日志。
     */
    AgentRuntimeConfigPushResult pushRuntimeConfig(AgentRuntimeConfigPayload payload);
}
