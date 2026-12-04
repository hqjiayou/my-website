/**
 * 运营「文件中心」API。
 *
 * 无专用跨站后端；通过 fan-out 站点级 REAL API 聚合（`/admin/agents/{agentId}/media`）。
 */
import { mediaApi } from '@/api/apps/mediaApi'
import type { MediaListItem } from '@/types/media'
import type { PageResult } from '@/types/site'

import {
  listAllPagesForAggregation,
  listAllSitesForAggregation,
  OperationAggregationError,
  paginateClient,
} from './aggregateSites'

/** 运营全局文件中心已接入（客户端跨站聚合 REAL API）。 */
export const OPERATION_FILES_CONNECTED = true

export interface OperationMediaRow extends MediaListItem {
  agentId: number
  agentCode: string
  agentName: string
}

export interface OperationMediaListQuery {
  pageNum?: number
  pageSize?: number
  contentTypePrefix?: string
}

export async function listOperationMedia(
  query: OperationMediaListQuery = {},
): Promise<PageResult<OperationMediaRow>> {
  const pageNum = query.pageNum ?? 1
  const pageSize = query.pageSize ?? 20
  const sites = await listAllSitesForAggregation()

  const settled = await Promise.allSettled(
    sites.map(async (site) => {
      const records = await listAllPagesForAggregation((pageNum, pageSize) =>
        mediaApi.listMedia(site.id, {
          pageNum,
          pageSize,
          contentTypePrefix: query.contentTypePrefix,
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
  const rows: OperationMediaRow[] = []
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

  rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  return paginateClient(rows, pageNum, pageSize)
}

/** 站点媒体能力与 mediaApi 同源（始终 REAL）。 */
export const fileApi = {
  listMedia: mediaApi.listMedia,
  getMedia: mediaApi.getMedia,
  uploadMedia: mediaApi.uploadMedia,
  previewMedia: mediaApi.previewMedia,
  deleteMedia: mediaApi.deleteMedia,
}
