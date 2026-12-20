/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import {
  ChevronDown,
  ChevronRight,
  KeyRound,
  Link2,
  Layers3,
  Plus,
  X,
} from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { SmartGroupAssignmentBadge } from '@/components/smart-group-assignment-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useApiInfo } from '@/features/dashboard/hooks/use-status-data'
import type { ApiInfoItem } from '@/features/dashboard/types'
import { getUserGroups, type UserGroupInfo } from '@/lib/api'
import { getBgColorClass } from '@/lib/colors'
import { useAuthStore } from '@/stores/auth-store'

import { useApiKeys } from './api-keys-provider'
import { SmartGroupRoutingBadge } from './smart-group-routing-badge'

const route = getRouteApi('/_authenticated/keys/')
const GROUP_CATEGORY_COLLAPSE_KEY = 'keys.group-categories.collapsed.v1'

type GroupCategory = {
  id: number
  name: string
  order: number
  description: string
}

type CategorizedGroupInfo = UserGroupInfo & {
  category?: GroupCategory
}

type GroupSection = {
  id: string
  name: string
  description: string
  order: number
  groups: [string, CategorizedGroupInfo][]
}

function getSavedCollapsedCategories(userId: number): Record<string, boolean> {
  if (typeof window === 'undefined' || userId <= 0) return {}
  try {
    const saved = window.localStorage.getItem(
      `${GROUP_CATEGORY_COLLAPSE_KEY}:${userId}`
    )
    if (!saved) return {}
    const parsed: unknown = JSON.parse(saved)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return Object.fromEntries(
      Object.entries(parsed).filter(([, value]) => typeof value === 'boolean')
    )
  } catch {
    return {}
  }
}

function saveCollapsedCategories(
  userId: number,
  collapsed: Record<string, boolean>
) {
  if (typeof window === 'undefined' || userId <= 0) return
  try {
    window.localStorage.setItem(
      `${GROUP_CATEGORY_COLLAPSE_KEY}:${userId}`,
      JSON.stringify(collapsed)
    )
  } catch {
    // Browser storage may be unavailable in private or restricted contexts.
  }
}

function sortCategoryGroups(
  groups: [string, CategorizedGroupInfo][]
): [string, CategorizedGroupInfo][] {
  const typeOrder: Record<string, number> = {
    smart: 0,
    pricing: 1,
    auto: 2,
  }
  return [...groups].sort(([nameA, infoA], [nameB, infoB]) => {
    const difference =
      (typeOrder[infoA.type ?? 'pricing'] ?? 1) -
      (typeOrder[infoB.type ?? 'pricing'] ?? 1)
    return difference || nameA.localeCompare(nameB)
  })
}

function buildGroupSections(
  groups: Record<string, CategorizedGroupInfo>
): GroupSection[] {
  const eligible = Object.entries(groups).filter(
    ([, info]) => (info.models?.length ?? 0) > 0
  )
  const categorized = new Map<number, GroupSection>()
  const uncategorized: [string, CategorizedGroupInfo][] = []
  const auto: [string, CategorizedGroupInfo][] = []

  for (const entry of eligible) {
    const [name, info] = entry
    if (info.category) {
      let section = categorized.get(info.category.id)
      if (!section) {
        section = {
          id: String(info.category.id),
          name: info.category.name,
          description: info.category.description,
          order: info.category.order,
          groups: [],
        }
        categorized.set(info.category.id, section)
      }
      section.groups.push(entry)
    } else if (info.type === 'auto' || name === 'auto') {
      auto.push(entry)
    } else {
      uncategorized.push(entry)
    }
  }

  const sections = [...categorized.values()]
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
    .map((section) => ({
      ...section,
      groups: sortCategoryGroups(section.groups),
    }))
  if (uncategorized.length > 0) {
    sections.push({
      id: 'uncategorized',
      name: 'Uncategorized',
      description: '',
      order: Number.MAX_SAFE_INTEGER - 1,
      groups: sortCategoryGroups(uncategorized),
    })
  }
  if (auto.length > 0) {
    sections.push({
      id: 'auto',
      name: 'Auto',
      description: '',
      order: Number.MAX_SAFE_INTEGER,
      groups: sortCategoryGroups(auto),
    })
  }
  return sections
}

