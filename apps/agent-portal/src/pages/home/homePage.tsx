import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, FileText, MessageSquare } from 'lucide-react'

import { agentAiApi } from '@/api/agentAiApi'
import { Card, CardTitle } from '@/components/card'
import { Screen } from '@/components/screen'
import { readAccessTokenAgentId, resolvePortalAgentId } from '@/config/env'
import { ROUTES } from '@/router/config/routePaths'
import { useAuthStore } from '@/stores/authStore'
import type { AgentAiConversation, AgentKnowledgeDocumentListItem, AgentUserMemory } from '@/types/api'

const RECENT_CONVERSATIONS = 3
const RECENT_DOCUMENTS = 2

function formatWhen(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export function HomePage() {
  const navigate = useNavigate()
  const user = useAuthStore((state) => state.user)
  const sessionSite = useAuthStore((state) => state.site)
  const accessToken = useAuthStore((state) => state.accessToken)
  const site = resolvePortalAgentId(sessionSite?.agentId)
  const tokenAgentId = readAccessTokenAgentId(accessToken)

  const [conversations, setConversations] = useState<AgentAiConversation[] | null>(null)
  const [documents, setDocuments] = useState<AgentKnowledgeDocumentListItem[] | null>(null)
  const [memories, setMemories] = useState<AgentUserMemory[] | null>(null)
  const [modulesError, setModulesError] = useState(false)

  useEffect(() => {
    if (!site.ok) return
    let cancelled = false
    void Promise.allSettled([
      agentAiApi.listConversations(site.agentId),
      agentAiApi.listKnowledgeDocuments(site.agentId),
      agentAiApi.listMemories(site.agentId),
    ]).then(([conv, docs, mem]) => {
      if (cancelled) return
      if (conv.status === 'fulfilled') setConversations(conv.value)
      if (docs.status === 'fulfilled') setDocuments(docs.value)
      if (mem.status === 'fulfilled') setMemories(mem.value)
      if (conv.status === 'rejected' && docs.status === 'rejected' && mem.status === 'rejected') {
        setModulesError(true)
      }
    })
    return () => {
      cancelled = true
    }
    // site.agentId 在登录期间不变，只在挂载时加载一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [site.ok])

  const displayName = user?.displayName || user?.username || '已登录'
  const agentMismatch = site.ok && tokenAgentId !== null && tokenAgentId !== site.agentId
  const agentIdFromSession = sessionSite != null && site.ok && String(sessionSite.agentId) === site.agentId
  const agentName = sessionSite?.agentName || 'Agent Portal'

  return (
    <Screen>
      <main className="safe-x flex flex-1 flex-col overflow-y-auto px-page py-6">
        <h1 className="text-3xl font-semibold tracking-tight">{agentName}</h1>
        <p className="mt-2 text-sm leading-6 text-gpt-muted">问 AI、查知识库，或接续之前的对话。</p>

        <button
          type="button"
          disabled={!site.ok}
          onClick={() => navigate(ROUTES.chat)}
          className="mt-section rounded-panel bg-primary p-4 text-left text-primary-foreground shadow-raised transition hover:brightness-105 active:scale-[0.99] disabled:opacity-60"
        >
          <span className="flex items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold">开始 AI 对话</span>
              <span className="mt-1 block text-sm leading-6 opacity-80">流式回复，可传图，并会参考这个站点的知识库</span>
            </span>
            <ArrowRight size={20} className="shrink-0 opacity-80" />
          </span>
        </button>

        {site.ok ? (
          <div className="mt-section flex flex-col gap-stack">
            <Card>
              <CardTitle
                action={
                  <button
                    type="button"
                    onClick={() => navigate(ROUTES.chat)}
                    className="text-sm font-medium text-primary"
                  >
                    查看全部
                  </button>
                }
              >
                最近对话
              </CardTitle>
              {conversations === null ? (
                modulesError ? (
                <p className="mt-3 text-sm text-gpt-muted">加载失败，请稍后重试</p>
              ) : (
                <div className="mt-3 flex flex-col gap-2.5" aria-label="加载中">
                  <span className="h-4 w-3/4 animate-pulse rounded bg-gpt-hover" />
                  <span className="h-4 w-1/2 animate-pulse rounded bg-gpt-hover" />
                </div>
              )
              ) : conversations.length === 0 ? (
                <p className="mt-3 text-sm leading-6 text-gpt-muted">尚无对话，点上方开始第一场。</p>
              ) : (
                <ul className="mt-2 flex flex-col">
                  {conversations.slice(0, RECENT_CONVERSATIONS).map((conversation) => (
                    <li key={conversation.id}>
                      <button
                        type="button"
                        onClick={() => navigate(`${ROUTES.chat}/${conversation.id}`)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-gpt-hover"
                      >
                        <MessageSquare size={16} className="shrink-0 text-gpt-muted" />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">
                          {conversation.title?.trim() || '未命名对话'}
                        </span>
                        <span className="shrink-0 text-xs text-gpt-muted">
                          {formatWhen(conversation.lastMessageAt ?? conversation.createdAt)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardTitle
                action={
                  <button
                    type="button"
                    onClick={() => navigate(ROUTES.knowledge)}
                    className="text-sm font-medium text-primary"
                  >
                    浏览全部
                  </button>
                }
              >
                知识库{documents !== null ? `（${documents.length} 篇）` : ''}
              </CardTitle>
              {documents === null ? (
                modulesError ? (
                <p className="mt-3 text-sm text-gpt-muted">加载失败，请稍后重试</p>
              ) : (
                <div className="mt-3 flex flex-col gap-2.5" aria-label="加载中">
                  <span className="h-4 w-3/4 animate-pulse rounded bg-gpt-hover" />
                  <span className="h-4 w-1/2 animate-pulse rounded bg-gpt-hover" />
                </div>
              )
              ) : documents.length === 0 ? (
                <p className="mt-3 text-sm leading-6 text-gpt-muted">这个站点尚无知识文件。</p>
              ) : (
                <ul className="mt-2 flex flex-col">
                  {documents.slice(0, RECENT_DOCUMENTS).map((document) => (
                    <li key={document.id}>
                      <button
                        type="button"
                        onClick={() => navigate(ROUTES.knowledge)}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-gpt-hover"
                      >
                        <FileText size={16} className="shrink-0 text-gpt-muted" />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{document.title}</span>
                        <span className="shrink-0 text-xs text-gpt-muted">{formatWhen(document.updatedAt)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardTitle
                action={
                  <button
                    type="button"
                    onClick={() => navigate(ROUTES.memories)}
                    className="text-sm font-medium text-primary"
                  >
                    管理
                  </button>
                }
              >
                我的记忆{memories !== null ? `（${memories.length} 条）` : ''}
              </CardTitle>
              {memories === null ? (
                modulesError ? (
                <p className="mt-3 text-sm text-gpt-muted">加载失败，请稍后重试</p>
              ) : (
                <div className="mt-3 flex flex-col gap-2.5" aria-label="加载中">
                  <span className="h-4 w-3/4 animate-pulse rounded bg-gpt-hover" />
                  <span className="h-4 w-1/2 animate-pulse rounded bg-gpt-hover" />
                </div>
              )
              ) : memories.length === 0 ? (
                <p className="mt-3 text-sm leading-6 text-gpt-muted">尚无记住的内容，对话里提到的偏好会记在这里。</p>
              ) : (
                <p className="mt-3 line-clamp-2 text-sm leading-6 text-gpt-muted">{memories[0].content}</p>
              )}
            </Card>
          </div>
        ) : null}

        <Card className="mt-section">
          <CardTitle>账号</CardTitle>
          {user?.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt=""
              className="mt-3 h-12 w-12 rounded-pill object-cover"
              onError={(event) => {
                event.currentTarget.hidden = true
              }}
            />
          ) : null}
          <dl className="mt-3 flex flex-col gap-2 text-sm">
            <div>
              <dt className="text-xs text-gpt-muted">显示名称</dt>
              <dd className="mt-0.5">{displayName}</dd>
            </div>
            {user?.username ? (
              <div>
                <dt className="text-xs text-gpt-muted">用户名称</dt>
                <dd className="mt-0.5 break-all">{user.username}</dd>
              </div>
            ) : null}
            {user?.userCode ? (
              <div>
                <dt className="text-xs text-gpt-muted">用户代码</dt>
                <dd className="mt-0.5 break-all">{user.userCode}</dd>
              </div>
            ) : null}
          </dl>

          <h3 className="mt-4 text-sm font-medium">当前站点</h3>
          {sessionSite ? (
            <dl className="mt-3 flex flex-col gap-2 text-sm">
              <div>
                <dt className="text-xs text-gpt-muted">站点名称</dt>
                <dd className="mt-0.5">{sessionSite.agentName}</dd>
              </div>
              <div>
                <dt className="text-xs text-gpt-muted">站点代码</dt>
                <dd className="mt-0.5 break-all">{sessionSite.agentCode}</dd>
              </div>
            </dl>
          ) : site.ok ? (
            <p className="mt-1 text-lg font-medium">站点 ID {site.agentId}</p>
          ) : (
            <p className="mt-1 text-sm leading-6 text-danger">{site.message}</p>
          )}
          {sessionSite && !site.ok ? (
            <p className="mt-2 text-sm leading-6 text-danger">{site.message}</p>
          ) : null}
          {agentMismatch ? (
            <p className="mt-2 text-sm leading-6 text-danger">
              {agentIdFromSession
                ? '令牌里的 agent_id 与当前站点不一致。站点 AI 会依路径上的站点 ID 验证，访问会被拒绝。'
                : '令牌里的 agent_id 与 VITE_PORTAL_AGENT_ID 不一致。站点 AI 会依路径上的站点 ID 验证，访问会被拒绝。'}
            </p>
          ) : null}
        </Card>

      </main>
    </Screen>
  )
}
