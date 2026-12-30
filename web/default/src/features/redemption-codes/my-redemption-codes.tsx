import { useQuery } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { Copy, Gift, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatQuota } from '@/lib/format'

import { getMyAssignedRedemptions } from './api'
import { REDEMPTION_STATUS } from './constants'
import { isRedemptionExpired } from './lib'
import type { Redemption } from './types'

function getStatus(redemption: Redemption, t: TFunction) {
  if (redemption.status === REDEMPTION_STATUS.USED) {
    return { label: t('Redeemed'), className: 'bg-blue-500/10 text-blue-700 dark:text-blue-300' }
  }
  if (isRedemptionExpired(redemption.expired_time, redemption.status)) {
    return { label: t('Expired'), className: 'bg-red-500/10 text-red-700 dark:text-red-300' }
  }
  if (redemption.status === REDEMPTION_STATUS.DISABLED) {
    return { label: t('Disabled'), className: 'bg-muted text-muted-foreground' }
  }
  return { label: t('Available'), className: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' }
}

function RedemptionCard(props: {
  redemption: Redemption
  t: TFunction
  language: string
}) {
  const redemption = props.redemption
  const status = getStatus(redemption, props.t)
  const canShare =
    redemption.status === REDEMPTION_STATUS.ENABLED &&
    !isRedemptionExpired(redemption.expired_time, redemption.status)

  const date = (timestamp: number) =>
    timestamp > 0
      ? new Date(timestamp * 1000).toLocaleString(props.language, {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : props.t('Not configured')

  const copy = async (full: boolean) => {
    const lines = [
      props.t('🎁 Redemption code'),
      `${props.t('Name')}: ${redemption.name}`,
      `${props.t('Organization')}: ${redemption.organization_name || props.t('Default')}`,
      `${props.t('Code')}: ${redemption.key}`,
      `${props.t('Quota')}: ${formatQuota(redemption.quota)}`,
      `${props.t('Redeem by')}: ${date(redemption.expired_time)}`,
      `${props.t('Valid days after redemption')}: ${props.t('{{days}} days', { days: redemption.valid_days })}`,
    ]
    if (full) {
      lines.push(
        '',
        props.t('How to redeem:'),
        props.t('1. Sign in to your NewToken account.'),
        `${props.t('2. Open the wallet page:')} ${window.location.origin}/wallet`,
        props.t('3. Enter the code on the wallet page and redeem it.'),
        '',
        props.t('This code can be redeemed once by anyone who has it. Redeem it before the deadline. Credit validity starts after redemption.'),
      )
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      toast.success(full ? props.t('Redemption details copied') : props.t('Code copied'))
    } catch {
      toast.error(props.t('Unable to copy to clipboard'))
    }
  }

  return (
    <article className='bg-card rounded-xl border p-4 shadow-sm'>
      <div className='flex flex-wrap items-start justify-between gap-3'>
        <div className='min-w-0'>
          <div className='flex items-center gap-2'>
            <Gift className='text-primary size-4 shrink-0' />
            <h2 className='truncate font-semibold'>{redemption.name}</h2>
            <span className={`rounded-full px-2 py-0.5 text-xs ${status.className}`}>
              {status.label}
            </span>
          </div>
          <p className='text-muted-foreground mt-1 text-sm'>
            {redemption.organization_name || props.t('Default')} · {props.t('ID {{id}}', { id: redemption.id })}
          </p>
        </div>
        <div className='text-right'>
          <div className='text-lg font-semibold tabular-nums'>{formatQuota(redemption.quota)}</div>
          <div className='text-muted-foreground text-xs'>{props.t('Quota')}</div>
        </div>
      </div>

      <div className='mt-4 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4'>
        <div className='min-w-0'>
          <div className='text-muted-foreground text-xs'>{props.t('Code')}</div>
          <div className='mt-1 flex items-center gap-2'>
            <code className='min-w-0 truncate text-xs'>{redemption.key}</code>
            <Button variant='ghost' size='icon-sm' onClick={() => void copy(false)} aria-label={props.t('Copy code')}>
              <Copy className='size-3.5' />
            </Button>
          </div>
        </div>
        <div>
          <div className='text-muted-foreground text-xs'>{props.t('Created')}</div>
          <div className='mt-1'>{date(redemption.created_time)}</div>
        </div>
        <div>
          <div className='text-muted-foreground text-xs'>{props.t('Redeem by')}</div>
          <div className='mt-1'>{date(redemption.expired_time)}</div>
        </div>
        <div>
          <div className='text-muted-foreground text-xs'>{props.t('Valid days after redemption')}</div>
          <div className='mt-1'>{props.t('{{days}} days', { days: redemption.valid_days })}</div>
        </div>
      </div>

      {redemption.used_user_id > 0 && (
        <div className='text-muted-foreground mt-3 text-sm'>
          {props.t('Redeemed by')}: {redemption.used_display_name || redemption.used_username || props.t('User {{id}}', { id: redemption.used_user_id })}
          {redemption.redeemed_time > 0 && ` · ${date(redemption.redeemed_time)}`}
        </div>
      )}

      {canShare && (
        <div className='mt-4 flex justify-end border-t pt-3'>
          <Button size='sm' onClick={() => void copy(true)}>
            <Copy className='mr-2 size-4' />
            {props.t('Copy sharing information')}
          </Button>
        </div>
      )}
    </article>
  )
}

export function MyRedemptionCodes() {
  const { t, i18n } = useTranslation()
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['my-assigned-redemption-codes', keyword, status, page],
    queryFn: () =>
      getMyAssignedRedemptions({
        keyword: keyword.trim() || undefined,
        status: status || undefined,
        p: page,
        page_size: 20,
      }),
  })
  const items = query.data?.data?.items ?? []
  const total = query.data?.data?.total ?? 0

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('My redemption codes')}</SectionPageLayout.Title>
      <SectionPageLayout.Content>
        <div className='flex h-full flex-col gap-4 overflow-auto p-1'>
          <p className='text-muted-foreground text-sm'>
            {t('View and share redemption codes assigned to you. Anyone with a valid code can redeem it.')}
          </p>
          <div className='flex flex-col gap-2 sm:flex-row'>
            <div className='relative min-w-0 flex-1'>
              <Search className='text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2' />
              <Input
                value={keyword}
                onChange={(event) => {
                  setKeyword(event.target.value)
                  setPage(1)
                }}
                className='pl-9'
                placeholder={t('Search by name, ID, or code')}
              />
            </div>
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value)
                setPage(1)
              }}
              className='border-input bg-background h-9 rounded-md border px-3 text-sm'
              aria-label={t('Filter by status')}
            >
              <option value=''>{t('All statuses')}</option>
              <option value='1'>{t('Available')}</option>
              <option value='3'>{t('Redeemed')}</option>
              <option value='2'>{t('Disabled')}</option>
              <option value='expired'>{t('Expired')}</option>
            </select>
          </div>

          {query.isLoading && (
            <div className='text-muted-foreground py-12 text-center'>{t('Loading...')}</div>
          )}
          {!query.isLoading && query.isError && (
            <div className='text-muted-foreground py-12 text-center'>
              <p>{t('Failed to load redemption codes')}</p>
              <Button variant='outline' size='sm' className='mt-3' onClick={() => void query.refetch()}>
                {t('Retry')}
              </Button>
            </div>
          )}
          {!query.isLoading && !query.isError && items.length > 0 && (
            <div className='grid gap-3'>
              {items.map((redemption) => (
                <RedemptionCard key={redemption.id} redemption={redemption} t={t} language={i18n.language} />
              ))}
            </div>
          )}
          {!query.isLoading && !query.isError && items.length === 0 && (
            <div className='bg-muted/30 text-muted-foreground rounded-xl border border-dashed py-12 text-center text-sm'>
              {t('No redemption codes have been assigned to you.')}
            </div>
          )}

          {total > 20 && (
            <div className='flex items-center justify-between border-t pt-3 text-sm'>
              <span className='text-muted-foreground'>{t('{{count}} codes', { count: total })}</span>
              <div className='flex gap-2'>
                <Button variant='outline' size='sm' disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                  {t('Previous')}
                </Button>
                <Button variant='outline' size='sm' disabled={page * 20 >= total} onClick={() => setPage((value) => value + 1)}>
                  {t('Next')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
