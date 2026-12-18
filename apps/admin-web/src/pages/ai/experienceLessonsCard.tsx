import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ChevronDown, ChevronRight, Inbox, RefreshCw, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { aiApi } from '@/api/apps/aiApi'
import { ErrorDetailText } from '@/components/page/errorDetailText'
import { FilterTabs, FormDialog, FormField, Spinner, StatusTag } from '@/components/admin'
import {
  adminDangerButtonMdClass,
  adminDangerGhostButtonMdClass,
  adminDangerGhostButtonSmClass,
  adminFieldClass,
  adminTextareaClass,
  adminFormActionsClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
  adminSecondaryButtonSmClass,
} from '@/components/admin/controls'
import { PermissionGate, useHasPermission } from '@/router/permission'
import type {
  AiExperienceExtractionResult,
  AiExperienceLesson,
  AiExperienceLessonApproveInput,
  AiExperienceLessonListItem,
  AiExperienceLessonStatus,
} from '@/types/ai'
import { PERMISSION_CODES } from '@/types/rbac'

const STATUSES: AiExperienceLessonStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'DISABLED']

const STATUS_TONE: Record<AiExperienceLessonStatus, 'warning' | 'active' | 'danger' | 'disabled'> = {
  PENDING: 'warning',
  APPROVED: 'active',
  REJECTED: 'danger',
  DISABLED: 'disabled',
}

/**
 * 经验沉淀人审（Issue #184 UoW-3，P1/P2 定案）：AI 设置页的一节。
 * 候选来自提炼管线（正式对话信号预筛）或手动新建；人审批准（可改写）后分配
 * L 编号。批准条目的下发组装在 UoW-4，本节只负责审与触发提炼。
 * 写接口后端校验 admin:ai-model:update，与运行配置同口径（aiRuntimeConfigUpdate）。
 */
export function ExperienceLessonsCard() {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const canUpdate = useHasPermission(PERMISSION_CODES.aiRuntimeConfigUpdate)
  const [status, setStatus] = useState<AiExperienceLessonStatus>('PENDING')
  const [expandedId, setExpandedId] = useState<number | null>(null)
  // 深鏈定位（#298 UoW-2）：Inbox 經驗卡帶 ?lesson=<id>，自動展開並捲到該條。
  const [searchParams] = useSearchParams()
  const lessonParam = Number(searchParams.get('lesson')) || null
  const lessonRef = useRef<HTMLLIElement>(null)
  const effectiveExpandedId = expandedId ?? lessonParam

  const listQuery = useQuery({
    queryKey: ['ai', 'experience-lessons', status],
    queryFn: () => aiApi.listExperienceLessons(status),
  })

  function invalidateAll() {
    void queryClient.invalidateQueries({ queryKey: ['ai', 'experience-lessons'] })
  }

  const items = listQuery.data ?? []

  return (
    <article className="space-y-3 rounded-xl border border-admin bg-admin-surface p-5">
      <h3 className="text-v5-base font-semibold text-admin">{t('settings.experience.title')}</h3>
      <p className="text-v5-base text-admin-muted">{t('settings.experience.description')}</p>

      <FilterTabs
        size="sm"
        tabs={STATUSES.map((item) => ({ key: item, label: t(`settings.experience.tab.${item}`) }))}
        activeKey={status}
        onChange={(key) => {
          setStatus(key as AiExperienceLessonStatus)
          setExpandedId(null)
        }}
      />

      {listQuery.isPending ? (
        <ul className="space-y-2" aria-hidden>
          {[1, 2, 3].map((n) => (
            <li key={n} className="rounded-lg border border-admin px-3 py-2.5">
              <div className="animate-pulse space-y-2">
                <div className="h-4 w-2/5 rounded-md bg-admin-surface-muted" />
                <div className="h-3.5 w-4/5 rounded-md bg-admin-surface-muted" />
                <div className="h-3 w-3/5 rounded-md bg-admin-surface-muted" />
              </div>
            </li>
          ))}
        </ul>
      ) : listQuery.isError ? (
        <div className="flex items-center gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
          <AlertCircle className="h-[18px] w-[18px] shrink-0 text-admin-danger" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-v5-base text-admin">{t('settings.experience.loadFailed')}</p>
            <ErrorDetailText error={listQuery.error} />
          </div>
          <button type="button" className={adminSecondaryButtonSmClass} onClick={() => void listQuery.refetch()}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            {t('retry')}
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-6 text-center">
          <span className="admin-empty-mark">
            <Inbox className="h-6 w-6" />
          </span>
          <p className="text-v5-base font-medium text-admin">
            {status === 'PENDING'
              ? t('settings.experience.emptyPendingTitle')
              : t('settings.experience.emptyOtherTitle')}
          </p>
          <p className="text-v5-sm text-admin-muted">
            {status === 'PENDING'
              ? t('settings.experience.emptyPendingHint')
              : t('settings.experience.emptyOtherHint')}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((item) => (
            <LessonRow
              key={item.id}
              rowRef={item.id === lessonParam ? lessonRef : undefined}
              highlighted={item.id === lessonParam}
              item={item}
              expanded={effectiveExpandedId === item.id}
              canUpdate={canUpdate}
              onToggle={() => setExpandedId(effectiveExpandedId === item.id ? null : item.id)}
              onChanged={invalidateAll}
            />
          ))}
        </ul>
      )}

      <PermissionGate code={PERMISSION_CODES.aiRuntimeConfigUpdate}>
        <ExtractPanel onDone={invalidateAll} />
        <ManualCreateForm
          onCreated={() => {
            setStatus('PENDING')
            invalidateAll()
          }}
        />
      </PermissionGate>
    </article>
  )
}

