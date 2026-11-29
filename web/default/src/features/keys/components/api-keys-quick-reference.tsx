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
import { Link2, Layers3 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { useApiInfo } from '@/features/dashboard/hooks/use-status-data'
import { getBgColorClass } from '@/lib/colors'
import type { ApiInfoItem } from '@/features/dashboard/types'
import { getUserGroups } from '@/lib/api'

type UserGroupInfo = {
  desc?: string
  ratio?: number | string
  type?: 'smart' | 'pricing'
}

function QuickReferenceSection({
  title,
  icon,
  children,
}: {
  title: string
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <section className='min-w-0 space-y-2'>
      <h2 className='text-muted-foreground flex items-center gap-1.5 text-xs font-semibold'>
        {icon}
        {title}
      </h2>
      {children}
    </section>
  )
}

function ApiAddressCard({ item }: { item: ApiInfoItem }) {
  const { t } = useTranslation()
  return (
    <article className='bg-background/70 min-w-0 rounded-md border px-2.5 py-2'>
      <div className='flex min-w-0 items-start justify-between gap-2'>
        <div className='min-w-0'>
          <div className='flex min-w-0 items-center gap-1.5'>
            <span
              className={`size-1.5 shrink-0 rounded-full ${getBgColorClass(item.color)}`}
            />
            <span className='truncate font-mono text-xs font-semibold'>
              {item.route}
            </span>
          </div>
          <p className='text-muted-foreground mt-1 line-clamp-1 text-[11px]'>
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

function UserGroupCard({
  name,
  info,
}: {
  name: string
  info: UserGroupInfo
}) {
  const { t } = useTranslation()
  const isSmart = info.type === 'smart'
  const isAutomatic = name === 'auto'
  return (
    <article className='bg-background/70 min-w-0 rounded-md border px-2.5 py-2'>
      <div className='flex min-w-0 items-center justify-between gap-2'>
        <span className='truncate text-xs font-semibold' title={name}>
          {name}
        </span>
        {isSmart ? (
          <Badge variant='secondary' className='h-5 shrink-0 px-1.5 text-[10px]'>
            {t('Smart group')}
          </Badge>
        ) : isAutomatic ? (
          <Badge variant='outline' className='h-5 shrink-0 px-1.5 text-[10px]'>
            {t('Auto')}
          </Badge>
        ) : info.ratio !== undefined && info.ratio !== null ? (
          <Badge variant='outline' className='h-5 shrink-0 px-1.5 font-mono text-[10px]'>
            {info.ratio}x
          </Badge>
        ) : null}
      </div>
      <div className='text-muted-foreground mt-1 flex min-w-0 gap-1 text-[10px]'>
        <span className='shrink-0'>{t('Group identifier')}:</span>
        <span className='truncate font-mono' title={name}>{name}</span>
      </div>
      <p className='text-muted-foreground mt-1 line-clamp-1 text-[11px]' title={info.desc || name}>
        {info.desc || name}
      </p>
    </article>
  )
}

export function ApiKeysQuickReference() {
  const { t } = useTranslation()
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
      >
        {groupsLoading ? (
          <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5'>
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className='h-[4.5rem] rounded-md' />
            ))}
          </div>
        ) : groupEntries.length ? (
          <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5'>
            {groupEntries.map(([name, info]) => (
              <UserGroupCard key={name} name={name} info={info} />
            ))}
          </div>
        ) : (
          <p className='text-muted-foreground text-xs'>{t('No selectable groups.')}</p>
        )}
      </QuickReferenceSection>
    </div>
  )
}
