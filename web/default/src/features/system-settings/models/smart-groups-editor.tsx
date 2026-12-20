import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Globe2, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  createRoutingNode,
  upgradeLegacyRouting,
  validateRouting,
  type LegacyPresence,
  type RoutingNode,
} from '@/features/smart-groups/routing'
import { RoutingPreview } from '@/features/smart-groups/routing-preview'
import { RoutingTreeEditor } from '@/features/smart-groups/routing-tree-editor'
import { api } from '@/lib/api'

type SmartRoute = { values: string[]; group: string; presence?: PresenceRoute }
type PresenceRoute = LegacyPresence
type SmartGroup = {
  description: string
  parameter: string
  routes: SmartRoute[]
  default_group: string
  default_presence?: PresenceRoute
  tree?: RoutingNode
  user_selectable?: boolean
  user_ids?: number[]
}
type RouteDraft = {
  id: string
  value: string
  group: string
  presence?: PresenceRoute
}
type SmartGroupDraft = Omit<
  SmartGroup,
  'routes' | 'user_selectable' | 'user_ids'
> & {
  id: string
  name: string
  savedName?: string
  routes: RouteDraft[]
  default_presence?: PresenceRoute
  legacyConfig?: SmartGroup
  categoryId?: number
  user_selectable: boolean
  user_ids: number[]
}
type SmartGroupUser = { id: number; username: string; display_name: string }
type GroupCategory = {
  id: number
  name: string
  order: number
  description: string
}
type CategoryGroup = {
  id: string
  name: string
  type: 'pricing' | 'smart' | 'auto'
  category_id?: number
}
type GroupCategoriesResponse = {
  success: boolean
  data?: { categories: GroupCategory[]; groups: CategoryGroup[] }
  message?: string
}

function isValidParameterPath(path: string) {
  return /^[A-Za-z0-9_-]+(?:\[\])?(?:\.[A-Za-z0-9_-]+(?:\[\])?)*$/.test(
    path.trim()
  )
}

type UserAssignmentProps = {
  userIds: number[]
  userDetails: Record<number, SmartGroupUser>
  onAdd: (user: SmartGroupUser) => void
  onRemove: (userId: number) => void
}