function LessonRow({
  item,
  expanded,
  canUpdate,
  onToggle,
  onChanged,
  rowRef,
  highlighted,
}: {
  item: AiExperienceLessonListItem
  expanded: boolean
  canUpdate: boolean
  onToggle: () => void
  onChanged: () => void
  rowRef?: React.RefObject<HTMLLIElement | null>
  highlighted?: boolean
}) {
  useEffect(() => {
    if (highlighted) rowRef?.current?.scrollIntoView({ block: 'center' })
  }, [highlighted, rowRef])
  const { t } = useTranslation('aiAdmin')
  const statusLabel: Record<AiExperienceLessonStatus, string> = {
    PENDING: t('settings.experience.tab.PENDING'),
    APPROVED: t('settings.experience.tab.APPROVED'),
    REJECTED: t('settings.experience.tab.REJECTED'),
    DISABLED: t('settings.experience.tab.DISABLED'),
  }
  return (
    <li
      ref={rowRef}
      data-lesson-id={item.id}
      data-highlighted={highlighted || undefined}
      className={`rounded-lg border px-3 py-2.5 ${highlighted ? 'border-v5-accent shadow-[0_0_0_1px_var(--v5-accent)]' : 'border-admin'}`}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
          onClick={onToggle}
          aria-expanded={expanded}
        >
          {expanded ? (
            <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
          ) : (
            <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-admin-muted" aria-hidden />
          )}
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-admin">{item.title}</span>
              {item.lessonNo != null ? (
                <span className="rounded-md bg-admin-surface-muted px-1.5 py-0.5 font-mono text-v5-sm text-admin-muted">
                  {t('settings.experience.lessonNo', { no: item.lessonNo })}
                </span>
              ) : null}
              <StatusTag status={item.status} tone={STATUS_TONE[item.status]} label={statusLabel[item.status]} />
            </span>
            {item.lessonSummary ? (
              <span className="mt-0.5 block truncate text-v5-base text-admin-muted">{item.lessonSummary}</span>
            ) : null}
            <span className="mt-0.5 block text-v5-sm text-admin-muted">
              {item.sourceAgentId != null
                ? t('settings.experience.sourceAgent', { id: item.sourceAgentId })
                : t('settings.experience.sourceManual')}
              {' · '}
              {t('settings.experience.createdAtTag')} {new Date(item.createdAt).toLocaleString()}
              {item.reviewedAt
                ? ` · ${t('settings.experience.reviewedAtTag')} ${new Date(item.reviewedAt).toLocaleString()}`
                : ''}
            </span>
          </span>
        </button>
      </div>
      {expanded ? <LessonDetail id={item.id} canUpdate={canUpdate} onChanged={onChanged} /> : null}
    </li>
  )
}

