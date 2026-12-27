import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { api } from '@/lib/api'
import { formatQuotaWithCurrency } from '@/lib/currency'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { useRedemptions } from './components/redemptions-provider'
import type { ApiResponse } from './types'

export function amount(value: number) {
  return formatQuotaWithCurrency(value, {
    digitsLarge: 2,
    digitsSmall: 4,
    abbreviate: false,
  })
}

export type Organization = {
  id: number
  name: string
  deleted_at: string | null
}
type Totals = {
  redeemed_count: number
  redeemed: number
  consumed: number
  remaining: number
  recovered: number
  waived: number
}
export type Summary = Organization &
  Totals & {
    issued_count: number
    issued: number
    available: number
    expired_unused: number
    revoked: number
    disabled: number
    revoke_count: number
    user_count: number
  }
type Member = Totals & {
  user_id: number
  username: string
  display_name: string
}
export type Details = { summary: Summary; total: number; items: Member[] }
export const orgPath = '/api/redemption/organizations'

export async function orgData<T>(
  path: string,
  params?: Record<string, unknown>
) {
  const { data } = await api.get<ApiResponse<T>>(orgPath + path, { params })
  if (!data.success || data.data == null) throw new Error(data.message)
  return data.data
}
export function useOrganizations() {
  const root = useAuthStore((s) => s.auth.user?.role === ROLE.SUPER_ADMIN)
  const result = useQuery({
    queryKey: ['voucher-organizations', 'list'],
    enabled: root,
    queryFn: () => orgData<Organization[]>(''),
  })
  return {
    root,
    organizations: root ? (result.data ?? []) : [],
    failed: result.isError,
  }
}

type Action =
  | { type: 'save'; name: string; id?: number }
  | { type: 'archive'; id: number }
  | {
      type: 'revoke'
      id: number
      count: number
      amount: number
      ids?: number[]
    }

export function useOrganizationAction() {
  const { t } = useTranslation()
  const client = useQueryClient()
  const { triggerRefresh } = useRedemptions()
  return useMutation({
    mutationFn: async (action: Action) => {
      const path = orgPath + (action.id ? '/' + action.id : '')
      let result: ApiResponse<Organization>
      switch (action.type) {
        case 'save':
          result = (
            await api.request({
              method: action.id ? 'PUT' : 'POST',
              url: path,
              data: { name: action.name.trim() },
            })
          ).data
          break
        case 'archive':
          result = (await api.delete(path)).data
          break
        case 'revoke':
          result = (
            await api.post(`${path}/revoke`, {
              all: !action.ids,
              ids: action.ids,
              count: action.count,
              amount: action.amount,
            })
          ).data
          break
      }
      if (!result.success) throw new Error(result.message)
      return result.data
    },
    onSuccess: () => {
      triggerRefresh()
      toast.success(t('Saved'))
    },
    onError: (_, action) =>
      toast.error(
        action.type === 'save'
          ? t('Choose a unique organization name (1–80 characters).')
          : t('Unable to update vouchers. Refresh and try again.')
      ),
    onSettled: () =>
      client.invalidateQueries({ queryKey: ['voucher-organizations'] }),
  })
}