function SmartGroupUserAssignment({
  userIds,
  userDetails,
  onAdd,
  onRemove,
}: UserAssignmentProps) {
  const { t } = useTranslation()
  const [keyword, setKeyword] = useState('')
  const [results, setResults] = useState<SmartGroupUser[]>([])
  const [isSearching, setIsSearching] = useState(false)

  const searchUsers = async () => {
    const query = keyword.trim()
    if (!query) {
      setResults([])
      return
    }
    setIsSearching(true)
    try {
      const response = await api.get<{
        success: boolean
        data?: SmartGroupUser[]
      }>('/api/group/smart/users', { params: { keyword: query } })
      setResults(response.data.data || [])
    } catch {
      setResults([])
    } finally {
      setIsSearching(false)
    }
  }

  return (
    <div className='col-span-2 min-w-0 border-t pt-3'>
      <div className='mb-2 flex items-center justify-between gap-2'>
        <span className='text-muted-foreground text-xs font-medium'>
          {t('Assigned users')}
        </span>
        <span className='text-muted-foreground text-xs tabular-nums'>
          {userIds.length}
        </span>
      </div>
      <p className='text-muted-foreground mb-2 text-xs'>
        {t('Only assigned users can select this smart group.')}
      </p>
      <div className='flex gap-2'>
        <Input
          className='min-w-0'
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && void searchUsers()}
          placeholder={t('Search users to add or remove')}
          aria-label={t('Search users to add or remove')}
        />
        <Button
          type='button'
          size='sm'
          variant='outline'
          className='shrink-0'
          onClick={() => void searchUsers()}
          disabled={isSearching || !keyword.trim()}
        >
          <Search className='size-4 sm:mr-1.5' />
          <span className='hidden sm:inline'>
            {isSearching ? t('Searching...') : t('Search')}
          </span>
        </Button>
      </div>
      {results.length > 0 && (
        <div className='mt-2 flex max-h-28 flex-wrap gap-1.5 overflow-y-auto rounded-md border p-2'>
          {results.map((user) => {
            const assigned = userIds.includes(user.id)
            return (
              <button
                key={user.id}
                type='button'
                className='hover:bg-muted inline-flex max-w-full items-center gap-1.5 rounded border px-2 py-1 text-left text-xs'
                aria-label={`${assigned ? t('Remove') : t('Add')} ${user.username}`}
                onClick={() => (assigned ? onRemove(user.id) : onAdd(user))}
              >
                <span className='max-w-48 truncate'>
                  {user.display_name || user.username} ({user.username}, #
                  {user.id})
                </span>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 ${assigned ? 'text-destructive' : 'text-primary'}`}
                >
                  {assigned ? (
                    <Trash2 className='size-3' />
                  ) : (
                    <Plus className='size-3' />
                  )}
                  {assigned ? t('Remove') : t('Add')}
                </span>
              </button>
            )
          })}
        </div>
      )}
      <div className='mt-2 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto'>
        {userIds.map((userId) => {
          const user = userDetails[userId]
          return (
            <span
              key={userId}
              className='bg-muted/60 inline-flex max-w-full items-center gap-1 rounded px-1.5 py-1 text-xs'
              title={
                user
                  ? `${user.display_name || user.username} (${user.username}, #${user.id})`
                  : `#${userId}`
              }
            >
              <span className='max-w-48 truncate'>
                {user
                  ? `${user.display_name || user.username} (${user.username})`
                  : `#${userId}`}
              </span>
              <Button
                type='button'
                size='icon'
                variant='ghost'
                className='size-5 shrink-0'
                title={t('Remove')}
                aria-label={`${t('Remove')} ${user?.username || userId}`}
                onClick={() => onRemove(userId)}
              >
                <Trash2 className='size-3' />
              </Button>
            </span>
          )
        })}
        {userIds.length === 0 && (
          <p className='text-muted-foreground text-xs'>
            {t('No users assigned.')}
          </p>
        )}
      </div>
    </div>
  )
}

type SmartGroupTargetEditorProps = {
  group: string
  presence?: PresenceRoute
  groupNames: string[]
  onChange: (group: string, presence?: PresenceRoute) => void
}

function SmartGroupTargetEditor({
  group,
  presence,
  groupNames,
  onChange,
}: SmartGroupTargetEditorProps) {
  const { t } = useTranslation()
  const setPresenceEnabled = (enabled: boolean) => {
    if (enabled) {
      onChange('', {
        parameter: '',
        present_group: groupNames[0] || '',
        absent_group: groupNames[0] || '',
      })
    } else {
      onChange(presence?.present_group || groupNames[0] || '', undefined)
    }
  }

  return (
    <div className='min-w-0 space-y-2'>
      {!presence ? (
        <label className='block space-y-1 text-sm'>
          <span>{t('Pricing group')}</span>
          <select
            className='border-input bg-background h-9 w-full rounded-md border px-2 text-sm'
            value={group}
            onChange={(event) => onChange(event.target.value)}
          >
            <option value=''>{t('Select a pricing group')}</option>
            {groupNames.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <>
          <label className='block space-y-1 text-sm'>
            <span>{t('Second-level parameter path')}</span>
            <Input
              value={presence.parameter}
              aria-invalid={!isValidParameterPath(presence.parameter)}
              placeholder='content[].video_url'
              onChange={(event) =>
                onChange(group, { ...presence, parameter: event.target.value })
              }
            />
            <span className='text-muted-foreground block text-xs'>
              {t(
                'Use dots for nested fields and [] for array items, for example content[].video_url.'
              )}
            </span>
          </label>
          <div className='grid gap-2 sm:grid-cols-2'>
            <label className='block space-y-1 text-sm'>
              <span>{t('When the parameter has a value')}</span>
              <select
                className='border-input bg-background h-9 w-full rounded-md border px-2 text-sm'
                value={presence.present_group}
                onChange={(event) =>
                  onChange(group, {
                    ...presence,
                    present_group: event.target.value,
                  })
                }
              >
                {groupNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className='block space-y-1 text-sm'>
              <span>{t('When the parameter has no value')}</span>
              <select
                className='border-input bg-background h-9 w-full rounded-md border px-2 text-sm'
                value={presence.absent_group}
                onChange={(event) =>
                  onChange(group, {
                    ...presence,
                    absent_group: event.target.value,
                  })
                }
              >
                {groupNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className='text-muted-foreground text-xs'>
            {t(
              'Null, blank strings, and empty arrays or objects count as no value. Zero and false count as values.'
            )}
          </p>
        </>
      )}
      <label className='flex items-center gap-2 text-xs'>
        <Checkbox
          checked={!!presence}
          onCheckedChange={(checked) => setPresenceEnabled(checked === true)}
        />
        <span>
          {t('Continue with second-level routing when this branch is selected')}
        </span>
      </label>
    </div>
  )
}

type Props = {
  value: string
  savedValue: string
  groupNames: string[]
  canDelete?: boolean
  disabled?: boolean
  onBusyChange?: (busy: boolean) => void
  onPersisted?: (value: string) => void
  onChange: (value: string) => void
  onInvalidChange?: (invalid: boolean) => void
}

function parseGroups(value: string): SmartGroupDraft[] {
  try {
    const source = JSON.parse(value) as Record<string, SmartGroup>
    return Object.entries(source).map(([name, group]) => ({
      id: crypto.randomUUID(),
      name,
      savedName: name,
      description: group.description || '',
      parameter: group.parameter || '',
      routes: (group.routes || []).flatMap((route) =>
        route.values.map((routeValue) => ({
          id: crypto.randomUUID(),
          value: routeValue,
          group: route.group,
          presence: route.presence,
        }))
      ),
      default_group: group.default_group || '',
      default_presence: group.default_presence,
      tree: group.tree,
      legacyConfig: group.tree ? undefined : group,
      user_selectable: group.user_selectable ?? true,
      user_ids: group.user_ids || [],
    }))
  } catch {
    return []
  }
}

export function SmartGroupsEditor({
  value,
  savedValue,
  groupNames,
  canDelete = false,
  disabled = false,
  onBusyChange,
  onPersisted,
  onChange,
  onInvalidChange,
}: Props) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const categoriesQuery = useQuery({
    queryKey: ['group-categories'],
    queryFn: async () =>
      (await api.get<GroupCategoriesResponse>('/api/group/categories')).data,
    staleTime: 60_000,
  })
  const [rows, setRows] = useState(() => parseGroups(value))
  const [sourceValue, setSourceValue] = useState(value)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<SmartGroupDraft | null>(null)
  const [newGroupIds, setNewGroupIds] = useState<Set<string>>(() => new Set())
  const [userDetails, setUserDetails] = useState<
    Record<number, SmartGroupUser>
  >({})
  const orderedRows = useMemo(
    () =>
      rows
        .map((row, index) => ({ row, index }))
        .sort(
          (a, b) =>
            Number(a.row.user_selectable) - Number(b.row.user_selectable) ||
            a.index - b.index
        ),
    [rows]
  )

  const assignedUserIds = useMemo(
    () =>
      [...new Set(rows.flatMap((row) => row.user_ids))].sort((a, b) => a - b),
    [rows]
  )
  const assignedUserIdsKey = assignedUserIds.join(',')
  const savedGroups = useMemo(
    () => JSON.parse(savedValue) as Record<string, SmartGroup>,
    [savedValue]
  )
  const categoryAssignment = useMutation({
    mutationFn: async (request: {
      groupId: string
      categoryId: number | null
    }) => {
      const response = await api.put<{ success: boolean; message?: string }>(
        '/api/group/category-assignment',
        { group_id: request.groupId, category_id: request.categoryId },
        { skipBusinessError: true }
      )
      if (!response.data.success) {
        throw new Error(
          response.data.message || t('Failed to assign group category')
        )
      }
      return request
    },
    onSuccess: async (request) => {
      const group = categoriesQuery.data?.data?.groups.find(
        (item) => item.id === request.groupId
      )
      if (group) {
        setRows((current) =>
          current.map((row) =>
            row.savedName === group.name
              ? { ...row, categoryId: request.categoryId ?? undefined }
              : row
          )
        )
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['group-categories'] }),
        queryClient.invalidateQueries({ queryKey: ['user-groups'] }),
      ])
      toast.success(t('Group category saved'))
    },
    onError: (error: Error) => toast.error(t(error.message)),
  })

  useEffect(() => {
    const categoryGroups = categoriesQuery.data?.data?.groups
    if (!categoryGroups) return
    setRows((current) =>
      current.map((row) => {
        if (!row.savedName) return row
        const match = categoryGroups.find(
          (item) => item.type === 'smart' && item.name === row.savedName
        )
        if (!match) return row
        return { ...row, categoryId: match.category_id }
      })
    )
  }, [categoriesQuery.data])

  useEffect(() => {
    const saved = JSON.parse(savedValue) as Record<string, SmartGroup>
    setRows((current) =>
      current.map((row) =>
        saved[row.name.trim()] ? { ...row, savedName: row.name.trim() } : row
      )
    )
    setNewGroupIds(
      (current) =>
        new Set(
          [...current].filter(
            (id) => !rows.some((row) => row.id === id && saved[row.name.trim()])
          )
        )
    )
    // Preserve editor identities and drafts when the persisted baseline changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedValue])

  useEffect(() => {
    if (!assignedUserIdsKey) return
    let cancelled = false
    const ids = assignedUserIdsKey.split(',').map(Number)
    const chunks = Array.from(
      { length: Math.ceil(ids.length / 200) },
      (_, index) => ids.slice(index * 200, (index + 1) * 200)
    )
    Promise.all(
      chunks.map((chunk) =>
        api.get<{ success: boolean; data?: SmartGroupUser[] }>(
          '/api/group/smart/users',
          {
            params: { ids: chunk.join(',') },
          }
        )
      )
    )
      .then((responses) => {
        if (cancelled) return
        const users = responses.flatMap((response) => response.data.data || [])
        setUserDetails((current) => ({
          ...current,
          ...Object.fromEntries(users.map((user) => [user.id, user])),
        }))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [assignedUserIdsKey])

  useEffect(() => {
    if (value === sourceValue) return
    setRows((current) =>
      parseGroups(value).map((row) => {
        const previous = current.find((item) => item.name === row.name)
        return previous ? { ...row, id: previous.id } : row
      })
    )
    setSourceValue(value)
  }, [sourceValue, value])

  const duplicateNames = useMemo(() => {
    const names = rows.map((row) => row.name.trim()).filter(Boolean)
    return names.filter((name, index) => names.indexOf(name) !== index)
  }, [rows])

  const mixedGroupChanges = useMemo(() => {
    const savedNames = parseGroups(savedValue).map((row) => row.name)
    const removed = savedNames.some(
      (name) => !rows.some((row) => row.name.trim() === name)
    )
    const added = rows.some(
      (row) => newGroupIds.has(row.id) && !savedNames.includes(row.name.trim())
    )
    return removed && added
  }, [newGroupIds, rows, savedValue])

  const invalid = useMemo(() => {
    if (duplicateNames.length > 0 || mixedGroupChanges) return true
    return rows.some((row) => {
      const name = row.name.trim()
      if (
        !name ||
        name === 'auto' ||
        name === 'default' ||
        groupNames.includes(name)
      ) {
        return true
      }
      if (row.tree) return !validateRouting(row.tree, groupNames)
      const values = row.routes.map((route) => route.value.trim())
      return (
        !row.parameter.trim() ||
        (row.default_presence
          ? !isValidParameterPath(row.default_presence.parameter) ||
            !groupNames.includes(row.default_presence.present_group) ||
            !groupNames.includes(row.default_presence.absent_group)
          : !groupNames.includes(row.default_group)) ||
        values.some((routeValue) => !routeValue) ||
        new Set(values).size !== values.length ||
        row.routes.some((route) =>
          route.presence
            ? !isValidParameterPath(route.presence.parameter) ||
              !groupNames.includes(route.presence.present_group) ||
              !groupNames.includes(route.presence.absent_group)
            : !groupNames.includes(route.group)
        )
      )
    })
  }, [duplicateNames.length, groupNames, mixedGroupChanges, rows])

  useEffect(() => onInvalidChange?.(invalid), [invalid, onInvalidChange])

  const emit = useCallback(
    (nextRows: SmartGroupDraft[]) => {
      setRows(nextRows)
      const config: Record<string, SmartGroup> = Object.create(null)
      for (const row of nextRows) {
        const name = row.name.trim()
        if (!name) continue
        const metadata = {
          description: row.description,
          user_selectable: row.user_selectable,
          user_ids: row.user_ids,
        }
        if (row.tree) {
          config[name] = {
            ...metadata,
            parameter: '',
            routes: [],
            default_group: '',
            tree: row.tree,
          }
          continue
        }
        if (row.legacyConfig) {
          config[name] = { ...row.legacyConfig, ...metadata }
          continue
        }
        config[name] = {
          ...metadata,
          parameter: row.parameter.trim(),
          routes: row.routes
            .filter(
              (route) => route.value.trim() && (route.presence || route.group)
            )
            .map((route) => {
              const serializedRoute: SmartRoute & { presence?: PresenceRoute } =
                {
                  values: [route.value.trim()],
                  group: route.presence ? '' : route.group,
                  ...(route.presence ? { presence: route.presence } : {}),
                }
              return serializedRoute
            }),
          default_group: row.default_group,
        }
        if (row.default_presence) {
          config[name].default_presence = row.default_presence
          config[name].default_group = ''
        }
      }
      const serialized = JSON.stringify(config, null, 2)
      setSourceValue(serialized)
      onChange(serialized)
    },
    [onChange]
  )

  const addGroup = () => {
    let index = 1
    let name = `smart_group_${index}`
    while (rows.some((row) => row.name === name) || groupNames.includes(name)) {
      name = `smart_group_${++index}`
    }
    const id = crypto.randomUUID()
    setNewGroupIds((current) => new Set([...current, id]))
    emit([
      ...rows,
      {
        id,
        name,
        description: '',
        parameter: '',
        routes: [],
        default_group: '',
        default_presence: undefined,
        tree: createRoutingNode(groupNames[0] || ''),
        user_selectable: true,
        user_ids: [],
      },
    ])
    setEditingId(id)
  }

  const copyGroup = (source: SmartGroupDraft) => {
    const baseName = t('{{name}} (copy)', { name: source.name.trim() })
    let name = baseName
    let suffix = 2
    while (
      rows.some((row) => row.name.trim() === name) ||
      groupNames.includes(name)
    ) {
      name = `${baseName} ${suffix++}`
    }
    const copy = structuredClone(source)
    copy.id = crypto.randomUUID()
    copy.savedName = undefined
    copy.name = name
    copy.user_ids = []
    copy.routes = copy.routes.map((route) => ({
      ...route,
      id: crypto.randomUUID(),
    }))
    setNewGroupIds((current) => new Set([...current, copy.id]))
    const sourceIndex = rows.findIndex((row) => row.id === source.id)
    emit([
      ...rows.slice(0, sourceIndex + 1),
      copy,
      ...rows.slice(sourceIndex + 1),
    ])
    setEditingId(copy.id)
  }

  const updateRow = (index: number, patch: Partial<SmartGroupDraft>) => {
    const changesLegacyRouting =
      'parameter' in patch ||
      'routes' in patch ||
      'default_group' in patch ||
      'default_presence' in patch
    emit(
      rows.map((row, rowIndex) =>
        rowIndex === index
          ? {
              ...row,
              ...patch,
              legacyConfig: changesLegacyRouting ? undefined : row.legacyConfig,
            }
          : row
      )
    )
  }

  const persist = useMutation({
    mutationFn: async (request: {
      row: SmartGroupDraft
      action: 'add' | 'remove' | 'delete'
      userId?: number
    }) => {
      const response = await api.post<{
        success: boolean
        message?: string
        data: { smart_groups: string; user_ids: number[] }
      }>(
        '/api/group/smart/mutate',
        {
          name: request.row.savedName,
          action: request.action,
          user_id: request.userId,
          expected_value: savedValue,
        },
        { skipBusinessError: true }
      )
      if (!response.data.success) {
        throw new Error(response.data.message || t('Failed to update setting'))
      }
      return response.data.data
    },
    onMutate: () => onBusyChange?.(true),
    onSuccess: (result, request) => {
      const next = rows.flatMap((row) => {
        if (row.id !== request.row.id) return [row]
        if (request.action === 'delete') return []
        return [{ ...row, user_ids: result.user_ids }]
      })
      emit(next)
      onPersisted?.(result.smart_groups)
      if (request.action === 'delete') {
        if (editingId === request.row.id) setEditingId(null)
        setDeleteTarget(null)
      }
      toast.success(t('Saved successfully'))
    },
    onError: (error: Error) => toast.error(t(error.message)),
    onSettled: () => onBusyChange?.(false),
  })

  const confirmDelete = () => {
    if (!deleteTarget) return
    if (deleteTarget.savedName) {
      persist.mutate({ row: deleteTarget, action: 'delete' })
      return
    }
    emit(rows.filter((row) => row.id !== deleteTarget.id))
    if (editingId === deleteTarget.id) setEditingId(null)
    setDeleteTarget(null)
  }

  return (
    <>
      <fieldset disabled={disabled || persist.isPending} className='min-w-0'>
        <Card className='rounded-md'>
          <CardHeader className='bg-muted/20 border-b'>
            <div className='flex flex-wrap items-start justify-between gap-3'>
              <div>
                <CardTitle>{t('Smart groups')}</CardTitle>
                <CardDescription>
                  {t(
                    'Route requests to pricing groups using a request parameter. Smart groups do not have a multiplier.'
                  )}
                </CardDescription>
              </div>
              <Button
                type='button'
                size='sm'
                onClick={addGroup}
                disabled={groupNames.length === 0}
              >
                <Plus className='mr-2 h-4 w-4' />
                {t('Add smart group')}
              </Button>
            </div>
          </CardHeader>
          <CardContent className='space-y-3 pt-4'>
            {persist.isPending && (
              <p role='status' className='text-primary text-xs'>
                {t('Saving...')}
              </p>
            )}
            {rows.length === 0 && (
              <p className='text-muted-foreground text-sm'>
                {t('No smart groups configured.')}
              </p>
            )}
            {groupNames.length === 0 && (
              <p className='text-destructive text-sm'>
                {t('Create a pricing group before configuring smart groups.')}
              </p>
            )}
            {rows.length > 0 && (
              <div className='space-y-2'>
                <h3 className='text-sm font-medium'>
                  {t('Configured smart groups')}
                </h3>
                <div className='grid gap-3 md:grid-cols-2 xl:grid-cols-3'>
                  {orderedRows.map(({ row }) => (
                    <div
                      key={row.id}
                      className='grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-md border p-3'
                    >
                      <div className='min-w-0'>
                        <p className='text-sm font-medium break-words'>
                          {row.name}
                        </p>
                        <p className='text-muted-foreground text-xs'>
                          {row.description ||
                            row.tree?.parameter ||
                            row.parameter}{' '}
                          ·{' '}
                          {row.tree
                            ? t('Multi-level routing')
                            : t('{{count}} routing rules', {
                                count: row.routes.length,
                              })}
                        </p>
                      </div>
                      <div className='flex shrink-0 items-center gap-1'>
                        <Button
                          type='button'
                          size='icon'
                          variant='ghost'
                          title={t('Copy smart group without assigned users')}
                          aria-label={t(
                            'Copy smart group without assigned users'
                          )}
                          onClick={() => copyGroup(row)}
                        >
                          <Copy className='size-4' />
                        </Button>
                        {canDelete && (
                          <Button
                            type='button'
                            size='icon'
                            variant='ghost'
                            className='text-destructive hover:text-destructive'
                            title={t('Delete smart group')}
                            aria-label={t('Delete smart group')}
                            onClick={() => setDeleteTarget(row)}
                          >
                            <Trash2 className='size-4' />
                          </Button>
                        )}
                        <Button
                          type='button'
                          size='sm'
                          variant={
                            editingId === row.id ? 'secondary' : 'outline'
                          }
                          onClick={() =>
                            setEditingId(editingId === row.id ? null : row.id)
                          }
                        >
                          <Pencil className='mr-2 h-4 w-4' />
                          {editingId === row.id ? t('Editing') : t('Edit')}
                        </Button>
                      </div>
                      {row.user_selectable ? (
                        <div className='bg-muted/30 text-muted-foreground col-span-2 flex min-h-12 items-center gap-2 rounded-md border px-3 py-2 text-sm'>
                          <Globe2 className='text-primary size-4 shrink-0' />
                          <span className='text-foreground font-medium'>
                            {t('Public group')}
                          </span>
                          <span>{t('Available to all users')}</span>
                        </div>
                      ) : (
                        <>
                          {(!row.savedName ||
                            savedGroups[row.savedName]?.user_selectable !==
                              false) && (
                            <p className='text-muted-foreground col-span-2 text-xs'>
                              {t('Save the smart group before managing users.')}
                            </p>
                          )}
                          <fieldset
                            disabled={
                              !row.savedName ||
                              savedGroups[row.savedName]?.user_selectable !==
                                false
                            }
                            className='col-span-2 min-w-0'
                          >
                            <SmartGroupUserAssignment
                              userIds={row.user_ids}
                              userDetails={userDetails}
                              onAdd={(user) => {
                                setUserDetails((current) => ({
                                  ...current,
                                  [user.id]: user,
                                }))
                                persist.mutate({
                                  row,
                                  action: 'add',
                                  userId: user.id,
                                })
                              }}
                              onRemove={(userId) =>
                                persist.mutate({
                                  row,
                                  action: 'remove',
                                  userId,
                                })
                              }
                            />
                          </fieldset>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            {rows.map((row, index) => {
              if (row.id !== editingId) return null
              const badName =
                !row.name.trim() ||
                ['auto', 'default'].includes(row.name.trim()) ||
                duplicateNames.includes(row.name.trim()) ||
                groupNames.includes(row.name.trim())
              const values = row.routes
                .map((route) => route.value.trim())
                .filter(Boolean)
              const legacy = savedGroups[row.savedName || '']
              const canUndoUpgrade = row.tree && legacy && !legacy.tree
              return (
                <div key={row.id} className='space-y-3 rounded-md border p-3'>
                  <div className='grid gap-3 md:grid-cols-3'>
                    <label className='space-y-1 text-sm'>
                      <span>{t('Group name')}</span>
                      <Input
                        value={row.name}
                        aria-invalid={badName}
                        onChange={(event) =>
                          updateRow(index, { name: event.target.value })
                        }
                      />
                    </label>
                    <label className='space-y-1 text-sm'>
                      <span>{t('Description')}</span>
                      <Input
                        value={row.description}
                        onChange={(event) =>
                          updateRow(index, { description: event.target.value })
                        }
                      />
                    </label>
                    <label className='grid content-start gap-1 text-sm'>
                      <span>{t('Group category')}</span>
                      <select
                        className='border-input bg-background focus-visible:ring-ring h-9 min-w-0 rounded-md border px-2 text-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60'
                        value={row.categoryId ?? ''}
                        disabled={
                          !row.savedName ||
                          categoriesQuery.isLoading ||
                          categoriesQuery.isError ||
                          !categoriesQuery.data?.success ||
                          categoryAssignment.isPending
                        }
                        onChange={(event) => {
                          const group = categoriesQuery.data?.data?.groups.find(
                            (item) =>
                              item.type === 'smart' &&
                              item.name === row.savedName
                          )
                          if (!group) return
                          categoryAssignment.mutate({
                            groupId: group.id,
                            categoryId: event.target.value
                              ? Number(event.target.value)
                              : null,
                          })
                        }}
                      >
                        <option value=''>{t('Uncategorized')}</option>
                        {[...(categoriesQuery.data?.data?.categories ?? [])]
                          .sort(
                            (a, b) =>
                              a.order - b.order || a.name.localeCompare(b.name)
                          )
                          .map((category) => (
                            <option key={category.id} value={category.id}>
                              {category.name}
                            </option>
                          ))}
                      </select>
                      {!row.savedName && (
                        <span className='text-muted-foreground text-xs'>
                          {t(
                            'Save the smart group before assigning a category.'
                          )}
                        </span>
                      )}
                      {categoriesQuery.isError && (
                        <span className='text-destructive text-xs'>
                          {t('Failed to load group categories')}
                        </span>
                      )}
                    </label>
                    {!row.tree && (
                      <label className='space-y-1 text-sm'>
                        <span>{t('Request parameter')}</span>
                        <Input
                          value={row.parameter}
                          placeholder='resolution'
                          onChange={(event) =>
                            updateRow(index, { parameter: event.target.value })
                          }
                        />
                      </label>
                    )}
                  </div>
                  <div className='space-y-3 rounded-md border p-3'>
                    <div className='flex flex-wrap items-center justify-between gap-3'>
                      <label className='flex items-start gap-3 text-sm'>
                        <Checkbox
                          checked={row.user_selectable}
                          onCheckedChange={(checked) => {
                            const userSelectable = checked === true
                            updateRow(index, {
                              user_selectable: userSelectable,
                            })
                          }}
                        />
                        <span className='space-y-1'>
                          <span className='block font-medium'>
                            {t('User selectable')}
                          </span>
                          <span className='text-muted-foreground block text-xs'>
                            {row.user_selectable
                              ? t('All users can select this smart group.')
                              : t(
                                  'Only assigned users can select this smart group.'
                                )}
                          </span>
                        </span>
                      </label>
                    </div>
                  </div>
                  {row.tree ? (
                    <>
                      <RoutingTreeEditor
                        tree={row.tree}
                        groupNames={groupNames}
                        onChange={(tree) => updateRow(index, { tree })}
                      />
                      {canUndoUpgrade && (
                        <Button
                          type='button'
                          size='sm'
                          variant='outline'
                          onClick={() => updateRow(index, { tree: undefined })}
                        >
                          {t('Undo upgrade to multi-level routing')}
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      <div className='flex flex-wrap items-center gap-2'>
                        <span className='text-muted-foreground text-xs'>
                          {t(
                            'Classic routing keeps the behavior of your existing rules.'
                          )}
                        </span>
                        <Button
                          type='button'
                          size='sm'
                          variant='outline'
                          onClick={() =>
                            updateRow(index, {
                              tree: upgradeLegacyRouting(
                                row.parameter.trim(),
                                row.legacyConfig?.routes ??
                                  row.routes.map((route) => ({
                                    values: [route.value.trim()],
                                    group: route.group,
                                    presence: route.presence,
                                  })),
                                row.default_group,
                                row.default_presence
                              ),
                            })
                          }
                        >
                          {t('Upgrade to multi-level routing')}
                        </Button>
                      </div>
                      <div className='space-y-2'>
                        <div className='flex items-center justify-between gap-2'>
                          <span className='text-sm font-medium'>
                            {t('Routing rules')}
                          </span>
                          <Button
                            type='button'
                            size='sm'
                            variant='outline'
                            onClick={() =>
                              updateRow(index, {
                                routes: [
                                  ...row.routes,
                                  {
                                    id: crypto.randomUUID(),
                                    value: '',
                                    group: groupNames[0] || '',
                                  },
                                ],
                              })
                            }
                          >
                            <Plus className='mr-2 h-4 w-4' />
                            {t('Add routing rule')}
                          </Button>
                        </div>
                        {row.routes.map((route) => (
                          <div
                            key={route.id}
                            className='grid gap-2 rounded-md border p-3 md:grid-cols-[minmax(0,1fr)_minmax(14rem,0.8fr)_2.5rem] md:items-end'
                          >
                            <label className='space-y-1 text-sm'>
                              <span>{t('Parameter value')}</span>
                              <Input
                                value={route.value}
                                aria-invalid={
                                  !route.value.trim() ||
                                  values.filter(
                                    (item) => item === route.value.trim()
                                  ).length > 1
                                }
                                placeholder={t(
                                  'Enter a value, for example 720p'
                                )}
                                onChange={(event) =>
                                  updateRow(index, {
                                    routes: row.routes.map((item) =>
                                      item.id === route.id
                                        ? { ...item, value: event.target.value }
                                        : item
                                    ),
                                  })
                                }
                              />
                            </label>
                            <SmartGroupTargetEditor
                              group={route.group}
                              presence={route.presence}
                              groupNames={groupNames}
                              onChange={(group, presence) =>
                                updateRow(index, {
                                  routes: row.routes.map((item) =>
                                    item.id === route.id
                                      ? { ...item, group, presence }
                                      : item
                                  ),
                                })
                              }
                            />
                            <Button
                              type='button'
                              variant='ghost'
                              size='icon'
                              aria-label={t('Delete')}
                              onClick={() =>
                                updateRow(index, {
                                  routes: row.routes.filter(
                                    (item) => item.id !== route.id
                                  ),
                                })
                              }
                            >
                              <Trash2 className='h-4 w-4' />
                            </Button>
                          </div>
                        ))}
                        <p className='text-muted-foreground text-xs'>
                          {t(
                            'Unmatched or missing parameter values use the default pricing group.'
                          )}
                        </p>
                      </div>
                      <div className='grid gap-3 md:grid-cols-[minmax(12rem,1fr)_auto] md:items-end'>
                        <div>
                          <p className='mb-1 text-sm font-medium'>
                            {t('Default pricing group')}
                          </p>
                          <SmartGroupTargetEditor
                            group={row.default_group}
                            presence={row.default_presence}
                            groupNames={groupNames}
                            onChange={(defaultGroup, defaultPresence) =>
                              updateRow(index, {
                                default_group: defaultGroup,
                                default_presence: defaultPresence,
                              })
                            }
                          />
                        </div>
                        {canDelete && (
                          <Button
                            type='button'
                            variant='ghost'
                            size='icon'
                            aria-label={t('Delete')}
                            onClick={() => setDeleteTarget(row)}
                          >
                            <Trash2 className='h-4 w-4' />
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                  <RoutingPreview
                    name={row.name.trim()}
                    config={sourceValue}
                    savedName={canUndoUpgrade ? row.savedName : undefined}
                    disabled={badName || invalid}
                  />
                </div>
              )
            })}
            {mixedGroupChanges && (
              <p className='text-destructive text-sm'>
                {t(
                  'Save smart group renames or deletions separately from additions or copies to preserve API key bindings.'
                )}
              </p>
            )}
            {(duplicateNames.length > 0 ||
              rows.some(
                (row) =>
                  groupNames.includes(row.name.trim()) ||
                  ['auto', 'default'].includes(row.name.trim())
              )) && (
              <p className='text-destructive text-sm'>
                {t(
                  'Smart group names must be unique and cannot match a pricing group.'
                )}
              </p>
            )}
            {rows.some(
              (row) =>
                !row.tree &&
                (row.routes.some((route) => !route.value.trim()) ||
                  new Set(
                    row.routes
                      .map((route) => route.value.trim())
                      .filter(Boolean)
                  ).size !==
                    row.routes
                      .map((route) => route.value.trim())
                      .filter(Boolean).length)
            ) && (
              <p className='text-destructive text-sm'>
                {t(
                  'Routing parameter values must not be empty or duplicated within a smart group.'
                )}
              </p>
            )}
            {rows.some(
              (row) =>
                !row.tree &&
                (row.routes.some((route) =>
                  route.presence
                    ? !isValidParameterPath(route.presence.parameter) ||
                      !groupNames.includes(route.presence.present_group) ||
                      !groupNames.includes(route.presence.absent_group)
                    : !groupNames.includes(route.group)
                ) ||
                  (row.default_presence
                    ? !isValidParameterPath(row.default_presence.parameter) ||
                      !groupNames.includes(
                        row.default_presence.present_group
                      ) ||
                      !groupNames.includes(row.default_presence.absent_group)
                    : !groupNames.includes(row.default_group)))
            ) && (
              <p className='text-destructive text-sm'>
                {t(
                  'Every route and default must target an existing pricing group.'
                )}
              </p>
            )}
            {rows.some(
              (row) => row.tree && !validateRouting(row.tree, groupNames)
            ) && (
              <p className='text-destructive text-sm'>
                {t(
                  'Complete the highlighted routing fields. Use unique values per step and an existing pricing group on every ending branch.'
                )}
              </p>
            )}
          </CardContent>
        </Card>
      </fieldset>
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !persist.isPending) setDeleteTarget(null)
        }}
        title={t('Delete smart group')}
        desc={
          <>
            <p className='mb-2 font-medium'>{deleteTarget?.name}</p>
            <p>
              {t(
                'Delete this smart group? Existing API keys will no longer be able to use it.'
              )}
            </p>
          </>
        }
        destructive
        confirmText={t('Delete')}
        isLoading={persist.isPending}
        handleConfirm={confirmDelete}
      />
    </>
  )
}
