package com.mywebsite.admin.constant;

import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

/**
 * 模型通道目录（品牌 → 通道 → 模型）。品牌是模型来源，通道是「认证方式 + 实际请求后端
 * + 消耗的权益」；同一品牌的两个通道即使能调同名模型，额度与凭据也互不相干。
 *
 * <p>OAUTH 通道的账号在 CLI 代理（CPA）账号池：{@code cpaProvider} 是代理账号的 provider，
 * {@code cpaPrefix} 写进该通道全部账号的 prefix 元数据，请求模型名带 {@code cpaPrefix/}
 * 即只命中该通道的账号（不经前缀的请求不会落到别的通道）。
 *
 * <p>{@code supported=false} 的类型只为架构预留（上游 CPA 或 Python 尚未接入）：
 * 管理接口不返回、写接口拒绝，页面不得展示为已支持。
 */
public final class AdminAiModelChannelConstants {

    public static final String AUTH_OAUTH = "OAUTH";
    public static final String AUTH_API_KEY = "API_KEY";

    private AdminAiModelChannelConstants() {}

    public enum ChannelType {
        CODEX_OAUTH("Codex OAuth", "openai", AUTH_OAUTH, "openai:", "codex", "codex-oauth", true),
        OPENAI_API("OpenAI API", "openai", AUTH_API_KEY, "openai:", null, null, true),
        AZURE_OPENAI("Azure OpenAI", "openai", AUTH_API_KEY, "azure:", null, null, true),
        CLAUDE_OAUTH("Claude OAuth", "anthropic", AUTH_OAUTH, "openai:", "claude", "claude-oauth", true),
        ANTHROPIC_API("Anthropic API", "anthropic", AUTH_API_KEY, "anthropic:", null, null, true),
        ANTIGRAVITY("Antigravity", "google", AUTH_OAUTH, "openai:", "antigravity", "antigravity", true),
        GEMINI_API("Gemini API", "google", AUTH_API_KEY, "google:", null, null, true),
        GEMINI_CLI("Gemini CLI", "google", AUTH_OAUTH, "openai:", "gemini-cli", "gemini-cli", false),
        VERTEX_AI("Vertex AI", "google", AUTH_API_KEY, "google-vertex:", null, null, false),
        MUSE_CODE_OAUTH("Muse Code OAuth", "meta", AUTH_OAUTH, "openai:", "meta", "muse-oauth", true),
        META_API("Meta API", "meta", AUTH_API_KEY, "openai:", null, null, false);

        private final String label;
        private final String brand;
        private final String authType;
        private final String protocolPrefix;
        private final String cpaProvider;
        private final String cpaPrefix;
        private final boolean supported;

        ChannelType(
                String label,
                String brand,
                String authType,
                String protocolPrefix,
                String cpaProvider,
                String cpaPrefix,
                boolean supported) {
            this.label = label;
            this.brand = brand;
            this.authType = authType;
            this.protocolPrefix = protocolPrefix;
            this.cpaProvider = cpaProvider;
            this.cpaPrefix = cpaPrefix;
            this.supported = supported;
        }

        /** 通道行的默认展示名（同步新建 OAUTH 通道时写入）。 */
        public String label() {
            return label;
        }

        public String brand() {
            return brand;
        }

        public String authType() {
            return authType;
        }

        public boolean oauth() {
            return AUTH_OAUTH.equals(authType);
        }

        /** Portal 双模式归属：OAUTH 通道走 CLI 代理池，API_KEY 通道直连。 */
        public String entryMode() {
            return oauth() ? "CLI" : "KEY";
        }

        public String protocolPrefix() {
            return protocolPrefix;
        }

        public String cpaProvider() {
            return cpaProvider;
        }

        public String cpaPrefix() {
            return cpaPrefix;
        }

        public boolean supported() {
            return supported;
        }

        /** OAUTH 通道条目的完整 spec：经 CPA 的 OpenAI 兼容口，模型名带通道路由前缀。 */
        public String oauthSpec(String modelId) {
            return protocolPrefix + cpaPrefix + "/" + modelId;
        }

        /** 只认已接入的类型；未知或预留类型返回空。 */
        public static Optional<ChannelType> supportedOf(String raw) {
            if (raw == null || raw.isBlank()) {
                return Optional.empty();
            }
            String value = raw.trim().toUpperCase(Locale.ROOT);
            return Arrays.stream(values())
                    .filter(type -> type.supported && type.name().equals(value))
                    .findFirst();
        }

        /** 代理账号 provider → 已接入的 OAUTH 通道类型。 */
        public static Optional<ChannelType> ofCpaProvider(String provider) {
            if (provider == null || provider.isBlank()) {
                return Optional.empty();
            }
            String value = provider.trim().toLowerCase(Locale.ROOT);
            return Arrays.stream(values())
                    .filter(type -> type.supported && type.oauth() && value.equals(type.cpaProvider))
                    .findFirst();
        }
    }
}
