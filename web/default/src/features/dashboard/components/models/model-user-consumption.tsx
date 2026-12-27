import { useQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  getModelUserQuotaAnalysis,
  getModelUserQuotaModels,
} from '@/features/dashboard/api'
import type { DashboardFilters } from '@/features/dashboard/types'
import { UserInfoLink } from '@/features/users/components/user-info-link'
import { computeTimeRange } from '@/lib/time'
import { formatQuota } from '@/lib/user-display-format'

const USER_COLORS = [
  '#2563eb',
  '#7c3aed',
  '#db2777',
  '#ea580c',
  '#16a34a',
  '#0891b2',
  '#ca8a04',
  '#4f46e5',
  '#dc2626',
  '#0f766e',
]

interface ModelUserConsumptionProps {
  filters: DashboardFilters
}

function dayKey(timestamp: number): string {
  const date = new Date(timestamp * 1000)
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function ModelUserConsumption(props: ModelUserConsumptionProps) {
  const { t } = useTranslation()
  const [selectedModel, setSelectedModel] = useState('')
  const [modelSearch, setModelSearch] = useState('')
  const [top, setTop] = useState(10)
  const timeRange = useMemo(
    () =>
      computeTimeRange(
        30,
        props.filters.start_timestamp,
        props.filters.end_timestamp
      ),
    [props.filters.end_timestamp, props.filters.start_timestamp]
  )
  const queryParams = {
    start_timestamp: timeRange.start_timestamp,
    end_timestamp: timeRange.end_timestamp,
  }

  const modelsQuery = useQuery({
    queryKey: ['dashboard', 'model-user-consumption', 'models', queryParams],
    queryFn: () => getModelUserQuotaModels(queryParams),
    select: (response) => response.data?.models ?? [],
    staleTime: 60_000,
  })
  const models = modelsQuery.data ?? []
  const activeModel = models.includes(selectedModel)
    ? selectedModel
    : (models[0] ?? '')
  const filteredModels = models.filter((modelName) =>
    modelName.toLowerCase().includes(modelSearch.trim().toLowerCase())
  )
  const analysisQuery = useQuery({
    queryKey: [
      'dashboard',
      'model-user-consumption',
      activeModel,
      queryParams,
      top,
    ],
    queryFn: () =>
      getModelUserQuotaAnalysis({
        ...queryParams,
        model_name: activeModel,
        top,
      }),
    enabled: activeModel !== '',
    staleTime: 60_000,
    select: (response) => response.data,
  })
  const analysis = analysisQuery.data

  const chartData = useMemo(() => {
    if (!analysis) return []
    const totals = new Map<string, number>()
    const userQuotas = new Map<number, Map<string, number>>()
    for (const row of analysis.totals) {
      const key = dayKey(row.created_at)
      totals.set(key, (totals.get(key) ?? 0) + Number(row.quota || 0))
    }
    for (const row of analysis.user_series) {
      if (!row.user_id) continue
      const key = dayKey(row.created_at)
      const byDay = userQuotas.get(row.user_id) ?? new Map<string, number>()
      byDay.set(key, (byDay.get(key) ?? 0) + Number(row.quota || 0))
      userQuotas.set(row.user_id, byDay)
    }
    const days: string[] = []
    const end = new Date(queryParams.end_timestamp * 1000)
    const cursor = new Date(queryParams.start_timestamp * 1000)
    cursor.setHours(0, 0, 0, 0)
    end.setHours(0, 0, 0, 0)
    while (cursor <= end) {
      days.push(dayKey(cursor.getTime() / 1000))
      cursor.setDate(cursor.getDate() + 1)
    }
    return days.map((date) => {
      const total = totals.get(date) ?? 0
      const users = analysis.users.map((user, index) => {
        const quota = userQuotas.get(user.user_id)?.get(date) ?? 0
        return {
          id: user.user_id,
          username: user.username || `#${user.user_id}`,
          quota,
          share: total > 0 ? quota / total : 0,
          color: USER_COLORS[index % USER_COLORS.length],
        }
      })
      const topUsersQuota = users.reduce((sum, user) => sum + user.quota, 0)
      // A stacked percentage bar only makes sense when net consumption is
      // positive and the selected users do not include refunds or exceed it.
      const hasValidShares =
        total > 0 &&
        users.every((user) => user.quota >= 0) &&
        topUsersQuota <= total
      return {
        date,
        total,
        users,
        hasValidShares,
      }
    })
  }, [analysis, queryParams.end_timestamp, queryParams.start_timestamp])

  let statusMessage = ''
  if (modelsQuery.isLoading || analysisQuery.isLoading) {
    statusMessage = t('Loading model user consumption...')
  } else if (activeModel && analysisQuery.isError) {
    statusMessage = t('Failed to load model user consumption.')
  } else if (!activeModel || !chartData.length) {
    statusMessage = t('No model consumption data in this date range.')
  }

  const totalQuota =
    analysis?.totals.reduce((sum, row) => sum + Number(row.quota || 0), 0) ?? 0

  return (
    <section className='space-y-4 rounded-lg border p-3 sm:p-5'>
      <div className='flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between'>
        <div className='min-w-0 flex-1 space-y-1.5'>
          <label className='text-sm font-medium'>{t('Model')}</label>
          <Input
            value={modelSearch}
            onChange={(event) => setModelSearch(event.target.value)}
            placeholder={t('Search models')}
            className='h-8'
          />
          <Select
            value={activeModel}
            onValueChange={(value) => setSelectedModel(value ?? '')}
          >
            <SelectTrigger className='w-full'>
              <SelectValue placeholder={t('Select a model')} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {filteredModels.map((modelName) => (
                  <SelectItem key={modelName} value={modelName}>
                    {modelName}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <div className='flex items-center gap-2'>
          <span className='text-muted-foreground text-xs'>
            {t('Top Users')}
          </span>
          {[10, 20, 50].map((limit) => (
            <button
              key={limit}
              type='button'
              onClick={() => setTop(limit)}
              className={`rounded-md border px-2.5 py-1 text-xs ${top === limit ? 'bg-foreground text-background' : 'hover:bg-muted'}`}
            >
              {t('Top {{count}}', { count: limit })}
            </button>
          ))}
        </div>
      </div>

      {statusMessage ? (
        <div
          className={`py-12 text-center text-sm ${analysisQuery.isError ? 'text-destructive' : 'text-muted-foreground'}`}
        >
          {statusMessage}
        </div>
      ) : (
        <>
          <div className='flex flex-wrap items-center justify-between gap-2'>
            <div className='min-w-0'>
              <div className='truncate text-sm font-semibold'>
                {activeModel}
              </div>
              <div className='text-muted-foreground text-xs'>
                {t('Total consumption')}: {formatQuota(totalQuota)}
              </div>
            </div>
            <div className='text-muted-foreground text-xs'>
              {t('Daily share of model consumption by user')}
            </div>
          </div>

          <div className='overflow-x-auto rounded-md border p-3'>
            <div
              className='grid h-52 items-end gap-1'
              style={{
                gridTemplateColumns: `repeat(${chartData.length}, minmax(30px, 1fr))`,
                minWidth: `${Math.max(chartData.length * 34, 320)}px`,
              }}
            >
              {chartData.map((day) => {
                const usedShare = day.users.reduce(
                  (sum, user) => sum + user.share,
                  0
                )
                return (
                  <div
                    key={day.date}
                    className='flex h-full flex-col justify-end'
                    title={
                      day.hasValidShares
                        ? `${day.date}: ${formatQuota(day.total)}`
                        : `${day.date}: ${formatQuota(day.total)} — ${t('Daily share unavailable because net consumption includes refunds.')}`
                    }
                  >
                    <div className='bg-muted/50 flex h-40 flex-col-reverse overflow-hidden rounded-t-sm'>
                      {!day.hasValidShares && (
                        <span className='text-muted-foreground m-auto text-[10px]'>
                          —
                        </span>
                      )}
                      {day.hasValidShares &&
                        day.users.map(
                          (user) =>
                            user.share > 0 && (
                              <div
                                key={user.id}
                                title={`${user.username}: ${formatQuota(user.quota)} (${(user.share * 100).toFixed(1)}%)`}
                                style={{
                                  height: `${user.share * 100}%`,
                                  minHeight: user.share > 0.015 ? '2px' : 0,
                                  backgroundColor: user.color,
                                }}
                              />
                            )
                        )}
                      {day.hasValidShares && usedShare < 1 && (
                        <div
                          title={`${t('Other')}: ${((1 - usedShare) * 100).toFixed(1)}%`}
                          style={{
                            height: `${Math.max(0, 1 - usedShare) * 100}%`,
                            backgroundColor: 'var(--muted-foreground)',
                            opacity: 0.18,
                          }}
                        />
                      )}
                    </div>
                    <span className='text-muted-foreground mt-1 truncate text-center text-[10px]'>
                      {day.date}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          <div className='flex flex-wrap gap-x-3 gap-y-1'>
            {(analysis?.users ?? []).map((user, index) => (
              <span
                key={user.user_id}
                className='inline-flex items-center gap-1.5 text-xs'
              >
                <span
                  className='size-2 rounded-full'
                  style={{
                    backgroundColor: USER_COLORS[index % USER_COLORS.length],
                  }}
                />
                {user.username || `#${user.user_id}`}
              </span>
            ))}
            <span className='text-muted-foreground inline-flex items-center gap-1.5 text-xs'>
              <span className='bg-muted-foreground/20 size-2 rounded-full' />
              {t('Other users')}
            </span>
          </div>

          <div className='overflow-x-auto rounded-md border'>
            <table className='w-full min-w-[520px] text-sm'>
              <thead className='bg-muted/40 text-muted-foreground text-xs'>
                <tr>
                  <th className='px-3 py-2 text-left'>{t('Rank')}</th>
                  <th className='px-3 py-2 text-left'>{t('User')}</th>
                  <th className='px-3 py-2 text-right'>{t('Consumption')}</th>
                  <th className='px-3 py-2 text-right'>{t('Share')}</th>
                </tr>
              </thead>
              <tbody className='divide-y'>
                {(analysis?.users ?? []).map((user, index) => (
                  <tr key={user.user_id}>
                    <td className='text-muted-foreground px-3 py-2'>
                      {index + 1}
                    </td>
                    <td className='px-3 py-2 font-medium'>
                      <UserInfoLink userId={user.user_id}>
                        {user.username || '—'}
                        <span className='text-muted-foreground ml-2 text-xs'>
                          ID {user.user_id}
                        </span>
                      </UserInfoLink>
                    </td>
                    <td className='px-3 py-2 text-right tabular-nums'>
                      {formatQuota(user.quota)}
                    </td>
                    <td className='px-3 py-2 text-right tabular-nums'>
                      {totalQuota > 0
                        ? `${((user.quota / totalQuota) * 100).toFixed(2)}%`
                        : '--'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
