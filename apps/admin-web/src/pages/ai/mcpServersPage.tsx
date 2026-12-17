import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowDown, ArrowUp, Info, Plus, RefreshCw, Server, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { FormDialog, FormField, StatusTag } from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminDangerGhostButtonSmClass,
  adminFieldClass,
  adminFormActionsClass,
  adminGhostButtonClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { v5GhostButtonClass, v5SecondaryButtonClass } from '@/components/admin/v5Controls'
import { SettingsPage, SettingsSaveBar } from '@/components/page'
import { cn } from '@/lib/cn'
import { useHasPermission } from '@/router/permission'
import type {
  AiMcpSecretKvInput,
  AiMcpServerEntry,
  AiMcpServerEntryInput,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'
import { Select } from '@/components/admin/select'

type McpTransport = 'http' | 'sse' | 'stdio'

const NAME_PATTERN = /^[a-zA-Z0-9_-]+$/

/**
 * 密钥 kv 行草稿：value 留空＝保留原值（仅对服务端已存的键成立，新键必须填值）；
 * clear＝显式删键。isNew 标记本次新建的行（服务端没有这个键）。
 */
type KvDraft = {
  key: string
  value: string
  clear: boolean
  isNew: boolean
  valueHint: string | null
}

type EntryDraft = {
  localId: number
  isNew: boolean
  name: string
  transport: McpTransport
  /** url 输入框：留空＝保留原值（密钥语义）；导入/新建填了就是新值。 */
  url: string
  urlConfigured: boolean
  urlHint: string | null
  enabled: boolean
  toolPrefix: string
  timeoutText: string
  command: string
  args: string[]
  cwd: string
  headers: KvDraft[]
  headersTouched: boolean
  env: KvDraft[]
  envTouched: boolean
}

let nextLocalId = 1

function kvDraftsFrom(entry: AiMcpServerEntry, which: 'headers' | 'env'): KvDraft[] {
  return entry[which].map((kv) => ({
    key: kv.key,
    value: '',
    clear: false,
    isNew: false,
    valueHint: kv.valueHint,
  }))
}

function draftFromEntry(entry: AiMcpServerEntry): EntryDraft {
  const transport: McpTransport =
    entry.transport === 'sse' || entry.transport === 'stdio' ? entry.transport : 'http'
  return {
    localId: nextLocalId++,
    isNew: false,
    name: entry.name,
    transport,
    url: '',
    urlConfigured: entry.urlConfigured,
    urlHint: entry.urlHint,
    enabled: entry.enabled,
    toolPrefix: entry.toolPrefix ?? '',
    timeoutText: entry.initTimeoutSeconds == null ? '' : String(entry.initTimeoutSeconds),
    command: entry.command ?? '',
    args: [...entry.args],
    cwd: entry.cwd ?? '',
    headers: kvDraftsFrom(entry, 'headers'),
    headersTouched: false,
    env: kvDraftsFrom(entry, 'env'),
    envTouched: false,
  }
}

function emptyEntryDraft(): EntryDraft {
  return {
    localId: nextLocalId++,
    isNew: true,
    name: '',
    transport: 'http',
    url: '',
    urlConfigured: false,
    urlHint: null,
    enabled: true,
    toolPrefix: '',
    timeoutText: '',
    command: '',
    args: [],
    cwd: '',
    headers: [],
    headersTouched: false,
    env: [],
    envTouched: false,
  }
}

/**
 * kv 表 → 提交形。未触碰返回 null（保留整表）；触碰后列表即最终键集合：
 * 已存键留空＝保留、clear＝删键、新键带值。
 */
function buildKvInputs(rows: KvDraft[], touched: boolean): AiMcpSecretKvInput[] | null {
  if (!touched) return null
  return rows
    .filter((row) => row.key.trim() !== '' || row.clear)
    .map((row) => {
      if (row.clear) return { key: row.key.trim(), clear: true }
      const value = row.value.trim()
      return { key: row.key.trim(), value: value === '' ? null : value }
    })
}

function buildEntryInput(draft: EntryDraft): AiMcpServerEntryInput {
  const isStdio = draft.transport === 'stdio'
  const timeout = draft.timeoutText.trim()
  const url = draft.url.trim()
  return {
    name: draft.name.trim(),
    transport: draft.transport,
    // url 按密钥语义：不显示时（stdio）与留空时都传 null＝保留/不设。
    url: isStdio ? null : url === '' ? null : url,
    enabled: draft.enabled,
    toolPrefix: draft.toolPrefix.trim() || null,
    initTimeoutSeconds: timeout === '' ? null : Number(timeout),
    command: isStdio ? draft.command.trim() || null : null,
    args: isStdio ? draft.args.map((arg) => arg.trim()).filter((arg) => arg !== '') : null,
    cwd: isStdio ? draft.cwd.trim() || null : null,
    headers: isStdio ? null : buildKvInputs(draft.headers, draft.headersTouched),
    env: isStdio ? buildKvInputs(draft.env, draft.envTouched) : null,
  }
}

/** 校验一张 kv 表：键必填不重复；留空保留只对已存键成立，新键必须填值（clear 行除外）。 */
function validateKvRows(rows: KvDraft[], t: (key: string) => string): string | null {
  const seen = new Set<string>()
  for (const row of rows) {
    const key = row.key.trim()
    if (key === '') return t('settings.mcp.kvKeyRequired')
    if (seen.has(key)) return t('settings.mcp.kvDuplicate')
    seen.add(key)
    if (!row.clear && row.isNew && row.value.trim() === '') return t('settings.mcp.kvValueRequired')
  }
  return null
}

function validateDrafts(drafts: EntryDraft[], t: (key: string) => string): string | null {
  const names = new Set<string>()
  for (const draft of drafts) {
    const name = draft.name.trim()
    if (name === '') return t('settings.mcp.nameRequired')
    if (!NAME_PATTERN.test(name) || name.length > 64) return t('settings.mcp.nameInvalid')
    if (names.has(name)) return t('settings.mcp.nameDuplicate')
    names.add(name)
    const timeout = draft.timeoutText.trim()
    if (timeout !== '') {
      const value = Number(timeout)
      if (!Number.isInteger(value) || value < 1 || value > 600) return t('settings.mcp.timeoutInvalid')
    }
    if (draft.transport === 'stdio') {
      if (draft.command.trim() === '') return t('settings.mcp.commandRequired')
      if (draft.args.length > 32) return t('settings.mcp.argsTooMany')
      const envError = validateKvRows(draft.env, t)
      if (envError) return envError
    } else {
      if (!draft.urlConfigured && draft.url.trim() === '') return t('settings.mcp.urlRequired')
      const headerError = validateKvRows(draft.headers, t)
      if (headerError) return headerError
    }
  }
  return null
}

/** env MCP_SERVERS_JSON 形状（与 Python parse_mcp_server_configs 字段集对齐）的一项。 */
type ImportedEntry = Record<string, unknown>

function importKvRows(raw: unknown, entryName: string): KvDraft[] {
  if (raw == null) return []
  const rows: KvDraft[] = []
  const push = (key: string, value: unknown) => {
    rows.push({ key, value: value == null ? '' : String(value), clear: false, isNew: true, valueHint: null })
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item !== 'object' || item === null) throw new Error(entryName)
      const record = item as Record<string, unknown>
      if (typeof record.key !== 'string' || record.key.trim() === '') throw new Error(entryName)
      push(record.key, record.value)
    }
    return rows
  }
  if (typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) push(key, value)
    return rows
  }
  throw new Error(entryName)
}

