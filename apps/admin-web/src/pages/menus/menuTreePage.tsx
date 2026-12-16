import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'

import { rbacApi } from '@/api/rbacApi'
import { DataTable, DataTableRowActions, FormDialog, Spinner, StatusTag, type TableRowAction } from '@/components/admin'
import {
  adminFieldClass,
  adminFormActionsClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
} from '@/components/admin/controls'
import { v5PrimaryButtonClass } from '@/components/admin/v5Controls'
import { ConfirmDialog, ListPage, ListToolbar } from '@/components/page'
import { useListUrlState } from '@/hooks/useListUrlState'
import { useDraftDirty } from '@/hooks/useDraftDirty'
import { useHasPermission } from '@/router/permission'
import { ROUTES } from '@/router/config/routePaths'
import { useAuthStore } from '@/stores/authStore'
import { PERMISSION_CODES, ROLE_STATUS, type MenuCreateInput, type MenuNodeDto, type MenuWriteInput } from '@/types/rbac'
import { Select } from '@/components/admin/select'

const MENU_LIST_KEYS = ['q', 'status'] as const

const menuCodePattern = /^admin:menu:[a-z][a-z0-9]*([.:][a-z0-9]+)*$/

type Draft = {
  mode: 'create' | 'edit'
  id: number | null
  menuCode: string
  menuName: string
  parentId: string
  path: string
  icon: string
  sort: string
  status: string
}

