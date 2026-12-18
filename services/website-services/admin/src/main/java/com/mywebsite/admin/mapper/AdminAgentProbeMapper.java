package com.mywebsite.admin.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.mywebsite.admin.entity.AdminAgentProbeEntity;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

@Mapper
public interface AdminAgentProbeMapper extends BaseMapper<AdminAgentProbeEntity> {

    /**
     * 同步 token：该 Agent 探针行（含逻辑删除行）的最大 id，无行返回 0。
     * 逻辑删除行不被 BaseMapper 查询返回，故走原生 SQL（#298 UoW-1）。
     */
    @Select("SELECT COALESCE(MAX(id), 0) FROM agent_probe WHERE agent_id = #{agentId}")
    long maxProbeRowId(@Param("agentId") long agentId);

    /** 锁 Agent 行串行化整表替换；Agent 不存在返回 null。 */
    @Select("SELECT id FROM agent WHERE id = #{agentId} FOR UPDATE")
    Long lockAgentRow(@Param("agentId") long agentId);

    /**
     * 空集替换的墓碑行：已逻辑删除、永不出现在列表中，只为让 syncToken 前进，
     * 使「清空」也是一次可被并发校验感知的写入（#298 UoW-1）。
     */
    @Insert("INSERT INTO agent_probe (agent_id, question, kind, sort_order, deleted)"
            + " VALUES (#{agentId}, '', 'functional', -1, TRUE)")
    int insertTombstone(@Param("agentId") long agentId);
}
