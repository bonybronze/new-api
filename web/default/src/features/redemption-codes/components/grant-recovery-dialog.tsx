import { useQuery, useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { formatQuota } from '@/lib/format'

import type { ApiResponse } from '../types'
import { useRedemptions } from './redemptions-provider'

interface Recovery {
  enabled: boolean
  preview: { id: number; user_id: number; amount: number; action: string }[]
}

export function GrantRecoveryDialog() {
  const { t } = useTranslation()
  const { triggerRefresh } = useRedemptions()
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState('7')
  const [deadline, setDeadline] = useState('')
  const { data, refetch, isError, isFetching } = useQuery({
    queryKey: ['redemption-recovery'],
    enabled: open,
    queryFn: async () => {
      const r = await api.get<ApiResponse<Recovery>>('/api/redemption/recovery')
      if (!r.data.success || !r.data.data) throw new Error(r.data.message)
      return r.data.data
    },
  })
  const change = useMutation({
    mutationFn: async (action: string) => {
      if (action.startsWith('resolve:')) {
        const [, id, operation] = action.split(':')
        const response = await api.post<ApiResponse>(
          `/api/redemption/grants/${id}/resolve`,
          { action: operation }
        )
        if (!response.data.success) throw new Error(response.data.message)
        return response.data.data
      }
      const payload =
        action === 'legacy'
          ? {
              valid_days: Number(days),
              expired_time: Math.floor(new Date(deadline).getTime() / 1000),
            }
          : { enabled: !data?.enabled }
      const r = await api.put<ApiResponse<number>>(
        `/api/redemption/${action}`,
        payload
      )
      if (!r.data.success) throw new Error(r.data.message)
      return r.data.data
    },
    onError: (e) => toast.error(e.message || t('Recovery failed')),
    onSuccess: (result, action) => {
      if (action.startsWith('resolve:')) {
        void refetch()
        toast.success(t('Saved'))
      } else if (action === 'legacy') {
        triggerRefresh()
        toast.success(t('Updated {{count}} unused codes', { count: result }))
      } else {
        void refetch()
        toast.success(t('Saved'))
      }
    },
  })
  const labels: Record<string, string> = {
    expired: t('Estimated recovery'),
    exhausted: t('Fully used'),
    defer: t('Waiting for tasks'),
    pending_tasks: t('Review required'),
    insufficient_balance: t('Insufficient balance'),
    review: t('Review required'),
  }
  return (
    <>
      <Button size='sm' variant='outline' onClick={() => setOpen(true)}>
        {t('Credit recovery')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t('Credit recovery')}
        contentClassName='sm:max-w-2xl'
        contentHeight='auto'
        description={t(
          'Hourly checks start 24 hours after expiry. Pending tasks may delay recovery by another 48 hours.'
        )}
      >
        <div className='space-y-4 text-sm'>
          {isError ? (
            <Button onClick={() => void refetch()}>{t('Retry')}</Button>
          ) : null}
          {data && !isError && (
            <>
              <div className='flex flex-wrap items-center justify-between gap-2'>
                <strong>
                  {data.enabled
                    ? t('Automatic recovery enabled')
                    : t('Preview only · no deductions')}
                </strong>
                <Button
                  size='sm'
                  variant='outline'
                  disabled={change.isPending || isFetching}
                  onClick={() => {
                    if (
                      window.confirm(
                        data.enabled
                          ? t('Stop automatic recovery?')
                          : t(
                              'Enable real deductions for all eligible vouchers, including those outside this preview?'
                            )
                      )
                    ) {
                      change.mutate('recovery')
                    }
                  }}
                >
                  {data.enabled
                    ? t('Switch to preview')
                    : t('Enable automatic recovery')}
                </Button>
              </div>
              <div className='text-muted-foreground flex items-center justify-between text-xs'>
                {t('Preview: up to 100 due vouchers and 100 exceptions')}
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={isFetching}
                  onClick={() => void refetch()}
                >
                  {t('Refresh')}
                </Button>
              </div>
              <div className='max-h-52 overflow-auto rounded-md border'>
                {data.preview.length === 0 ? (
                  <p className='p-3 text-center'>{t('No vouchers due')}</p>
                ) : (
                  <table className='w-full text-left text-xs'>
                    <thead className='bg-muted sticky top-0'>
                      <tr className='[&>th]:p-2'>
                        <th>{t('User ID')}</th>
                        <th>{t('Grant ID')}</th>
                        <th>{t('Status')}</th>
                        <th>{t('Estimated recovery')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.preview.map((row) => (
                        <tr key={row.id} className='border-t [&>td]:p-2'>
                          <td>{row.user_id}</td>
                          <td>#{row.id}</td>
                          <td>{labels[row.action]}</td>
                          <td>
                            {row.action === 'expired' &&
                              formatQuota(row.amount)}
                            {row.action === 'review' && (
                              <div className='flex gap-1'>
                                <Button
                                  size='sm'
                                  variant='outline'
                                  disabled={change.isPending}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        t('Retry settling this voucher?')
                                      )
                                    ) {
                                      change.mutate(`resolve:${row.id}:retry`)
                                    }
                                  }}
                                >
                                  {t('Retry recovery')}
                                </Button>
                                <Button
                                  size='sm'
                                  variant='ghost'
                                  disabled={change.isPending}
                                  onClick={() => {
                                    if (
                                      window.confirm(
                                        t(
                                          'Keep the remaining voucher value in the user wallet and close recovery?'
                                        )
                                      )
                                    ) {
                                      change.mutate(`resolve:${row.id}:waive`)
                                    }
                                  }}
                                >
                                  {t('Keep balance')}
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
          <details className='border-t pt-3'>
            <summary className='cursor-pointer font-medium'>
              {t('Configure unused legacy codes')}
            </summary>
            <p className='text-muted-foreground my-2 text-xs'>
              {t(
                'Only codes without a usage period are updated. Existing redemption deadlines are preserved.'
              )}
            </p>
            <form
              className='flex flex-wrap items-end gap-2'
              onSubmit={(e) => {
                e.preventDefault()
                if (new Date(deadline).getTime() <= Date.now()) {
                  toast.error(t('Choose a future redemption deadline'))
                  return
                }
                if (
                  window.confirm(
                    t('Apply these terms to all eligible legacy codes?')
                  )
                ) {
                  change.mutate('legacy')
                }
              }}
            >
              <label className='text-xs'>
                {t('Valid days after redemption')}
                <Input
                  className='mt-1 w-24'
                  type='number'
                  required
                  min={1}
                  max={3650}
                  value={days}
                  onChange={(e) => setDays(e.target.value)}
                />
              </label>
              <label className='text-xs'>
                {t('Redeem by')}
                <Input
                  className='mt-1'
                  type='datetime-local'
                  required
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
              </label>
              <Button disabled={change.isPending} type='submit'>
                {t('Apply')}
              </Button>
            </form>
          </details>
        </div>
      </Dialog>
    </>
  )
}
