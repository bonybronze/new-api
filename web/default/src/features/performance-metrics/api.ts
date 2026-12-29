/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { api } from '@/lib/api'

import type { PerformanceMetricsData, PerfSummaryAllData } from './types'

export type RecentGroupPerformance = {
  group: string
  sample_count: number
  success_rate: number
  avg_completion_ms: number
}

export type RecentModelPerformanceData = {
  success: boolean
  message?: string
  data: {
    model_name: string
    kind: 'image' | 'video' | 'audio'
    groups: RecentGroupPerformance[]
  }
}

export async function getPerfMetricsSummary(
  hours = 24
): Promise<PerfSummaryAllData> {
  const res = await api.get<PerfSummaryAllData>('/api/perf-metrics/summary', {
    params: { hours },
  })
  return res.data
}

export async function getPerfMetrics(
  modelName: string,
  hours = 24
): Promise<PerformanceMetricsData> {
  const res = await api.get<PerformanceMetricsData>('/api/perf-metrics', {
    params: {
      model: modelName,
      hours,
    },
  })
  return res.data
}

export async function getRecentModelPerformance(
  modelName: string,
  kind: 'image' | 'video' | 'audio'
): Promise<RecentModelPerformanceData> {
  const res = await api.get<RecentModelPerformanceData>(
    '/api/perf-metrics/recent',
    { params: { model: modelName, kind } }
  )
  return res.data
}
