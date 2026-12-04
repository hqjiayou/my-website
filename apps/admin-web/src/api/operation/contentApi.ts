/**
 * 运营「全局内容」中心。
 *
 * 无专用跨站后端；通过 fan-out 站点级 REAL API 聚合（`/admin/agents/{agentId}/contents`）。
 */
import { contentApi } from '@/api/apps/contentApi'
import type { ContentListItem } from '@/types/content'
import type { PageResult } from '@/types/site'

import {
  listAllPagesForAggregation,
  listAllSitesForAggregation,
  OperationAggregationError,
  paginateClient,
} from './aggregateSites'

/** 运营全局内容中心已接入（客户端跨站聚合 REAL API）。 */
export const OPERATION_CONTENTS_CONNECTED = true

export interface OperationContentRow extends ContentListItem {
  agentId: number
  agentCode: string
  agentName: string
}

export interface OperationContentListQuery {
  pageNum?: number
  pageSize?: number
  type?: string
  status?: string
}

export async function listOperationContents(
  query: OperationContentListQuery = {},
): Promise<PageResult<OperationContentRow>> {
  const pageNum = query.pageNum ?? 1
  const pageSize = query.pageSize ?? 20
  const sites = await listAllSitesForAggregation()

  const settled = await Promise.allSettled(
    sites.map(async (site) => {
      const records = await listAllPagesForAggregation((pageNum, pageSize) =>
        contentApi.listContents(site.id, {
          pageNum,
          pageSize,
          type: query.type,
          status: query.status,
        }),
      )
      return records.map((item) => ({
        ...item,
        agentId: site.id,
        agentCode: site.agentCode,
        agentName: site.agentName,
      }))
    }),
  )

  const failedLabels: string[] = []
  const rows: OperationContentRow[] = []
  settled.forEach((result, index) => {
    const site = sites[index]
    const label = site?.agentName || site?.agentCode || `#${site?.id ?? index}`
    if (result.status === 'fulfilled') {
      rows.push(...result.value)
      return
    }
    failedLabels.push(label)
  })

  if (failedLabels.length > 0) {
    throw new OperationAggregationError(failedLabels)
  }

  rows.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
  return paginateClient(rows, pageNum, pageSize)
}