export function MenuTreePage() {
  const { t } = useTranslation('menus')
  const { t: tc } = useTranslation('common')
  const queryClient = useQueryClient()
  const loadCurrentUser = useAuthStore((state) => state.loadCurrentUser)
  const canCreate = useHasPermission(PERMISSION_CODES.menuCreate)
  const canUpdate = useHasPermission(PERMISSION_CODES.menuUpdate)
  const canDelete = useHasPermission(PERMISSION_CODES.menuDelete)
  const [draft, setDraft] = useState<Draft | null>(null)
  const draftDirty = useDraftDirty(draft)
  const [deleting, setDeleting] = useState<{ id: number; name: string } | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const list = useListUrlState(MENU_LIST_KEYS)
  const { q, status } = list.values

  const { data, isPending, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['menus'],
    queryFn: () => rbacApi.listMenus(),
  })

  const menus = useMemo(() => data ?? [], [data])
  const rows = useMemo(() => flattenMenus(menus), [menus])
  const excludedParentIds = useMemo(() => excludedIds(menus, draft), [draft, menus])
  const parentOptions = useMemo(
    () => flattenMenus(menus).filter((item) => !excludedParentIds.has(item.id)),
    [excludedParentIds, menus],
  )

  function refresh() {
    void queryClient.invalidateQueries({ queryKey: ['menus'] })
    void queryClient.invalidateQueries({ queryKey: ['permissions'] })
    void loadCurrentUser()
  }

  const saveMutation = useMutation({
    mutationFn: async (current: Draft) => {
      const body: MenuWriteInput = {
        menuName: current.menuName.trim(),
        parentId: current.parentId ? Number(current.parentId) : null,
        path: current.path.trim() || undefined,
        icon: current.icon.trim() || undefined,
        sort: Number(current.sort),
        status: current.status,
      }
      if (current.mode === 'create') {
        const input: MenuCreateInput = { ...body, menuCode: current.menuCode.trim() }
        return rbacApi.createMenu(input)
      }
      return rbacApi.updateMenu(current.id!, body)
    },
    onSuccess: (_data, current) => {
      toast.success(current.mode === 'create' ? t('messages.created') : t('messages.updated'))
      setDraft(null)
      setFormError(null)
      refresh()
    },
    onError: (err: Error) => toast.error(err.message),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: number) => rbacApi.deleteMenu(id),
    onSuccess: () => {
      toast.success(t('messages.deleted'))
      setDeleting(null)
      setDraft(null)
      refresh()
    },
  })

  function openCreate(parentId: number | null) {
    setFormError(null)
    setDraft({
      mode: 'create',
      id: null,
      menuCode: 'admin:menu:',
      menuName: '',
      parentId: parentId == null ? '' : String(parentId),
      path: '',
      icon: '',
      sort: '10',
      status: ROLE_STATUS.ACTIVE,
    })
  }

  function openEdit(node: MenuNodeDto) {
    if (node.id == null) return
    setFormError(null)
    setDraft({
      mode: 'edit',
      id: node.id,
      menuCode: node.menuCode,
      menuName: node.menuName,
      parentId: parentIdOf(menus, node.id) ?? '',
      path: node.path ?? '',
      icon: node.icon ?? '',
      sort: String(node.sort),
      status: node.status === ROLE_STATUS.DISABLED ? ROLE_STATUS.DISABLED : ROLE_STATUS.ACTIVE,
    })
  }

  function handleDelete(node: MenuNodeDto) {
    if (node.id == null) return
    setDeleting({ id: node.id, name: node.menuName })
  }

  function handleSave() {
    if (!draft) return
    if (draft.mode === 'create') {
      if (!draft.menuCode.trim()) {
        setFormError(t('validation.codeRequired'))
        return
      }
      if (!menuCodePattern.test(draft.menuCode.trim())) {
        setFormError(t('validation.codePattern'))
        return
      }
    }
    if (!draft.menuName.trim()) {
      setFormError(t('validation.nameRequired'))
      return
    }
    const sort = Number(draft.sort)
    if (!Number.isInteger(sort) || sort < 0 || sort > 9999) {
      setFormError(t('validation.sortInvalid'))
      return
    }
    setFormError(null)
    saveMutation.mutate(draft)
  }

  const filteredRows = useMemo(() => {
    const keyword = q.trim().toLowerCase()
    if (!keyword && !status) return rows
    // 树形筛选：命中行连同祖先一起保留，层级不丢
    const keep = new Set<number>()
    const parents = new Map<number, number | null>()
    const walk = (nodes: MenuNodeDto[], parent: number | null) => {
      for (const node of nodes) {
        if (node.id == null) continue
        parents.set(node.id, parent)
        walk(node.children ?? [], node.id)
      }
    }
    walk(menus, null)
    for (const row of rows) {
      const hitText = !keyword || [row.name, row.code, row.path].some((v) => v?.toLowerCase().includes(keyword))
      const hitStatus = !status || (row.status ?? ROLE_STATUS.ACTIVE) === status
      if (!hitText || !hitStatus) continue
      let id: number | null | undefined = row.id
      while (id != null && !keep.has(id)) {
        keep.add(id)
        id = parents.get(id)
      }
    }
    return rows.filter((row) => keep.has(row.id))
  }, [rows, menus, q, status])

  return (
    <ListPage
      testId="menus-list"
      title={t('title')}
      description={
        <>
          {t('description')} {t('hint')}{' '}
          <Link to={ROUTES.system.roles} className="font-medium text-v5-text underline-offset-2 hover:underline">
            {t('assignLink')}
          </Link>
        </>
      }
      actions={
        canCreate ? (
          <button type="button" onClick={() => openCreate(null)} className={v5PrimaryButtonClass}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            {t('actions.create')}
          </button>
        ) : null
      }
      toolbar={
        <ListToolbar
          search={{ value: q, onChange: (v) => list.setValue('q', v), placeholder: t('searchPlaceholder') }}
          filters={
            <Select
              className="w-32"
              aria-label={t('labels.status')}
              value={status}
              onChange={(event) => list.setValue('status', event.target.value)}
            >
              <option value="">{t('allStatus')}</option>
              <option value={ROLE_STATUS.ACTIVE}>{tc('enum.status.ACTIVE')}</option>
              <option value={ROLE_STATUS.DISABLED}>{tc('enum.status.DISABLED')}</option>
            </Select>
          }
          canReset={list.hasFilters}
          onReset={list.reset}
          onRefresh={() => void refetch()}
          refreshing={isFetching && !isPending}
        />
      }
    >
      {draft ? (
        <FormDialog
          title={draft.mode === 'create' ? t('form.createTitle') : t('form.editTitle')}
          closeLabel={t('actions.cancel')}
          onClose={() => {
            setDraft(null)
            setFormError(null)
          }}
          dirty={draftDirty}
        >
          <div className="grid gap-3 md:grid-cols-2">
            <label className="block text-sm text-admin">
              {t('labels.code')}
              <input
                className={`${adminFieldClass} mt-1 font-mono`}
                value={draft.menuCode}
                disabled={draft.mode === 'edit'}
                onChange={(event) => setDraft({ ...draft, menuCode: event.target.value })}
              />
            </label>
            <label className="block text-sm text-admin">
              {t('labels.name')}
              <input
                className={`${adminFieldClass} mt-1`}
                value={draft.menuName}
                onChange={(event) => setDraft({ ...draft, menuName: event.target.value })}
              />
            </label>
            <label className="block text-sm text-admin">
              {t('labels.parent')}
              <Select
                className={`${adminFieldClass} mt-1`}
                value={draft.parentId}
                onChange={(event) => setDraft({ ...draft, parentId: event.target.value })}
              >
                <option value="">{t('rootParent')}</option>
                {parentOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {'　'.repeat(item.depth)}
                    {item.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="block text-sm text-admin">
              {t('labels.path')}
              <input
                className={`${adminFieldClass} mt-1`}
                value={draft.path}
                onChange={(event) => setDraft({ ...draft, path: event.target.value })}
              />
            </label>
            <label className="block text-sm text-admin">
              {t('labels.icon')}
              <input
                className={`${adminFieldClass} mt-1`}
                value={draft.icon}
                onChange={(event) => setDraft({ ...draft, icon: event.target.value })}
              />
            </label>
            <label className="block text-sm text-admin">
              {t('labels.sort')}
              <input
                className={`${adminFieldClass} mt-1`}
                inputMode="numeric"
                value={draft.sort}
                onChange={(event) => setDraft({ ...draft, sort: event.target.value })}
              />
            </label>
            <label className="block text-sm text-admin">
              {t('labels.status')}
              <Select
                className={`${adminFieldClass} mt-1`}
                value={draft.status}
                onChange={(event) => setDraft({ ...draft, status: event.target.value })}
              >
                <option value={ROLE_STATUS.ACTIVE}>{tc('enum.status.ACTIVE')}</option>
                <option value={ROLE_STATUS.DISABLED}>{tc('enum.status.DISABLED')}</option>
              </Select>
            </label>
          </div>
          {formError ? <p className="mt-3 text-sm text-danger-emphasis">{formError}</p> : null}
          <div className={adminFormActionsClass}>
            <button
              type="button"
              onClick={() => {
                setDraft(null)
                setFormError(null)
              }}
              className={adminSecondaryButtonClass}
            >
              {t('actions.cancel')}
            </button>
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={handleSave}
              className={adminPrimaryButtonClass}
            >
              {saveMutation.isPending ? <Spinner /> : null}
              {saveMutation.isPending ? t('actions.saving') : t('actions.save')}
            </button>
          </div>
        </FormDialog>
      ) : null}

      {deleting ? (
        <ConfirmDialog
          danger
          title={t('messages.deleteConfirmTitle')}
          description={t('messages.confirmDelete', { name: deleting.name })}
          confirmLabel={t('actions.remove')}
          cancelLabel={t('actions.cancel')}
          pending={deleteMutation.isPending}
          error={deleteMutation.error instanceof Error ? deleteMutation.error.message : null}
          onCancel={() => {
            deleteMutation.reset()
            setDeleting(null)
          }}
          onConfirm={() => deleteMutation.mutate(deleting.id)}
        />
      ) : null}

      <DataTable
        density="default"
        columns={[
          {
            id: 'name',
            header: t('labels.name'),
            cell: (item) => (
              <span className="font-medium text-v5-text" style={{ paddingLeft: item.depth * 16 }}>
                {item.name}
              </span>
            ),
          },
          {
            id: 'code',
            header: t('labels.code'),
            cell: (item) => <span className="font-mono text-v5-sm whitespace-nowrap text-v5-secondary">{item.code}</span>,
          },
          { id: 'path', header: t('labels.path'), cell: (item) => item.path || '—' },
          { id: 'sort', header: t('labels.sort'), mobile: 'hidden', cell: (item) => <span className="tabular-nums">{item.sort}</span> },
          {
            id: 'status',
            header: t('labels.status'),
            cell: (item) => <StatusTag status={item.status ?? ROLE_STATUS.ACTIVE} />,
          },
          {
            id: 'actions',
            header: <span className="sr-only">{t('labels.actions')}</span>,
            className: 'w-12',
            cell: (item) => {
              const actions: Array<TableRowAction<FlatMenu>> = []
              if (canCreate) actions.push({ id: 'child', label: t('actions.createChild'), onSelect: () => openCreate(item.id) })
              if (canUpdate) actions.push({ id: 'edit', label: t('actions.edit'), onSelect: () => openEdit(item.node) })
              if (canDelete) {
                const hasChildren = item.node.children.length > 0
                actions.push({
                  id: 'delete',
                  label: t('actions.remove'),
                  danger: true,
                  onSelect: () => handleDelete(item.node),
                  disabled: hasChildren,
                  disabledReason: hasChildren ? t('messages.hasChildren') : undefined,
                })
              }
              if (actions.length === 0) return null
              return (
                <div className="flex justify-end">
                  <DataTableRowActions row={item} actions={actions} label={t('labels.actions')} />
                </div>
              )
            },
          },
        ]}
        data={filteredRows}
        rowKey={(item) => item.id}
        isLoading={isPending}
        isError={isError}
        errorMessage={error instanceof Error ? error.message : t('error')}
        emptyKind={list.hasFilters ? 'filtered' : 'empty'}
        emptyMessage={list.hasFilters ? undefined : t('empty')}
        onClearFilters={list.hasFilters ? list.reset : undefined}
        onRetry={() => void refetch()}
        onRowClick={canUpdate ? (item) => openEdit(item.node) : undefined}
      />
    </ListPage>
  )
}

function flattenMenus(nodes: MenuNodeDto[], depth = 0, acc: FlatMenu[] = []): FlatMenu[] {
  for (const node of nodes) {
    if (node.id != null) {
      acc.push({
        id: node.id,
        name: node.menuName,
        code: node.menuCode,
        path: node.path,
        sort: node.sort,
        status: node.status,
        depth,
        node,
      })
    }
    if (node.children?.length) flattenMenus(node.children, depth + 1, acc)
  }
  return acc
}

function excludedIds(nodes: MenuNodeDto[], draft: Draft | null) {
  const excluded = new Set<number>()
  if (!draft || draft.mode !== 'edit' || draft.id == null) return excluded
  const self = findNode(nodes, draft.id)
  if (!self) return excluded
  excluded.add(draft.id)
  for (const id of descendantIds(self)) excluded.add(id)
  return excluded
}

function findNode(nodes: MenuNodeDto[], id: number): MenuNodeDto | null {
  for (const node of nodes) {
    if (node.id === id) return node
    const found = findNode(node.children ?? [], id)
    if (found) return found
  }
  return null
}

function parentIdOf(nodes: MenuNodeDto[], id: number): string | null {
  function walk(list: MenuNodeDto[], parent: number | null): string | null {
    for (const node of list) {
      if (node.id === id) return parent == null ? '' : String(parent)
      if (node.children?.length) {
        const found = walk(node.children, node.id ?? null)
        if (found != null) return found
      }
    }
    return null
  }
  return walk(nodes, null)
}

function descendantIds(node: MenuNodeDto): number[] {
  const ids: number[] = []
  for (const child of node.children ?? []) {
    if (child.id != null) ids.push(child.id)
    ids.push(...descendantIds(child))
  }
  return ids
}

type FlatMenu = {
  id: number
  name: string
  code: string
  path: string | null
  sort: number
  status?: string
  depth: number
  node: MenuNodeDto
}
