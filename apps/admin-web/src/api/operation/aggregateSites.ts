import { agentApi } from '@/api/apps/agentApi'
import type { PageResult, AgentListItem } from '@/types/site'

const MAX_SITE_PAGES = 10
const SITE_PAGE_SIZE = 100
/** 单站内容/媒体翻页上限，避免无限 fan-out；触顶且未取尽则视为该站失败。 */
const MAX_RESOURCE_PAGES = 50
const RESOURCE_PAGE_SIZE = 100

/** 跨站聚合：拉取当前账号可见的全部站点（有页数上限，避免无限 fan-out）。 */
export async function listAllSitesForAggregation(): Promise<AgentListItem[]> {
  const sites: AgentListItem[] = []
  for (let pageNum = 1; pageNum <= MAX_SITE_PAGES; pageNum++) {
    const page = await agentApi.listSites({ pageNum, pageSize: SITE_PAGE_SIZE })
    sites.push(...page.records)
    if (sites.length >= page.total || page.records.length === 0) break
  }
  return sites
}

/**
 * 单站列表全量拉取（按服务端 total 翻页），供跨站聚合使用。
 * 触顶仍未取尽时抛错，禁止静默截断冒充完整结果。
 */
export async function listAllPagesForAggregation<T>(
  fetchPage: (pageNum: number, pageSize: number) => Promise<PageResult<T>>,
): Promise<T[]> {
  const items: T[] = []
  for (let pageNum = 1; pageNum <= MAX_RESOURCE_PAGES; pageNum++) {
    const page = await fetchPage(pageNum, RESOURCE_PAGE_SIZE)
    items.push(...page.records)
    if (items.length >= page.total || page.records.length === 0) {
      return items
    }
  }
  throw new Error(`resource pages truncated at ${MAX_RESOURCE_PAGES}×${RESOURCE_PAGE_SIZE}`)
}

/** 跨站聚合时部分子请求失败：禁止把部分结果当完整列表返回。 */
export class OperationAggregationError extends Error {
  readonly failedAgentLabels: string[]

  constructor(failedAgentLabels: string[]) {
    super(`OPERATION_AGGREGATION_PARTIAL:${failedAgentLabels.join(',')}`)
    this.name = 'OperationAggregationError'
    this.failedAgentLabels = failedAgentLabels
  }
}

export function isOperationAggregationError(error: unknown): error is OperationAggregationError {
  return error instanceof OperationAggregationError
}

export function paginateClient<T>(
  items: T[],
  pageNum: number,
  pageSize: number,
): PageResult<T> {
  const total = items.length
  const start = (pageNum - 1) * pageSize
  return {
    records: items.slice(start, start + pageSize),
    total,
    pageNum,
    pageSize,
  }
}
