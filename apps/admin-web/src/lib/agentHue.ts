/** V6 身份色 12 环：色相 15+30k，k 由 agent id 哈希分配；撞色靠后续手动改色（存 Agent 偏好）。 */
export function agentHue(agentId: number): number {
  const k = Math.abs((agentId * 2654435761) >>> 0) % 12
  return 15 + 30 * k
}