/** 展开区：拉详情全文；PENDING 可改写四字段后批准/驳回，APPROVED 可停用。 */
function LessonDetail({ id, canUpdate, onChanged }: { id: number; canUpdate: boolean; onChanged: () => void }) {
  const { t } = useTranslation('aiAdmin')
  const detailQuery = useQuery({
    queryKey: ['ai', 'experience-lessons', 'detail', id],
    queryFn: () => aiApi.getExperienceLesson(id),
  })

  if (detailQuery.isPending)
    return (
      <div className="mt-3 space-y-2" aria-hidden>
        <div className="h-4 animate-pulse rounded-md bg-admin-surface-muted" />
        <div className="h-4 w-2/3 animate-pulse rounded-md bg-admin-surface-muted" />
      </div>
    )
  if (detailQuery.isError) {
    return (
      <div className="mt-3 flex items-center gap-3 rounded-xl border border-danger/35 bg-danger-muted px-4 py-3">
        <AlertCircle className="h-[18px] w-[18px] shrink-0 text-danger-emphasis" aria-hidden />
        <div className="min-w-0 flex-1 text-v5-base text-danger-emphasis">
          <p>{t('settings.experience.detailLoadFailed')}</p>
          <ErrorDetailText error={detailQuery.error} />
        </div>
        <button
          type="button"
          className={adminSecondaryButtonSmClass}
          onClick={() => void detailQuery.refetch()}
        >
          {t('retry')}
        </button>
      </div>
    )
  }
  const detail = detailQuery.data
  if (!detail) return null
  // key 按 detail id＋状态：动作成功后列表刷新会卸载本行，不存在脏草稿残留问题；
  // 详情重拉（同 id）时以服务端最新值重置编辑态。
  return (
    <LessonDetailBody
      key={`${detail.id}-${detail.status}-${detail.updatedAt ?? ''}`}
      detail={detail}
      canUpdate={canUpdate}
      onChanged={onChanged}
    />
  )
}