function QuickReferenceSection({
  title,
  icon,
  actions,
  children,
}: {
  title: string
  icon: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section className='min-w-0 space-y-1'>
      <div className='flex min-h-6 items-center justify-between gap-2'>
        <h2 className='text-muted-foreground flex min-w-0 items-center gap-1.5 text-xs font-semibold'>
          {icon}
          <span className='truncate'>{title}</span>
        </h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

function ApiAddressCard({ item }: { item: ApiInfoItem }) {
  const { t } = useTranslation()
  return (
    <article className='bg-background/70 flex h-9 min-w-0 items-center gap-2 rounded-md border px-2'>
      <span
        className={`size-1.5 shrink-0 rounded-full ${getBgColorClass(item.color)}`}
      />
      <span className='shrink-0 truncate font-mono text-[11px] font-semibold'>
        {item.route}
      </span>
      <span
        className='text-muted-foreground hidden max-w-28 shrink-0 truncate text-[10px] sm:block'
        title={item.description}
      >
        {item.description}
      </span>
      <a
        className='text-muted-foreground hover:text-foreground min-w-0 flex-1 truncate font-mono text-[10px] underline-offset-2 hover:underline'
        href={item.url}
        target='_blank'
        rel='noreferrer'
        title={item.url}
      >
        {item.url}
      </a>
      <CopyButton
        value={item.url}
        variant='ghost'
        size='sm'
        className='size-6 shrink-0 p-0'
        iconClassName='size-3.5'
        tooltip={t('Copy URL')}
        aria-label={t('Copy URL')}
      />
    </article>
  )
}

function GroupCategorySection(props: {
  section: GroupSection
  open: boolean
  selectedGroup?: string
  onOpenChange: (open: boolean) => void
  onSelect: (name: string) => void
  onCreate: (name: string) => void
}) {
  const { t } = useTranslation()
  let title = props.section.name
  if (props.section.id === 'uncategorized') {
    title = t('Uncategorized')
  } else if (props.section.id === 'auto') {
    title = t('Auto')
  }
  const selected = props.selectedGroup !== undefined

  return (
    <Collapsible open={props.open} onOpenChange={props.onOpenChange}>
      <section className='bg-muted/30 min-w-0 rounded-xl border border-border/60 p-1.5 shadow-sm'>
        <CollapsibleTrigger
          aria-label={
            props.open
              ? t('Collapse group category {{name}}', { name: title })
              : t('Expand group category {{name}}', { name: title })
          }
          disabled={selected}
          title={
            selected
              ? t('The selected group is shown in this category.')
              : undefined
          }
          className='focus-visible:ring-ring hover:border-border/70 hover:bg-background focus-visible:ring-2 group/category flex min-h-9 w-full items-center justify-between gap-3 rounded-lg border border-transparent bg-background/75 px-2.5 py-1.5 text-left shadow-xs transition-[background-color,border-color,box-shadow] focus-visible:outline-none hover:shadow-sm disabled:cursor-default disabled:opacity-100 disabled:hover:border-transparent disabled:hover:bg-background/75 disabled:hover:shadow-xs'
        >
          <span className='flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5'>
            <span
              role='heading'
              aria-level={3}
              className='text-foreground/85 text-xs font-semibold'
            >
              {title}
            </span>
            <span className='text-muted-foreground bg-muted/70 rounded-full px-1.5 py-0.5 text-[10px] leading-none'>
              {t('{{count}} groups', { count: props.section.groups.length })}
            </span>
            {props.section.description && (
              <span className='text-muted-foreground min-w-0 text-[10px] leading-4'>
                {props.section.description}
              </span>
            )}
          </span>
          <span className='text-muted-foreground group-hover/category:text-foreground group-focus-visible/category:text-foreground inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-muted/60 transition-colors'>
            {props.open ? (
              <ChevronDown className='size-4' aria-hidden='true' />
            ) : (
              <ChevronRight className='size-4' aria-hidden='true' />
            )}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className='px-0.5 pt-2 pb-0.5'>
            <div className='grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-5'>
              {props.section.groups.map(([name, info]) => (
                <UserGroupCard
                  key={name}
                  name={name}
                  info={info}
                  selected={props.selectedGroup === name}
                  onSelect={() => props.onSelect(name)}
                  onCreate={() => props.onCreate(name)}
                />
              ))}
            </div>
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}

function UserGroupCard({
  name,
  info,
  selected,
  onSelect,
  onCreate,
}: {
  name: string
  info: UserGroupInfo
  selected: boolean
  onSelect: () => void
  onCreate: () => void
}) {
  const { t } = useTranslation()
  const [modelsOpen, setModelsOpen] = useState(false)
  let groupBadge: ReactNode = null
  if (info.type === 'smart') {
    groupBadge = <SmartGroupRoutingBadge name={name} info={info} />
  } else if (name === 'auto') {
    groupBadge = (
      <Badge variant='outline' className='h-4 px-1 text-[9px]'>
        {t('Auto')}
      </Badge>
    )
  } else if (info.ratio !== undefined && info.ratio !== null) {
    groupBadge = (
      <Tooltip>
        <TooltipTrigger
          render={
            <span className='pointer-events-auto relative z-10 inline-flex cursor-help' />
          }
        >
          <Badge variant='outline' className='h-4 px-1 font-mono text-[9px]'>
            {info.ratio}x
          </Badge>
        </TooltipTrigger>
        <TooltipContent>
          {t('This is the billing multiplier for this pricing group.')}
        </TooltipContent>
      </Tooltip>
    )
  }
  return (
    <article
      className={`group bg-card hover:border-primary/35 hover:shadow-sm relative min-w-0 cursor-pointer rounded-lg border border-border/70 px-2.5 py-1.5 shadow-xs transition-[background-color,border-color,box-shadow] ${selected ? 'border-primary bg-primary/[0.04] ring-primary/20 ring-2 dark:bg-primary/10' : ''}`}
    >
      <button
        type='button'
        onClick={onSelect}
        className='focus-visible:ring-primary absolute inset-0 z-0 rounded-md focus-visible:ring-2 focus-visible:outline-none'
        title={name}
        aria-label={t('Filter API keys in {{group}}', { group: name })}
        aria-pressed={selected}
      />
      <div className='pointer-events-none relative z-[1]'>
        <div className='flex min-w-0 items-center justify-between gap-2'>
          <span
            className='text-muted-foreground min-w-0 truncate text-[11px] leading-4 font-semibold'
            title={name}
          >
            {name}
          </span>
          <span className='flex shrink-0 items-center gap-1'>
            {info.id && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span className='pointer-events-auto relative z-10 inline-flex cursor-help' />
                  }
                >
                  <Badge
                    variant='outline'
                    className='h-4 px-1 font-mono text-[9px]'
                  >
                    #{info.id}
                  </Badge>
                </TooltipTrigger>
                <TooltipContent className='max-w-xs whitespace-normal'>
                  {t(
                    'Use this group ID as group_id in the API to create an API key for this group.'
                  )}
                </TooltipContent>
              </Tooltip>
            )}
            {groupBadge}
          </span>
        </div>
        <div className='mt-0.5 flex min-w-0 items-center gap-1'>
          {info.smart_group_assigned && <SmartGroupAssignmentBadge />}
          {info.desc && (
            <p
              className='text-muted-foreground truncate text-[10px] leading-3'
              title={info.desc}
            >
              {info.desc}
            </p>
          )}
          {!info.desc && !info.smart_group_assigned && (
            <p className='text-muted-foreground truncate text-[10px] leading-3'>
              {name}
            </p>
          )}
        </div>
        <div className='mt-0.5 flex min-w-0 items-center justify-between gap-1'>
          <div
            className='text-muted-foreground flex min-w-0 items-center gap-1 truncate text-[9px] leading-3'
            title={info.models?.join(', ')}
          >
            <Trans
              i18nKey='{{count}} API key(s)'
              values={{ count: info.key_count ?? 0 }}
              components={{
                count: (
                  <button
                    type='button'
                    className='focus-visible:ring-primary pointer-events-auto relative z-10 font-semibold text-blue-600 underline underline-offset-2 hover:text-blue-700 focus-visible:rounded-sm focus-visible:ring-2 focus-visible:outline-none dark:text-blue-400 dark:hover:text-blue-300'
                    onClick={onSelect}
                    aria-label={t('Filter API keys in {{group}}', {
                      group: name,
                    })}
                    aria-pressed={selected}
                  />
                ),
              }}
            />
            <span className='shrink-0'>|</span>
            <Trans
              i18nKey='{{count}} supported models'
              values={{ count: info.models?.length ?? 0 }}
              components={{
                count: (
                  <button
                    type='button'
                    className='focus-visible:ring-primary pointer-events-auto relative z-10 font-semibold text-blue-600 underline underline-offset-2 hover:text-blue-700 focus-visible:rounded-sm focus-visible:ring-2 focus-visible:outline-none dark:text-blue-400 dark:hover:text-blue-300'
                    onClick={() => setModelsOpen(true)}
                    aria-label={t('Show models in {{group}}', { group: name })}
                    aria-haspopup='dialog'
                  />
                ),
              }}
            />
            {info.models && info.models.length > 0 && (
              <span className='min-w-0 truncate'>
                {info.models.slice(0, 2).join(', ')}
                {info.models.length > 2 ? ` +${info.models.length - 2}` : ''}
              </span>
            )}
            {info.type === 'smart' && (
              <span className='ml-1 shrink-0'>
                {t('Across routing targets')}
              </span>
            )}
          </div>
          <Button
            type='button'
            variant='outline'
            size='xs'
            className='pointer-events-auto relative z-10 h-4 shrink-0 gap-0.5 px-1 text-[9px] leading-3'
            onClick={onCreate}
          >
            <Plus className='size-3' />
            {t('Create key')}
          </Button>
        </div>
      </div>
      <Dialog open={modelsOpen} onOpenChange={setModelsOpen}>
        <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-xl'>
          <DialogHeader>
            <DialogTitle>
              {t('Models in {{group}}', { group: name })}
            </DialogTitle>
            {info.type === 'smart' && (
              <DialogDescription>
                {t('Across routing targets')}
              </DialogDescription>
            )}
          </DialogHeader>
          {info.models?.length ? (
            <div className='max-h-[60vh] min-w-0 overflow-auto rounded-md border'>
              <table className='w-full table-fixed text-left text-xs'>
                <thead className='bg-muted'>
                  <tr>
                    <th scope='col' className='px-3 py-2 font-medium'>
                      {t('Model name')}
                    </th>
                    <th scope='col' className='w-2/5 px-3 py-2 font-medium'>
                      {t('Resolution')}
                    </th>
                  </tr>
                </thead>
                <tbody className='divide-y'>
                  {info.models.map((modelName) => (
                    <tr key={modelName} className='even:bg-muted/30'>
                      <th
                        scope='row'
                        className='px-3 py-2 align-top font-mono font-normal break-all'
                      >
                        {modelName}
                      </th>
                      <td className='text-muted-foreground px-3 py-2 align-top'>
                        {info.model_resolutions?.[modelName]
                          ?.map((resolution) =>
                            resolution === '4k' ? '4K' : resolution
                          )
                          .join(' / ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className='text-muted-foreground text-sm'>
              {t('No available models')}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </article>
  )
}

export function ApiKeysQuickReference() {
  const { t } = useTranslation()
  const userId = useAuthStore((state) => state.auth.user?.id ?? 0)
  const [apiKeyHelpOpen, setApiKeyHelpOpen] = useState(false)
  const [collapsedCategories, setCollapsedCategories] = useState<
    Record<string, boolean>
  >(() => getSavedCollapsedCategories(userId))
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const { openCreateForGroup, refreshTrigger } = useApiKeys()
  const { items: apiInfo, loading: apiInfoLoading } = useApiInfo()
  const { data: groupsResponse, isLoading: groupsLoading } = useQuery({
    queryKey: ['user-groups', refreshTrigger],
    queryFn: getUserGroups,
    staleTime: 5 * 60 * 1000,
  })
  const groups = (groupsResponse?.data || {}) as Record<
    string,
    CategorizedGroupInfo
  >
  const groupSections = buildGroupSections(groups)
  const groupCount = groupSections.reduce(
    (total, section) => total + section.groups.length,
    0
  )
  const selectedSectionId = groupSections.find((section) =>
    section.groups.some(([name]) => name === search.group)
  )?.id
  useEffect(() => {
    setCollapsedCategories(getSavedCollapsedCategories(userId))
  }, [userId])
  useEffect(() => {
    if (!selectedSectionId || !collapsedCategories[selectedSectionId]) return
    setCollapsedCategories((current) => {
      const next = { ...current, [selectedSectionId]: false }
      saveCollapsedCategories(userId, next)
      return next
    })
  }, [collapsedCategories, selectedSectionId, userId])
  const createKeyExample = `curl -X POST 'https://your-domain/api/token/by-group-id' \\
  -H 'Authorization: Bearer <USER_ACCESS_TOKEN>' \\
  -H 'New-Api-User: <USER_ID>' \\
  -H 'Content-Type: application/json' \\
  -d '{"group_id":"1175","name":"client key"}'`
  const groupSkeletons = ['group-1', 'group-2', 'group-3', 'group-4', 'group-5']
  let groupContent: ReactNode
  if (groupsLoading) {
    groupContent = (
      <div className='grid grid-cols-2 gap-1 sm:grid-cols-3 xl:grid-cols-5'>
        {groupSkeletons.map((key) => (
          <Skeleton key={key} className='h-12 rounded-md' />
        ))}
      </div>
    )
  } else if (groupCount > 0) {
    groupContent = (
      <div className='space-y-1.5'>
        {groupSections.map((section) => {
          const selectedGroup = section.groups.find(
            ([name]) => name === search.group
          )?.[0]
          return (
            <GroupCategorySection
              key={section.id}
              section={section}
              open={
                !collapsedCategories[section.id] || selectedGroup !== undefined
              }
              selectedGroup={selectedGroup}
              onOpenChange={(nextOpen) => {
                const next = {
                  ...collapsedCategories,
                  [section.id]: !nextOpen,
                }
                setCollapsedCategories(next)
                saveCollapsedCategories(userId, next)
              }}
              onSelect={(name) =>
                navigate({
                  search: (prev) => ({
                    ...prev,
                    group: search.group === name ? undefined : name,
                    page: undefined,
                  }),
                })
              }
              onCreate={(name) => {
                navigate({
                  search: (prev) => ({ ...prev, group: name, page: undefined }),
                })
                openCreateForGroup(name)
              }}
            />
          )
        })}
      </div>
    )
  } else {
    groupContent = (
      <p className='text-muted-foreground text-xs'>
        {t('No selectable groups.')}
      </p>
    )
  }

  if (!apiInfoLoading && !groupsLoading && !apiInfo.length && !groupCount) {
    return null
  }

  return (
    <div className='mb-2 space-y-1.5'>
      {apiInfo.length > 0 && (
        <QuickReferenceSection
          title={t('API Addresses')}
          icon={<Link2 className='size-3.5' />}
        >
          <div className='grid grid-cols-1 gap-1 sm:grid-cols-2 xl:grid-cols-3'>
            {apiInfo.map((item) => (
              <ApiAddressCard key={`${item.route}-${item.url}`} item={item} />
            ))}
          </div>
        </QuickReferenceSection>
      )}

      <QuickReferenceSection
        title={`${t('Selectable groups')} (${groupCount})`}
        icon={<Layers3 className='size-3.5' />}
        actions={
          <Button
            type='button'
            variant='outline'
            size='sm'
            className='h-7 shrink-0 gap-1.5 px-2 text-xs'
            onClick={() => setApiKeyHelpOpen(true)}
          >
            <KeyRound />
            {t('API Create Key')}
          </Button>
        }
      >
        {groupContent}
        {search.group && (
          <div className='bg-muted/40 mt-2 flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5'>
            <span className='text-muted-foreground min-w-0 truncate text-xs'>
              {t('Showing API keys in {{group}}', { group: search.group })}
            </span>
            <Button
              type='button'
              variant='ghost'
              size='xs'
              className='h-6 shrink-0 gap-1 px-1.5 text-xs'
              onClick={() =>
                navigate({
                  search: (prev) => ({
                    ...prev,
                    group: undefined,
                    page: undefined,
                  }),
                })
              }
            >
              <X />
              {t('Clear')}
            </Button>
          </div>
        )}
      </QuickReferenceSection>
      <Dialog open={apiKeyHelpOpen} onOpenChange={setApiKeyHelpOpen}>
        <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-2xl'>
          <DialogHeader>
            <DialogTitle>{t('Create an API key by group ID')}</DialogTitle>
            <DialogDescription>
              {t(
                'Create a key for a group available to your account. Use its 4-digit ID instead of its name; renaming the group or changing its ratio does not change the ID.'
              )}
            </DialogDescription>
          </DialogHeader>
          <div className='space-y-3'>
            <div className='space-y-1'>
              <h3 className='text-xs font-semibold'>{t('Endpoint')}</h3>
              <pre className='bg-muted overflow-x-auto rounded-md p-2.5 font-mono text-xs'>
                POST /api/token/by-group-id
              </pre>
            </div>
            <div className='space-y-1'>
              <h3 className='text-xs font-semibold'>{t('Authentication')}</h3>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'Send your system Access Token as a Bearer token and your account ID in the New-Api-User header.'
                )}
              </p>
            </div>
            <div className='space-y-1'>
              <div className='flex items-center justify-between gap-2'>
                <h3 className='text-xs font-semibold'>
                  {t('Request example')}
                </h3>
                <CopyButton
                  value={createKeyExample}
                  size='sm'
                  variant='ghost'
                  tooltip={t('Copy example')}
                  aria-label={t('Copy example')}
                />
              </div>
              <pre className='bg-muted overflow-x-auto rounded-md p-3 font-mono text-[11px] leading-relaxed'>
                {createKeyExample}
              </pre>
            </div>
            <div className='space-y-1'>
              <h3 className='text-xs font-semibold'>
                {t('Request and response')}
              </h3>
              <p className='text-muted-foreground text-xs'>
                {t(
                  'group_id is the 4-digit ID shown on each group card. name is optional. The response data includes the new key, key ID, group ID, and current group name.'
                )}
              </p>
              <p className='text-destructive text-xs'>
                {t('The full key is returned only once. Store it securely.')}
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
