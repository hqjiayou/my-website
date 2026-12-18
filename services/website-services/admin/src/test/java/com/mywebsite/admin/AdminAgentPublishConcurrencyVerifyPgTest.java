package com.mywebsite.admin;

import static org.assertj.core.api.Assertions.assertThat;

import com.mywebsite.admin.entity.AdminAgentEntity;
import com.mywebsite.admin.exception.AdminLiveRevisionConflictException;
import com.mywebsite.admin.mapper.AdminAgentMapper;
import com.mywebsite.admin.service.AdminAgentPublishedRevisionService;
import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.autoconfigure.data.redis.RedisAutoConfiguration;
import org.springframework.boot.autoconfigure.data.redis.RedisRepositoriesAutoConfiguration;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/**
 * Agent Publish / 设为线上 的并发回归（V4 BE-3a / BE-3b / BE-3d）：真实 PostgreSQL 上验证
 * agent 行 {@code FOR UPDATE} 串行化、{@code expectedLiveRevisionNo} 前置条件，以及永不外泄 500 / 重复发布号。
 *
 * <p>MVC 测试跑在 H2 上，{@code FOR UPDATE} 的行锁语义与 PG 不同，所以并发只在这里验证。
 *
 * <p>{@code mvn test -Ppersistence-verify-pg -pl admin -am -Dtest=AdminAgentPublishConcurrencyVerifyPgTest}
 */
@Tag("verifyPg")
@SpringBootTest(classes = AdminApplication.class)
@ActiveProfiles("verify-pg")
@ImportAutoConfiguration(
        exclude = {
            RedisAutoConfiguration.class,
            RedisRepositoriesAutoConfiguration.class,
        })
class AdminAgentPublishConcurrencyVerifyPgTest {

    private static final int THREADS = 8;

    @Autowired
    private AdminAgentPublishedRevisionService service;

    @Autowired
    private AdminAgentMapper agentMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    /** 所有线程都带 expectedLiveRevisionNo=0：只能有一个成功，其余是带 currentLiveRevisionNo 的 409。 */
    @Test
    void concurrentPublishWithSameExpectedLiveYieldsExactlyOneWinner() throws Exception {
        long agentId = createAgentWithWorkingCopy("one-winner");

        List<Outcome> outcomes = runConcurrently(THREADS, i -> () -> {
            service.publish(agentId, "t" + i, 0);
            return null;
        });

        long ok = outcomes.stream().filter(o -> o.error == null).count();
        assertThat(ok).as("成功数").isEqualTo(1);
        for (Outcome o : outcomes) {
            if (o.error != null) {
                assertThat(o.error).isInstanceOf(AdminLiveRevisionConflictException.class);
                assertThat(((AdminLiveRevisionConflictException) o.error).getCurrentLiveRevisionNo())
                        .isEqualTo(1);
            }
        }
        assertThat(revisionNos(agentId)).containsExactly(1);
        assertThat(liveNo(agentId)).isEqualTo(1);
    }

    /**
     * 无前置条件、每个线程先改 prompt 再发布：首发成功后其余线程因已有 live 且前置缺省被 409 拒绝
     * （AdminLiveRevisionConflictException，属 CONFLICT），不允许 DuplicateKey / 500；
     * 成功的发布号连续、唯一，live 指针指向最大号。
     */
    @Test
    void concurrentPublishNeverProducesDuplicateRevisionNoOrServerError() throws Exception {
        long agentId = createAgentWithWorkingCopy("no-dup");

        List<Outcome> outcomes = runConcurrently(THREADS, i -> () -> {
            jdbcTemplate.update("UPDATE agent SET prompt_system_prompt = ? WHERE id = ?", "prompt-" + i, agentId);
            service.publish(agentId, "t" + i, null);
            return null;
        });

        long ok = outcomes.stream().filter(o -> o.error == null).count();
        assertThat(ok).as("至少有一个发布成功").isGreaterThanOrEqualTo(1);
        for (Outcome o : outcomes) {
            if (o.error != null) {
                assertThat(o.error)
                        .as("失败只能是业务 409，不能是 DuplicateKey/500：%s", o.error)
                        .isInstanceOfSatisfying(
                                BusinessException.class,
                                ex -> assertThat(ex.getCode()).isEqualTo(ErrorCode.CONFLICT.getCode()));
            }
        }
        List<Integer> nos = revisionNos(agentId);
        assertThat(nos).hasSize((int) ok);
        for (int k = 0; k < nos.size(); k++) {
            assertThat(nos.get(k)).isEqualTo(k + 1);
        }
        assertThat(liveNo(agentId)).isEqualTo(nos.size());
    }