function LessonDetailBody({
  detail,
  canUpdate,
  onChanged,
}: {
  detail: AiExperienceLesson
  canUpdate: boolean
  onChanged: () => void
}) {
  const { t } = useTranslation('aiAdmin')
  const queryClient = useQueryClient()
  const [title, setTitle] = useState(detail.title)
  const [symptom, setSymptom] = useState(detail.symptom ?? '')
  const [lesson, setLesson] = useState(detail.lesson)
  const [evidence, setEvidence] = useState(detail.evidence ?? '')
  const [confirming, setConfirming] = useState<'reject' | 'disable' | null>(null)

  const actionMutation = useMutation({
    mutationFn: (action: 'approve' | 'reject' | 'disable') => {
      if (action === 'approve') {
        const input: AiExperienceLessonApproveInput = {}
        if (title !== detail.title) input.title = title
        if (symptom !== (detail.symptom ?? '')) input.symptom = symptom
        if (lesson !== detail.lesson) input.lesson = lesson
        if (evidence !== (detail.evidence ?? '')) input.evidence = evidence
        return aiApi.approveExperienceLesson(detail.id, input)
      }
      return action === 'reject'
        ? aiApi.rejectExperienceLesson(detail.id)
        : aiApi.disableExperienceLesson(detail.id)
    },
    onSuccess: (updated, action) => {
      setConfirming(null)
      toast.success(
        action === 'approve'
          ? t('settings.experience.approvedToast', { no: updated.lessonNo ?? '' })
          : action === 'reject'
            ? t('settings.experience.rejectedToast')
            : t('settings.experience.disabledToast'),
      )
      void queryClient.invalidateQueries({ queryKey: ['ai', 'experience-lessons', 'detail', detail.id] })
      onChanged()
    },
    onError: (actionError: Error) => toast.error(actionError.message),
  })

  function approve() {
    if (!title.trim() || !lesson.trim()) {
      toast.error(t('settings.experience.titleRequired'))
      return
    }
    actionMutation.mutate('approve')
  }

  const editable = canUpdate && detail.status === 'PENDING'

  return (
    <div className="mt-3 space-y-3 border-t border-admin pt-3">
      {detail.status === 'PENDING' && canUpdate ? (
        <>
          <label className="block space-y-1.5">
            <span className="text-v5-sm font-medium text-admin-muted">{t('settings.experience.titleField')}</span>
            <input
              className={adminFieldClass}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <TextAreaField
            label={t('settings.experience.symptomField')}
            value={symptom}
            onChange={setSymptom}
          />
          <TextAreaField label={t('settings.experience.lessonField')} value={lesson} onChange={setLesson} />
          <TextAreaField
            label={t('settings.experience.evidenceField')}
            value={evidence}
            onChange={setEvidence}
          />
          <p className="text-v5-sm text-admin-muted">{t('settings.experience.editHint')}</p>
        </>
      ) : (
        <>
          <ReadOnlyField label={t('settings.experience.symptomField')} value={detail.symptom} />
          <ReadOnlyField label={t('settings.experience.lessonField')} value={detail.lesson} />
          <ReadOnlyField label={t('settings.experience.evidenceField')} value={detail.evidence} />
        </>
      )}

      <p className="text-v5-sm text-admin-muted">
        {detail.sourceConversationId != null
          ? `${t('settings.experience.sourceConversation', { id: detail.sourceConversationId })}${
              detail.sourceMessageId != null
                ? ` · ${t('settings.experience.sourceMessage', { id: detail.sourceMessageId })}`
                : ''
            }`
          : t('settings.experience.sourceNone')}
      </p>

      {editable ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={adminPrimaryButtonClass}
            disabled={actionMutation.isPending}
            onClick={approve}
          >
            {actionMutation.isPending ? <Spinner /> : null}
            {actionMutation.isPending
              ? t('settings.experience.approving')
              : t('settings.experience.approve')}
          </button>
          <button
            type="button"
            className={adminDangerGhostButtonMdClass}
            disabled={actionMutation.isPending}
            onClick={() => setConfirming('reject')}
          >
            {t('settings.experience.reject')}
          </button>
        </div>
      ) : null}

      {canUpdate && detail.status === 'APPROVED' ? (
        <button
          type="button"
          className={adminDangerGhostButtonSmClass}
          disabled={actionMutation.isPending}
          onClick={() => setConfirming('disable')}
        >
          {t('settings.experience.disable')}
        </button>
      ) : null}

      {confirming ? (
        <FormDialog
          title={t(
            confirming === 'reject'
              ? 'settings.experience.rejectConfirmTitle'
              : 'settings.experience.disableConfirmTitle',
          )}
          closeLabel={t('settings.experience.cancel')}
          onClose={() => setConfirming(null)}
          size="s"
          danger
        >
          <p className="text-v5-base text-admin">
            {t(
              confirming === 'reject'
                ? 'settings.experience.rejectConfirmBody'
                : 'settings.experience.disableConfirmBody',
              { name: detail.title },
            )}
          </p>
          <div className={adminFormActionsClass}>
            <button
              type="button"
              className={adminSecondaryButtonClass}
              onClick={() => setConfirming(null)}
            >
              {t('settings.experience.cancel')}
            </button>
            <button
              type="button"
              className={adminDangerButtonMdClass}
              disabled={actionMutation.isPending}
              onClick={() => actionMutation.mutate(confirming)}
            >
              {actionMutation.isPending ? <Spinner /> : null}
              {confirming === 'reject'
                ? t('settings.experience.reject')
                : t('settings.experience.disable')}
            </button>
          </div>
        </FormDialog>
      ) : null}
    </div>
  )
}

function TextAreaField({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <FormField label={label}>
      <textarea
        className={`${adminTextareaClass} min-h-20`}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </FormField>
  )
}

function ReadOnlyField({ label, value }: { label: string; value: string | null }) {
  const { t } = useTranslation('aiAdmin')
  return (
    <div>
      <p className="text-v5-sm font-medium text-admin-muted">{label}</p>
      <p className="mt-1 whitespace-pre-wrap text-v5-base text-admin">{value ?? t('settings.experience.none')}</p>
    </div>
  )
}