/** 把粘贴的 MCP_SERVERS_JSON 解析成草稿；任何一条形状不对整批失败（调用方提示、不提交）。 */
function parseImportedServers(text: string): EntryDraft[] {
  const parsed: unknown = JSON.parse(text)
  if (!Array.isArray(parsed)) throw new Error('root')
  return parsed.map((raw, index) => {
    if (typeof raw !== 'object' || raw === null) throw new Error(String(index))
    const item = raw as ImportedEntry
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (name === '' || !NAME_PATTERN.test(name) || name.length > 64) throw new Error(String(index))
    let transport: McpTransport = 'http'
    if (item.transport === 'sse' || item.transport === 'stdio' || item.transport === 'http') {
      transport = item.transport
    } else if (typeof item.command === 'string' && item.command.trim() !== '') {
      transport = 'stdio'
    }
    const draft = emptyEntryDraft()
    draft.name = name
    draft.transport = transport
    draft.url = typeof item.url === 'string' ? item.url : ''
    draft.enabled = typeof item.enabled === 'boolean' ? item.enabled : true
    const prefix = item.toolPrefix ?? item.tool_prefix
    draft.toolPrefix = typeof prefix === 'string' ? prefix : ''
    const timeout = item.initTimeoutSeconds ?? item.init_timeout_seconds
    draft.timeoutText =
      typeof timeout === 'number' ? String(timeout) : typeof timeout === 'string' ? timeout : ''
    draft.command = typeof item.command === 'string' ? item.command : ''
    if (Array.isArray(item.args)) {
      draft.args = item.args.map((arg) => String(arg))
    } else if (typeof item.args === 'string' && item.args !== '') {
      draft.args = [item.args]
    }
    draft.cwd = typeof item.cwd === 'string' ? item.cwd : ''
    draft.headers = importKvRows(item.headers, name)
    draft.headersTouched = draft.headers.length > 0
    draft.env = importKvRows(item.env, name)
    draft.envTouched = draft.env.length > 0
    return draft
  })
}