    /** 并发 set-live：都以“当前 live=3”为前提切到不同旧版本，只有一个能成功。 */
    @Test
    void concurrentSetLiveWithSameExpectedLiveYieldsExactlyOneWinner() throws Exception {
        long agentId = createAgentWithWorkingCopy("setlive");
        for (int n = 1; n <= 3; n++) {
            jdbcTemplate.update("UPDATE agent SET prompt_system_prompt = ? WHERE id = ?", "v" + n, agentId);
            service.publish(agentId, "r" + n, n - 1);
        }
        assertThat(liveNo(agentId)).isEqualTo(3);

        List<Outcome> outcomes = runConcurrently(2, i -> () -> {
            service.setLive(agentId, i + 1, 3);
            return null;
        });

        assertThat(outcomes.stream().filter(o -> o.error == null).count()).isEqualTo(1);
        outcomes.stream()
                .filter(o -> o.error != null)
                .forEach(o -> assertThat(o.error).isInstanceOf(AdminLiveRevisionConflictException.class));
        assertThat(liveNo(agentId)).isIn(1, 2);
        assertThat(revisionNos(agentId)).containsExactly(1, 2, 3);
    }

    // ---- helpers ----

    private record Outcome(Throwable error) {}

    @FunctionalInterface
    private interface TaskFactory {
        Callable<Void> create(int index);
    }

    private List<Outcome> runConcurrently(int threads, TaskFactory factory) throws Exception {
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        try {
            CountDownLatch ready = new CountDownLatch(threads);
            CountDownLatch go = new CountDownLatch(1);
            List<Future<Outcome>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                Callable<Void> task = factory.create(i);
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    go.await();
                    try {
                        task.call();
                        return new Outcome(null);
                    } catch (Throwable t) {
                        return new Outcome(t);
                    }
                }));
            }
            assertThat(ready.await(10, TimeUnit.SECONDS)).isTrue();
            go.countDown();
            List<Outcome> outcomes = new ArrayList<>();
            for (Future<Outcome> f : futures) {
                outcomes.add(f.get(60, TimeUnit.SECONDS));
            }
            return outcomes;
        } finally {
            pool.shutdownNow();
        }
    }

    private long createAgentWithWorkingCopy(String prefix) {
        AdminAgentEntity agent = new AdminAgentEntity();
        agent.setAgentCode(prefix + "_" + UUID.randomUUID().toString().substring(0, 8));
        agent.setAgentName("Publish concurrency");
        agent.setAgentType("CAR_REPAIR");
        agent.setStatus("ACTIVE");
        agentMapper.insert(agent);
        long agentId = agent.getId();
        jdbcTemplate.update(
                "UPDATE agent SET prompt_system_prompt = ?, prompt_temperature = ?, default_skill_ids = ?,"
                        + " chain_key_entry_ids = ?, chain_cli_entry_ids = ? WHERE id = ?",
                "initial prompt",
                new java.math.BigDecimal("0.40"),
                "[\"skill-a\"]",
                "[]",
                "[]",
                agentId);
        return agentId;
    }

    private List<Integer> revisionNos(long agentId) {
        return jdbcTemplate.queryForList(
                "SELECT revision_no FROM agent_ai_published_revision WHERE agent_id = ? ORDER BY revision_no",
                Integer.class,
                agentId);
    }

    private Integer liveNo(long agentId) {
        return jdbcTemplate.queryForObject("SELECT live_revision_no FROM agent WHERE id = ?", Integer.class, agentId);
    }
}
