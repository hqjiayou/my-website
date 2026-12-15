package com.mywebsite.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

/**
 * trusted-proxies 护栏（Issue #136）：dev 与 prod 都必须是 {@code (?!)}。
 * 匹配到对端时 Netty 会用转发头第一段覆盖 TCP 对端，环境变量收窄成 LB 正则也会重新打开这条路径。
 * 不启 Spring 上下文。
 */
class GatewayProdTrustedProxiesConfigTest {

    @Test
    void prodProfileTrustsNoPeer() throws IOException {
        String yaml = readClasspathYaml("/application-prod.yml");

        assertThat(yaml).contains("trusted-proxies: \"(?!)\"");
        assertThat(yaml).doesNotContain("trusted-proxies: \".*\"");
        assertThat(yaml).doesNotContain("${SPRING_CLOUD_GATEWAY_SERVER_WEBFLUX_TRUSTED_PROXIES}");
    }

    @Test
    void defaultProfileTrustsNoPeer() throws IOException {
        String yaml = readClasspathYaml("/application.yml");

        assertThat(yaml).contains("trusted-proxies: \"(?!)\"");
        assertThat(yaml).doesNotContain("trusted-proxies: \".*\"");
        assertThat(yaml).contains("forward-headers-strategy: none");
    }

    private static String readClasspathYaml(String path) throws IOException {
        try (InputStream in = GatewayProdTrustedProxiesConfigTest.class.getResourceAsStream(path)) {
            assertThat(in).as(path + " 应在 gateway classpath 上").isNotNull();
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
