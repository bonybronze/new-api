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
import { KeyRound, Link2, Layers3 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { SmartGroupAssignmentBadge } from '@/components/smart-group-assignment-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useApiInfo } from '@/features/dashboard/hooks/use-status-data'
import type { ApiInfoItem } from '@/features/dashboard/types'
import { getUserGroups } from '@/lib/api'
import { getBgColorClass } from '@/lib/colors'

type UserGroupInfo = {
  smart_group_assigned?: boolean
  id?: string
  desc?: string
  ratio?: number | string
  type?: 'smart' | 'pricing' | 'auto'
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
    <section className='min-w-0 space-y-2'>
      <div className='flex min-h-7 items-center justify-between gap-2'>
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
    <article className='bg-background/70 min-w-0 rounded-md border px-2.5 py-2'>
      <div className='flex min-w-0 items-center justify-between gap-2'>
        <div className='flex min-w-0 items-center gap-1.5'>
          <span
            className={`size-1.5 shrink-0 rounded-full ${getBgColorClass(item.color)}`}
          />
          <span className='truncate font-mono text-xs font-semibold'>
            {item.route}
          </span>
          <p
            className='text-muted-foreground min-w-0 truncate text-[11px]'
            title={item.description}
          >
            {item.description}
          </p>
        </div>
        <CopyButton
          value={item.url}
          variant='ghost'
          size='sm'
          className='size-7 shrink-0 p-0'
          iconClassName='size-3.5'
          tooltip={t('Copy URL')}
          aria-label={t('Copy URL')}
        />
      </div>
      <a
        className='text-muted-foreground hover:text-foreground mt-1 block truncate font-mono text-[11px] underline-offset-2 hover:underline'
        href={item.url}
        target='_blank'
        rel='noreferrer'
        title={item.url}
      >
        {item.url}
      </a>
    </article>
  )
}

function UserGroupCard({ name, info }: { name: string; info: UserGroupInfo }) {
  const { t } = useTranslation()
  let groupBadge: ReactNode = null
  if (info.type === 'smart') {
    groupBadge = (
      <Badge variant='secondary' className='h-5 px-1.5 text-[10px]'>
        {t('Smart group')}
      </Badge>
    )
  } else if (name === 'auto') {
    groupBadge = (
      <Badge variant='outline' className='h-5 px-1.5 text-[10px]'>
        {t('Auto')}
      </Badge>
    )
  } else if (info.ratio !== undefined && info.ratio !== null) {
    groupBadge = (
      <Badge variant='outline' className='h-5 px-1.5 font-mono text-[10px]'>
        {info.ratio}x
      </Badge>
    )
  }
  return (
    <article className='bg-background/70 min-w-0 rounded-md border px-2.5 py-2'>
      <div className='flex min-w-0 items-center justify-between gap-2'>
        <span className='truncate text-xs font-semibold' title={name}>
          {name}
        </span>
        <span className='flex shrink-0 items-center gap-1'>
          {info.id && (
            <Badge
              variant='outline'
              className='h-5 px-1.5 font-mono text-[10px]'
            >
              #{info.id}
            </Badge>
          )}
          {groupBadge}
        </span>
      </div>
      <div className='mt-1 flex min-w-0 items-center gap-1.5'>
        {info.smart_group_assigned && <SmartGroupAssignmentBadge />}
        {info.desc && (
          <p
            className='text-muted-foreground truncate text-[11px]'
            title={info.desc}
          >
            {info.desc}
          </p>
        )}
        {!info.desc && !info.smart_group_assigned && (
          <p className='text-muted-foreground truncate text-[11px]'>{name}</p>
        )}
      </div>
    </article>
  )
}

export function ApiKeysQuickReference() {
  const { t } = useTranslation()
  const [apiKeyHelpOpen, setApiKeyHelpOpen] = useState(false)
  const { items: apiInfo, loading: apiInfoLoading } = useApiInfo()
  const { data: groupsResponse, isLoading: groupsLoading } = useQuery({
    queryKey: ['user-groups'],
    queryFn: getUserGroups,
    staleTime: 5 * 60 * 1000,
  })
  const groups = (groupsResponse?.data || {}) as Record<string, UserGroupInfo>
  const groupEntries = Object.entries(groups).sort(
    ([nameA, infoA], [nameB, infoB]) => {
      if (infoA.type === 'smart' && infoB.type !== 'smart') return -1
      if (infoA.type !== 'smart' && infoB.type === 'smart') return 1
      return nameA.localeCompare(nameB)
    }
  )
  const createKeyExample = `curl -X POST 'https://your-domain/api/token/by-group-id' \\
  -H 'Authorization: Bearer <USER_ACCESS_TOKEN>' \\
  -H 'New-Api-User: <USER_ID>' \\
  -H 'Content-Type: application/json' \\
  -d '{"group_id":"1175","name":"client key"}'`
  const groupSkeletons = ['group-1', 'group-2', 'group-3', 'group-4', 'group-5']
  let groupContent: ReactNode
  if (groupsLoading) {
    groupContent = (
      <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5'>
        {groupSkeletons.map((key) => (
          <Skeleton key={key} className='h-[4.5rem] rounded-md' />
        ))}
      </div>
    )
  } else if (groupEntries.length) {
    groupContent = (
      <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5'>
        {groupEntries.map(([name, info]) => (
          <UserGroupCard key={name} name={name} info={info} />
        ))}
      </div>
    )
  } else {
    groupContent = (
      <p className='text-muted-foreground text-xs'>
        {t('No selectable groups.')}
      </p>
    )
  }

  if (
    !apiInfoLoading &&
    !groupsLoading &&
    !apiInfo.length &&
    !groupEntries.length
  ) {
    return null
  }

  return (
    <div className='mb-4 space-y-3'>
      {apiInfo.length > 0 && (
        <QuickReferenceSection
          title={t('API Addresses')}
          icon={<Link2 className='size-3.5' />}
        >
          <div className='grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3'>
            {apiInfo.map((item) => (
              <ApiAddressCard key={`${item.route}-${item.url}`} item={item} />
            ))}
          </div>
        </QuickReferenceSection>
      )}

      <QuickReferenceSection
        title={`${t('Selectable groups')} (${groupEntries.length})`}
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