/** 提炼触发面板：窗口/上限可改（缺省走服务端默认），结果汇总如实展示（含失败轮数）。 */
function ExtractPanel({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation('aiAdmin')
  const [windowDays, setWindowDays] = useState('14')
  const [maxTurns, setMaxTurns] = useState('40')
  const [result, setResult] = useState<AiExperienceExtractionResult | null>(null)

  const extractMutation = useMutation({
    mutationFn: () =>
      aiApi.extractExperienceLessons({
        windowDays: windowDays.trim() === '' ? null : Number(windowDays),
        maxTurns: maxTurns.trim() === '' ? null : Number(maxTurns),
      }),
    onSuccess: (summary) => {
      setResult(summary)
      toast.success(t('settings.experience.extractedToast'))
      onDone()
    },
    onError: (extractError: Error) => toast.error(extractError.message),
  })

  return (
    <div className="space-y-2 rounded-lg border border-admin px-4 py-3">
      <h4 className="text-v5-base font-medium text-admin">{t('settings.experience.extractTitle')}</h4>
      <p className="text-v5-base text-admin-muted">{t('settings.experience.extractDescription')}</p>
      <p className="text-v5-base text-admin-muted">{t('settings.experience.extractModeNote')}</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          extractMutation.mutate()
        }}
      >
        <label className="block space-y-1.5">
          <span className="text-v5-sm font-medium text-admin-muted">{t('settings.experience.windowDays')}</span>
          <input
            type="number"
            min={1}
            max={90}
            className={`${adminFieldClass} w-28`}
            value={windowDays}
            onChange={(event) => setWindowDays(event.target.value)}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-v5-sm font-medium text-admin-muted">{t('settings.experience.maxTurns')}</span>
          <input
            type="number"
            min={1}
            max={100}
            className={`${adminFieldClass} w-28`}
            value={maxTurns}
            onChange={(event) => setMaxTurns(event.target.value)}
          />
        </label>
        <button type="submit" className={adminPrimaryButtonClass} disabled={extractMutation.isPending}>
          {extractMutation.isPending ? <Spinner /> : <Sparkles className="h-3.5 w-3.5" aria-hidden />}
          {extractMutation.isPending
            ? t('settings.experience.extracting')
            : t('settings.experience.extract')}
        </button>
      </form>
      {result ? (
        <p className="text-v5-base text-admin">
          {t('settings.experience.extractSummary', {
            days: result.windowDays,
            scanned: result.scannedTurns,
            calls: result.extractionCalls,
            produced: result.producedCandidates,
            failed: result.failedTurns,
          })}
        </p>
      ) : null}
    </div>
  )
}

/** 手动新建候选表单：兜底试聊等未落库场景，来源三 id 由后端留空。 */
function ManualCreateForm({ onCreated }: { onCreated: () => void }) {
  const { t } = useTranslation('aiAdmin')
  const [title, setTitle] = useState('')
  const [symptom, setSymptom] = useState('')
  const [lesson, setLesson] = useState('')
  const [evidence, setEvidence] = useState('')

  const createMutation = useMutation({
    mutationFn: () =>
      aiApi.createExperienceLesson({
        title: title.trim(),
        symptom: symptom.trim() || null,
        lesson: lesson.trim(),
        evidence: evidence.trim() || null,
      }),
    onSuccess: () => {
      toast.success(t('settings.experience.createdToast'))
      setTitle('')
      setSymptom('')
      setLesson('')
      setEvidence('')
      onCreated()
    },
    onError: (createError: Error) => toast.error(createError.message),
  })

  const valid = title.trim() !== '' && lesson.trim() !== ''

  return (
    <form
      className="space-y-3 rounded-lg border border-admin px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!valid) return
        createMutation.mutate()
      }}
    >
      <h4 className="text-v5-base font-medium text-admin">{t('settings.experience.createTitle')}</h4>
      <FormField label={t('settings.experience.titleField')}>
        <input
          className={adminFieldClass}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </FormField>
      <TextAreaField label={t('settings.experience.symptomField')} value={symptom} onChange={setSymptom} />
      <TextAreaField label={t('settings.experience.lessonField')} value={lesson} onChange={setLesson} />
      <TextAreaField label={t('settings.experience.evidenceField')} value={evidence} onChange={setEvidence} />
      <button type="submit" className={adminPrimaryButtonClass} disabled={!valid || createMutation.isPending}>
        {createMutation.isPending ? <Spinner /> : null}
        {createMutation.isPending ? t('settings.experience.creating') : t('settings.experience.create')}
      </button>
    </form>
  )
}
