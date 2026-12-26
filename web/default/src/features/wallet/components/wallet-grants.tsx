import { useQuery } from '@tanstack/react-query'
import { Gift } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { formatQuota } from '@/lib/user-display-format'

interface Grant {
  id: number
  name: string
  quota: number
  consumed_quota: number
  expired_quota: number
  expires_at: number
  redeemed_at: number
  settled_at: number
  status: string
}

function remaining(g: Grant) {
  return g.quota - g.consumed_quota - g.expired_quota
}

function GrantStatus({ grant, now }: { grant: Grant; now: number }) {
  const { t } = useTranslation()
  if (grant.status === 'waived') {
    return <span className='text-muted-foreground'>{t('Recovery waived')}</span>
  }
  if (grant.status === 'review') {
    return <span className='text-amber-600'>{t('Pending review')}</span>
  }
  if (grant.expired_quota) {
    return (
      <span className='text-muted-foreground'>
        {t('Reclaimed {{amount}}', {
          amount: formatQuota(grant.expired_quota),
        })}
      </span>
    )
  }
  if (!remaining(grant)) {
    return <span className='text-blue-600'>{t('Fully used')}</span>
  }
  if (grant.expires_at <= now) {
    return <span className='text-amber-600'>{t('Awaiting settlement')}</span>
  }
  if (grant.expires_at - now <= 3 * 86400) {
    return <span className='text-orange-600'>{t('Expiring soon')}</span>
  }
  return <span className='text-emerald-600'>{t('Active')}</span>
}

export function WalletGrants({ userID }: { userID: number }) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const { data, isError, refetch } = useQuery({
    queryKey: ['wallet-grants', userID],
    queryFn: async () => {
      const r = await api.get<{
        success: boolean
        data: { grants: Grant[]; as_of: number }
      }>('/api/user/redemption-grants')
      if (!r.data.success) {
        throw new Error(t('Unable to load redemption history'))
      }
      return r.data.data
    },
    refetchInterval: open ? 30000 : false,
  })
  if (isError && !data) {
    return (
      <Button variant='ghost' onClick={() => void refetch()}>
        {t('Unable to load redemption history')} · {t('Retry')}
      </Button>
    )
  }
  if (!data?.grants.length) return null
  const date = (ts: number) =>
    new Date(ts * 1000).toLocaleString(i18n.language, {
      dateStyle: 'short',
      timeStyle: 'short',
    })
  const pending = data.grants.filter(
    (g) => ['active', 'review'].includes(g.status) && remaining(g) > 0
  )
  const next = pending[0]
  const total = pending.reduce((sum, g) => sum + remaining(g), 0)
  return (
    <>
      <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-xs'>
        {next && (
          <>
            <Gift className='size-4 text-amber-600' />
            <span className='font-medium'>
              {t('Voucher credit included in balance')}: {formatQuota(total)}
            </span>
            <span className='text-muted-foreground'>
              {formatQuota(remaining(next))} ·{' '}
              {t('Use by {{date}}', { date: date(next.expires_at) })}
            </span>
            {next.expires_at <= data.as_of && (
              <GrantStatus grant={next} now={data.as_of} />
            )}
          </>
        )}
        <Button
          size='sm'
          variant='link'
          className='ml-auto h-6 px-0 text-xs'
          onClick={() => {
            setOpen(true)
            void refetch()
          }}
        >
          {t('Redemption history')}
        </Button>
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('Redemption history')}
        contentHeight='auto'
        contentClassName='sm:max-w-4xl'
        description={t(
          'Unused credit may be reclaimed after expiry. Earliest expiry is used first.'
        )}
      >
        <div className='max-h-[60vh] overflow-auto'>
          <table className='w-full text-left text-sm whitespace-nowrap tabular-nums'>
            <thead className='bg-muted sticky top-0 text-xs'>
              <tr className='[&>th]:p-2'>
                <th>{t('Voucher')}</th>
                <th>{t('Amount')}</th>
                <th>{t('Applied credit')}</th>
                <th>{t('Remaining')}</th>
                <th>{t('Credit expiry')}</th>
                <th>{t('Status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.grants.map((g) => (
                <tr key={g.id} className='border-b [&>td]:p-2'>
                  <td>
                    {g.name}
                    <div className='text-muted-foreground text-xs'>
                      {date(g.redeemed_at)}
                    </div>
                  </td>
                  <td>{formatQuota(g.quota)}</td>
                  <td>{formatQuota(g.consumed_quota)}</td>
                  <td>{formatQuota(remaining(g))}</td>
                  <td>{date(g.expires_at)}</td>
                  <td>
                    <GrantStatus grant={g} now={data.as_of} />
                    {g.settled_at > 0 && (
                      <div className='text-muted-foreground text-xs'>
                        {date(g.settled_at)}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className='text-muted-foreground mt-2 text-xs'>
          {t('Provisional amounts include pending charges. Updated {{date}}', {
            date: date(data.as_of),
          })}
        </p>
      </Dialog>
    </>
  )
}