function KvEditor({
  rows,
  disabled,
  onChange,
}: {
  rows: KvDraft[]
  disabled: boolean
  onChange: (rows: KvDraft[]) => void
}) {
  const { t } = useTranslation('aiAdmin')

  function updateRow(index: number, patch: Partial<KvDraft>) {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }

  return (
    <div className="space-y-2">
      {rows.map((row, index) => (
        <div key={index} className="flex flex-wrap items-center gap-2">
          <input
            className={`${adminFieldClass} w-44 shrink-0 font-mono`}
            value={row.key}
            disabled={disabled || row.clear}
            placeholder={t('settings.mcp.kvKey')}
            onChange={(event) => updateRow(index, { key: event.target.value })}
          />
          <input
            className={`${adminFieldClass} min-w-40 flex-1 font-mono`}
            type="password"
            autoComplete="new-password"
            value={row.value}
            disabled={disabled || row.clear}
            placeholder={
              row.clear
                ? t('settings.mcp.kvCleared')
                : row.isNew
                  ? t('settings.mcp.kvValue')
                  : t('settings.mcp.kvValueKeep')
            }
            onChange={(event) => updateRow(index, { value: event.target.value })}
          />
          {!row.isNew && row.valueHint ? (
            <span className="shrink-0 font-mono text-v5-sm text-admin-muted">••••{row.valueHint}</span>
          ) : null}
          {row.isNew ? (
            <button
              type="button"
              className={cn(adminDangerGhostButtonSmClass, 'shrink-0')}
              disabled={disabled}
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              {t('settings.mcp.kvRemove')}
            </button>
          ) : (
            <button
              type="button"
              className={cn(adminGhostButtonClass, 'shrink-0')}
              disabled={disabled}
              onClick={() => updateRow(index, { clear: !row.clear })}
            >
              {row.clear ? t('settings.mcp.kvUndo') : t('settings.mcp.kvClear')}
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        className={adminGhostButtonClass}
        disabled={disabled}
        onClick={() =>
          onChange([...rows, { key: '', value: '', clear: false, isNew: true, valueHint: null }])
        }
      >
        <Plus className="h-4 w-4" aria-hidden />
        {t('settings.mcp.kvAdd')}
      </button>
    </div>
  )
}

function EntryEditor({
  draft,
  canUpdate,
  onChange,
}: {
  draft: EntryDraft
  canUpdate: boolean
  onChange: (patch: Partial<EntryDraft>) => void
}) {
  const { t } = useTranslation('aiAdmin')

  return (
    <div className="space-y-3">
      {draft.transport === 'stdio' ? (
        <div className="flex gap-2 rounded-lg border border-warning/35 bg-warning-muted px-3 py-2 text-v5-sm text-warning-emphasis">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <p>{t('settings.mcp.stdioWarning')}</p>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          required
          label={t('settings.mcp.name')}
          help={draft.isNew ? t('settings.mcp.nameHint') : t('settings.mcp.nameLocked')}
        >
          <input
            className={`${adminFieldClass} font-mono`}
            value={draft.name}
            disabled={!canUpdate || !draft.isNew}
            placeholder="my-server"
            onChange={(event) => onChange({ name: event.target.value })}
          />
        </FormField>
        <FormField label={t('settings.mcp.transport')}>
          <Select
            className={adminFieldClass}
            value={draft.transport}
            disabled={!canUpdate}
            onChange={(event) => onChange({ transport: event.target.value as McpTransport })}
          >
            <option value="http">{t('settings.mcp.transportHttp')}</option>
            <option value="sse">sse</option>
            <option value="stdio">stdio</option>
          </Select>
        </FormField>
      </div>

      {draft.transport === 'stdio' ? (
        <>
          <FormField required label={t('settings.mcp.command')}>
            <input
              className={`${adminFieldClass} font-mono`}
              value={draft.command}
              disabled={!canUpdate}
              placeholder="npx"
              onChange={(event) => onChange({ command: event.target.value })}
            />
          </FormField>
          <div className="space-y-1.5">
            <span className="block text-v5-sm font-medium text-admin-muted">{t('settings.mcp.args')}</span>
            {draft.args.map((arg, argIndex) => (
              <div key={argIndex} className="flex items-center gap-2">
                <input
                  className={`${adminFieldClass} flex-1 font-mono`}
                  value={arg}
                  disabled={!canUpdate}
                  onChange={(event) => {
                    const args = [...draft.args]
                    args[argIndex] = event.target.value
                    onChange({ args })
                  }}
                />
                <button
                  type="button"
                  className={cn(adminDangerGhostButtonSmClass, 'shrink-0')}
                  disabled={!canUpdate}
                  onClick={() => onChange({ args: draft.args.filter((_, i) => i !== argIndex) })}
                >
                  {t('settings.mcp.kvRemove')}
                </button>
              </div>
            ))}
            <button
              type="button"
              className={adminGhostButtonClass}
              disabled={!canUpdate}
              onClick={() => onChange({ args: [...draft.args, ''] })}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {t('settings.mcp.argsAdd')}
            </button>
          </div>
          <FormField label={t('settings.mcp.cwd')}>
            <input
              className={`${adminFieldClass} font-mono`}
              value={draft.cwd}
              disabled={!canUpdate}
              onChange={(event) => onChange({ cwd: event.target.value })}
            />
          </FormField>
        </>
      ) : (
        <FormField
          required={!draft.urlConfigured}
          label={t('settings.mcp.url')}
          help={
            draft.urlConfigured
              ? draft.urlHint
                ? t('settings.mcp.urlHintConfigured', { hint: draft.urlHint })
                : t('settings.mcp.urlConfigured')
              : t('settings.mcp.urlHintEmpty')
          }
        >
          <input
            className={`${adminFieldClass} font-mono`}
            type="password"
            autoComplete="new-password"
            value={draft.url}
            disabled={!canUpdate}
            placeholder={draft.urlConfigured ? t('settings.mcp.urlKeep') : 'https://example.com/mcp'}
            onChange={(event) => onChange({ url: event.target.value })}
          />
        </FormField>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={t('settings.mcp.toolPrefix')} help={t('settings.mcp.toolPrefixHint')}>
          <input
            className={`${adminFieldClass} font-mono`}
            value={draft.toolPrefix}
            disabled={!canUpdate}
            onChange={(event) => onChange({ toolPrefix: event.target.value })}
          />
        </FormField>
        <FormField label={t('settings.mcp.timeout')} help={t('settings.mcp.timeoutHint')}>
          <input
            className={adminFieldClass}
            type="number"
            min={1}
            max={600}
            step={1}
            value={draft.timeoutText}
            disabled={!canUpdate}
            onChange={(event) => onChange({ timeoutText: event.target.value })}
          />
        </FormField>
      </div>

      <label className="flex items-center gap-2 text-v5-base text-admin">
        <input
          type="checkbox"
          className="admin-check"
          checked={draft.enabled}
          disabled={!canUpdate}
          onChange={(event) => onChange({ enabled: event.target.checked })}
        />
        {t('settings.mcp.enabled')}
      </label>

      {draft.transport === 'stdio' ? (
        <div className="space-y-1.5">
          <span className="block text-v5-sm font-medium text-admin-muted">{t('settings.mcp.env')}</span>
          <KvEditor
            rows={draft.env}
            disabled={!canUpdate}
            onChange={(env) => onChange({ env, envTouched: true })}
          />
        </div>
      ) : (
        <div className="space-y-1.5">
          <span className="block text-v5-sm font-medium text-admin-muted">{t('settings.mcp.headers')}</span>
          <KvEditor
            rows={draft.headers}
            disabled={!canUpdate}
            onChange={(headers) => onChange({ headers, headersTouched: true })}
          />
        </div>
      )}
    </div>
  )
}

/**
 * MCP 全局注册表：条目多、单条表单重、保存却是整表提交。
 * 因此交互按「先扫目录、再编当前条」拆开，而不是把所有表单同时摊开。
 */
function McpServersCard() {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.aiRuntimeConfigUpdate)
  const [drafts, setDrafts] = useState<EntryDraft[]>([])
  // 已保存基线：用于 dirty 判断与「放弃更改」；保存成功后更新为提交时的草稿。
  const [baselineDrafts, setBaselineDrafts] = useState<EntryDraft[]>([])
  const savingDraftsRef = useRef<EntryDraft[]>([])
  const [syncedVersion, setSyncedVersion] = useState<number | null>(null)
  const [selectedLocalId, setSelectedLocalId] = useState<number | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const [removing, setRemoving] = useState<EntryDraft | null>(null)
  const [clearAllOpen, setClearAllOpen] = useState(false)
  const [pendingImport, setPendingImport] = useState<EntryDraft[] | null>(null)

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['ai', 'mcp-config'],
    queryFn: () => aiApi.getMcpConfig(),
  })

  const saveMutation = useMutation({
    mutationFn: (servers: AiMcpServerEntryInput[]) => aiApi.updateMcpConfig(servers),
    onSuccess: () => {
      toast.success(t('settings.saved'))
      setBaselineDrafts(savingDraftsRef.current)
      void queryClient.invalidateQueries({ queryKey: ['ai', 'mcp-config'] })
      void queryClient.invalidateQueries({ queryKey: ['ai', 'runtime-config'] })
    },
    onError: (saveError: Error) => toast.error(saveError.message),
  })

  const retryMutation = useMutation({
    mutationFn: () => aiApi.retryRuntimeConfigPush(),
    onSuccess: () => {
      toast.success(t('settings.runtimeConfig.retryDone'))
      void queryClient.invalidateQueries({ queryKey: ['ai', 'mcp-config'] })
      void queryClient.invalidateQueries({ queryKey: ['ai', 'runtime-config'] })
    },
    onError: (retryError: Error) => toast.error(retryError.message),
  })

  // 版本变化（首次加载、保存后回读）时用服务端脱敏视图重建草稿；编辑中不覆盖。
  // 在 render 中按 props/查询结果校正本地 state（React 推荐，避免 effect 内同步 setState）。
  if (data && data.configVersion !== syncedVersion) {
    const next = data.servers.map(draftFromEntry)
    setDrafts(next)
    setBaselineDrafts(next)
    setSyncedVersion(data.configVersion)
    setSelectedLocalId(next[0]?.localId ?? null)
  }

  const selected =
    (selectedLocalId != null ? drafts.find((draft) => draft.localId === selectedLocalId) : null) ??
    drafts[0] ??
    null

  function updateDraft(localId: number, patch: Partial<EntryDraft>) {
    setDrafts((current) =>
      current.map((draft) => (draft.localId === localId ? { ...draft, ...patch } : draft)),
    )
  }

  function moveDraft(index: number, delta: number) {
    setDrafts((current) => {
      const target = index + delta
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      const [moved] = next.splice(index, 1)
      next.splice(target, 0, moved)
      return next
    })
  }

  const dirty = !!data && JSON.stringify(drafts) !== JSON.stringify(baselineDrafts)

  function saveDrafts(list: EntryDraft[]) {
    savingDraftsRef.current = list
    saveMutation.mutate(list.map(buildEntryInput))
  }

  function discardChanges() {
    setDrafts(baselineDrafts)
    setSelectedLocalId(baselineDrafts[0]?.localId ?? null)
  }

  function addDraft() {
    const created = emptyEntryDraft()
    setDrafts((current) => [...current, created])
    setSelectedLocalId(created.localId)
  }

  function handleSave() {
    if (!canUpdate || !data) return
    const validationError = validateDrafts(drafts, t)
    if (validationError) {
      toast.error(validationError)
      return
    }
    if (drafts.length === 0) {
      setClearAllOpen(true)
      return
    }
    saveDrafts(drafts)
  }

  function handleImport() {
    let imported: EntryDraft[]
    try {
      imported = parseImportedServers(importText)
    } catch {
      toast.error(t('settings.mcp.importInvalid'))
      return
    }
    if (drafts.length > 0) {
      setPendingImport(imported)
      return
    }
    applyImport(imported)
  }

  function applyImport(imported: EntryDraft[]) {
    setDrafts(imported)
    setSelectedLocalId(imported[0]?.localId ?? null)
    setImportOpen(false)
    setImportText('')
    toast.success(t('settings.mcp.importDone', { count: imported.length }))
  }

  const pushStatus = data?.lastPushStatus ?? null

  return (
    <div className="space-y-4">
      {isPending ? (
        <div className="space-y-3" aria-hidden>
          <div className="admin-skeleton h-12 w-full rounded-xl" />
          <div className="admin-skeleton h-72 w-full rounded-xl" />
        </div>
      ) : isError ? (
        <div className="flex items-start gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
          <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
          <p className="min-w-0 flex-1 text-v5-base text-danger-emphasis">
            {error instanceof Error ? error.message : t('error')}
          </p>
          <button type="button" className={adminSecondaryButtonSmClass} onClick={() => void refetch()}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            {t('retry')}
          </button>
        </div>
      ) : data ? (
        <>
          {data.configVersion > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-admin bg-admin-surface px-4 py-3">
              <span className="text-v5-base font-medium text-admin">{t('settings.runtimeConfig.pushTitle')}</span>
              {pushStatus === 'APPLIED' ? (
                <StatusTag
                  status="APPLIED"
                  tone="active"
                  label={t('settings.runtimeConfig.pushApplied', { version: data.configVersion })}
                />
              ) : null}
              {pushStatus === 'BLOCKED' ? (
                <StatusTag
                  status="BLOCKED"
                  tone="warning"
                  label={t('settings.runtimeConfig.pushBlocked')}
                />
              ) : null}
              {pushStatus === 'FAILED' ? (
                <StatusTag status="FAILED" tone="danger" label={t('settings.runtimeConfig.pushFailed')} />
              ) : null}
              {data.lastPushedAt ? (
                <span className="text-v5-sm text-admin-muted">
                  {t('settings.runtimeConfig.lastPushAtTag')} {new Date(data.lastPushedAt).toLocaleString()}
                </span>
              ) : null}
              {data.lastPushMessage ? (
                <span className="basis-full text-v5-sm text-admin-muted">{data.lastPushMessage}</span>
              ) : null}
              {(pushStatus === 'BLOCKED' || pushStatus === 'FAILED') && canUpdate ? (
                <button
                  type="button"
                  className={adminGhostButtonClass}
                  disabled={retryMutation.isPending}
                  onClick={() => retryMutation.mutate()}
                >
                  <RefreshCw className="h-4 w-4" aria-hidden />
                  {retryMutation.isPending
                    ? t('settings.runtimeConfig.retrying')
                    : t('settings.runtimeConfig.retryPush')}
                </button>
              ) : null}
            </div>
          ) : null}

          {drafts.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-admin px-4 py-12 text-center">
              <span className="admin-empty-mark">
                <Server className="h-6 w-6" aria-hidden />
              </span>
              <p className="text-v5-base font-medium text-admin">{t('settings.mcp.empty')}</p>
              {canUpdate ? (
                <div className="mt-2 flex flex-wrap justify-center gap-2">
                  <button type="button" className={adminPrimaryButtonClass} onClick={addDraft}>
                    <Plus className="h-4 w-4" aria-hidden />
                    {t('settings.mcp.add')}
                  </button>
                  <button type="button" className={adminSecondaryButtonClass} onClick={() => setImportOpen(true)}>
                    {t('settings.mcp.importJson')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="@container/mcp grid items-start gap-4 @[40rem]:grid-cols-[12rem_minmax(0,1fr)]">
              <aside className="rounded-xl border border-admin bg-admin-surface p-2">
                <nav className="space-y-1" aria-label={t('settings.mcp.title')}>
                  {drafts.map((draft, index) => {
                    const active = selected?.localId === draft.localId
                    return (
                      <div
                        key={draft.localId}
                        className={cn(
                          'flex items-start gap-1 rounded-lg px-1 py-1',
                          active ? 'bg-primary/[0.12]' : 'hover:bg-admin-surface-muted',
                        )}
                      >
                        <button
                          type="button"
                          className={cn(
                            'admin-focus-ring min-w-0 flex-1 rounded-md px-2 py-2 text-left',
                            active ? 'text-primary' : 'text-admin',
                          )}
                          onClick={() => setSelectedLocalId(draft.localId)}
                        >
                          <span className="block truncate text-v5-base font-medium">
                            {draft.name.trim() || t('settings.mcp.unnamed')}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-v5-label text-admin-muted">
                            <span className="font-mono">{draft.transport}</span>
                            {!draft.enabled ? (
                              <StatusTag
                                status="DISABLED"
                                tone="danger"
                                label={t('settings.mcp.disabledBadge')}
                              />
                            ) : null}
                          </span>
                        </button>
                        {canUpdate ? (
                          <div className="flex shrink-0 flex-col gap-0.5 pt-1">
                            <button
                              type="button"
                              className={cn(v5GhostButtonClass, 'size-v5-md px-0')}
                              disabled={index === 0}
                              aria-label={t('settings.mcp.moveUp')}
                              onClick={() => moveDraft(index, -1)}
                            >
                              <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                            </button>
                            <button
                              type="button"
                              className={cn(v5GhostButtonClass, 'size-v5-md px-0')}
                              disabled={index === drafts.length - 1}
                              aria-label={t('settings.mcp.moveDown')}
                              onClick={() => moveDraft(index, 1)}
                            >
                              <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )
                  })}
                </nav>
                {canUpdate ? (
                  <div className="mt-2 space-y-1 border-t border-admin p-2">
                    <button
                      type="button"
                      className={cn(adminSecondaryButtonSmClass, 'w-full justify-center')}
                      onClick={addDraft}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {t('settings.mcp.add')}
                    </button>
                    <button
                      type="button"
                      className={cn(adminSecondaryButtonSmClass, 'w-full justify-center')}
                      onClick={() => setImportOpen(true)}
                    >
                      {t('settings.mcp.importJson')}
                    </button>
                  </div>
                ) : null}
              </aside>

              <div className="min-w-0 rounded-xl border border-admin bg-admin-surface p-4">
                {selected ? (
                  <>
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <h2 className="truncate text-v5-base font-semibold text-admin">
                        {selected.name.trim() || t('settings.mcp.unnamed')}
                      </h2>
                      {canUpdate ? (
                        <button
                          type="button"
                          className={adminDangerGhostButtonSmClass}
                          onClick={() => setRemoving(selected)}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                          {t('settings.mcp.remove')}
                        </button>
                      ) : null}
                    </div>
                    <EntryEditor
                      key={selected.localId}
                      draft={selected}
                      canUpdate={canUpdate}
                      onChange={(patch) => updateDraft(selected.localId, patch)}
                    />
                  </>
                ) : null}
              </div>
            </div>
          )}

          {drafts.length === 0 || !canUpdate ? null : (
            <div className="flex justify-end">
              <button type="button" className={v5SecondaryButtonClass} onClick={() => setImportOpen(true)}>
                {t('settings.mcp.importJson')}
              </button>
            </div>
          )}
          <SettingsSaveBar
            id="ai-mcp-config"
            dirty={dirty}
            canSave={canUpdate}
            saving={saveMutation.isPending}
            onSave={handleSave}
            onDiscard={discardChanges}
          />
        </>
      ) : null}

      {importOpen ? (
        <FormDialog
          title={t('settings.mcp.importTitle')}
          closeLabel={t('settings.mcp.importCancel')}
          onClose={() => setImportOpen(false)}
          size="m"
        >
          <textarea
            className={`${adminFieldClass} min-h-40 font-mono text-v5-sm`}
            value={importText}
            placeholder={t('settings.mcp.importPlaceholder')}
            onChange={(event) => setImportText(event.target.value)}
            autoFocus
          />
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setImportOpen(false)}>
              {t('settings.mcp.importCancel')}
            </button>
            <button
              type="button"
              className={adminPrimaryButtonClass}
              disabled={importText.trim() === ''}
              onClick={handleImport}
            >
              {t('settings.mcp.importApply')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      {removing ? (
        <FormDialog
          title={t('settings.mcp.removeConfirmTitle')}
          closeLabel={t('settings.mcp.cancel')}
          onClose={() => setRemoving(null)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">
            {t('settings.mcp.removeConfirmBody', {
              name: removing.name.trim() || t('settings.mcp.unnamed'),
            })}
          </p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setRemoving(null)}>
              {t('settings.mcp.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              onClick={() => {
                const removedId = removing.localId
                setDrafts((current) => {
                  const next = current.filter((item) => item.localId !== removedId)
                  setSelectedLocalId((prev) =>
                    prev === removedId ? (next[0]?.localId ?? null) : prev,
                  )
                  return next
                })
                setRemoving(null)
              }}
            >
              {t('settings.mcp.remove')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      {clearAllOpen ? (
        <FormDialog
          title={t('settings.mcp.clearAllConfirmTitle')}
          closeLabel={t('settings.mcp.cancel')}
          onClose={() => setClearAllOpen(false)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">{t('settings.mcp.confirmClearAll')}</p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setClearAllOpen(false)}>
              {t('settings.mcp.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={saveMutation.isPending}
              onClick={() => {
                setClearAllOpen(false)
                saveDrafts(drafts)
              }}
            >
              {t('settings.mcp.clearAllConfirmAction')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      {pendingImport ? (
        <FormDialog
          title={t('settings.mcp.importReplaceConfirmTitle')}
          closeLabel={t('settings.mcp.cancel')}
          onClose={() => setPendingImport(null)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">
            {t('settings.mcp.importReplaceConfirm', { count: pendingImport.length })}
          </p>
          <div className={adminFormActionsClass}>
            <button type="button" className={adminSecondaryButtonClass} onClick={() => setPendingImport(null)}>
              {t('settings.mcp.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              onClick={() => {
                const imported = pendingImport
                setPendingImport(null)
                applyImport(imported)
              }}
            >
              {t('settings.mcp.importReplaceConfirmAction')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}

/** MCP 独立页（V5 设置模板）：注册表整表保存，改动后吸底保存栏 + ⌘S，未保存离开有确认。 */
export function AiMcpServersPage() {
  const { t } = useTranslation('aiAdmin')

  return (
    <SettingsPage title={t('settings.mcp.title')}>
      <McpServersCard />
    </SettingsPage>
  )
}
