/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
*/
import { useQuery } from '@tanstack/react-query'
import { HeartPulse, Timer } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import {
  StaticDataTable,
  staticDataTableClassNames as tableStyles,
} from '@/components/data-table'
import { GroupBadge } from '@/components/group-badge'
import {
  getPerfMetrics,
  getRecentModelPerformance,
  type RecentGroupPerformance,
} from '@/features/performance-metrics/api'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateTextClass,
} from '@/features/performance-metrics/lib/format'
import type { PerformanceGroup } from '@/features/performance-metrics/types'
import { cn } from '@/lib/utils'

import { getVisibleModelGroups } from '../lib/model-helpers'
import type { PricingModel } from '../types'

type PerformanceRow = Pick<
  PerformanceGroup,
  'group' | 'avg_ttft_ms' | 'avg_latency_ms' | 'success_rate' | 'avg_tps'
>

function SectionHeader(props: { title: string; description?: string }) {
  const { t } = useTranslation()
  return (
    <div className='mb-2 flex items-center gap-2'>
      <HeartPulse className='text-muted-foreground/70 size-3.5 shrink-0' />
      <div className='min-w-0'>
        <div className='text-foreground text-sm font-semibold'>
          {t(props.title)}
        </div>
        {props.description && (
          <p className='text-muted-foreground/80 text-xs'>
            {t(props.description)}
          </p>
        )}
      </div>
    </div>
  )
}

function RecentGenerationPerformance(props: {
  groups: RecentGroupPerformance[]
  kind: 'image' | 'video' | 'audio'
}) {
  const { t } = useTranslation()
  const sampleLabel =
    props.kind === 'image'
      ? t('Recent image requests (max 100)')
      : props.kind === 'video'
        ? t('Recent video tasks (max 100)')
        : t('Recent audio requests (max 100)')

  if (props.groups.length === 0) {
    return (
      <div className='text-muted-foreground rounded-lg border p-5 text-center text-sm'>
        {t('No recent generation performance data is available.')}
      </div>
    )
  }

  return (
    <StaticDataTable
      className='rounded-lg'
      tableClassName='text-sm'
      headerRowClassName={tableStyles.compactHeaderRow}
      data={props.groups}
      getRowKey={(row) => row.group}
      columns={[
        {
          id: 'group',
          header: t('Group'),
          className: tableStyles.compactHeaderCell,
          cellClassName: tableStyles.compactCell,
          cell: (row) => <GroupBadge group={row.group} size='sm' />,
        },
        {
          id: 'samples',
          header: sampleLabel,
          className: tableStyles.compactHeaderCellRight,
          cellClassName: tableStyles.compactNumericCell,
            cell: (row) => row.sample_count,
        },
        {
          id: 'success',
          header: t('Success rate'),
          className: tableStyles.compactHeaderCellRight,
          cellClassName: tableStyles.compactNumericCell,
          cell: (row) => (
            <span className={getSuccessRateTextClass(row.success_rate)}>
              {formatUptimePct(row.success_rate)}
            </span>
          ),
        },
        {
          id: 'completion',
          header: t('Average completion time'),
          className: tableStyles.compactHeaderCellRight,
          cellClassName: tableStyles.compactNumericCell,
          cell: (row) =>
            row.avg_completion_ms > 0
              ? formatLatency(row.avg_completion_ms)
              : '—',
        },
      ]}
    />
  )
}

export function ModelDetailsPerformance(props: {
  model: PricingModel
  usableGroup: Record<string, { desc: string; ratio: number }>
  recentKind?: 'image' | 'video' | 'audio'
}) {
  const { t } = useTranslation()
  const recentQuery = useQuery({
    queryKey: ['recent-model-performance', props.model.model_name, props.recentKind],
    queryFn: () =>
      getRecentModelPerformance(props.model.model_name, props.recentKind!),
    enabled: Boolean(props.recentKind),
    staleTime: 60 * 1000,
  })
  const metricsQuery = useQuery({
    queryKey: ['perf-metrics', props.model.model_name],
    queryFn: () => getPerfMetrics(props.model.model_name, 24),
    enabled: !props.recentKind,
    staleTime: 60 * 1000,
  })

  const visibleGroups = useMemo(
    () => new Set(getVisibleModelGroups(props.model, props.usableGroup)),
    [props.model, props.usableGroup]
  )
  const recentGroups = useMemo(
    () =>
      (recentQuery.data?.data.groups ?? []).filter((row) =>
        visibleGroups.has(row.group)
      ),
    [recentQuery.data, visibleGroups]
  )
  const performances = useMemo<PerformanceRow[]>(
    () =>
      (metricsQuery.data?.data.groups ?? [])
        .filter((group) => visibleGroups.has(group.group))
        .map((group) => ({
          group: group.group,
          avg_ttft_ms: group.avg_ttft_ms,
          avg_latency_ms: group.avg_latency_ms,
          success_rate: group.success_rate,
          avg_tps: group.avg_tps,
        })),
    [metricsQuery.data, visibleGroups]
  )

  if (props.recentKind) {
    return (
      <section>
        <SectionHeader
          title='Per-group performance'
          description='Based on the most recent completed requests or tasks'
        />
        {recentQuery.isLoading ? (
          <div className='text-muted-foreground rounded-lg border p-5 text-center text-sm'>
            {t('Loading performance data…')}
          </div>
        ) : (
          <RecentGenerationPerformance
            groups={recentGroups}
            kind={props.recentKind}
          />
        )}
      </section>
    )
  }

  if (metricsQuery.isLoading || performances.length === 0) {
    return (
      <section>
        <SectionHeader title='Per-group performance' />
        <div className='text-muted-foreground rounded-lg border p-5 text-center text-sm'>
          {t('Performance data is not yet available for this model.')}
        </div>
      </section>
    )
  }

  return (
    <section>
      <SectionHeader
        title='Per-group performance'
        description='Average latency, TTFT, TPS, and success rate'
      />
      <StaticDataTable
        className='rounded-lg'
        tableClassName='text-sm'
        headerRowClassName={tableStyles.compactHeaderRow}
        data={performances}
        getRowKey={(row) => row.group}
        columns={[
          {
            id: 'group',
            header: t('Group'),
            className: tableStyles.compactHeaderCell,
            cellClassName: tableStyles.compactCell,
            cell: (row) => <GroupBadge group={row.group} size='sm' />,
          },
          {
            id: 'tps',
            header: 'TPS',
            className: tableStyles.compactHeaderCellRight,
            cellClassName: tableStyles.compactNumericCell,
            cell: (row) => formatThroughput(row.avg_tps),
          },
          {
            id: 'ttft',
            header: t('Average TTFT'),
            className: tableStyles.compactHeaderCellRight,
            cellClassName: tableStyles.compactNumericCell,
            cell: (row) => formatLatency(row.avg_ttft_ms),
          },
          {
            id: 'latency',
            header: t('Average latency'),
            className: tableStyles.compactHeaderCellRight,
            cellClassName: tableStyles.compactMutedNumericCell,
            cell: (row) => formatLatency(row.avg_latency_ms),
          },
          {
            id: 'success',
            header: t('Success rate'),
            className: tableStyles.compactHeaderCellRight,
            cellClassName: cn(
              tableStyles.compactNumericCell,
              'min-w-[100px]'
            ),
            cell: (row) => (
              <span className={getSuccessRateTextClass(row.success_rate)}>
                {formatUptimePct(row.success_rate)}
              </span>
            ),
          },
        ]}
      />
    </section>
  )
}
