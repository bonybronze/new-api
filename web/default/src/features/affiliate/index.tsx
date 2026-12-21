/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.
*/
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  Pencil,
  Trash2,
} from 'lucide-react'
import { useCallback, useState } from 'react'
import { useTranslation } from '@/hooks/use-user-display-translation'
import { toast } from 'sonner'

import { CopyButton } from '@/components/copy-button'
import { Dialog } from '@/components/dialog'
import { SectionPageLayout } from '@/components/layout'
import { MultiSelect } from '@/components/multi-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { UserConsumptionDialog } from '@/features/users/components/user-consumption-dialog'
import type { User } from '@/features/users/types'
import { getAffiliateCode } from '@/features/wallet/api'
import { generateAffiliateLink } from '@/features/wallet/lib/affiliate'
import { api } from '@/lib/api'
import { formatQuota, parseQuotaFromDollars } from '@/lib/user-display-format'
import { formatQuota as formatSettlementQuota } from '@/lib/format'
import { getCurrencyLabel as getSettlementCurrencyLabel } from '@/lib/currency'
import { isUserUSDDisplay } from '@/lib/user-display-currency'
import { UserCurrencyNote } from '@/components/user-currency-note'
import { useAuthStore } from '@/stores/auth-store'

type AffiliateUser = {
  id: number
  username: string
  display_name: string
  status: number
  role: number
  quota: number
  used_quota: number
  group: string
  inviter_id: number
  aff_count: number
  aff_history_quota: number
  created_at: number
  last_login_at: number
  sales_remark: string
  settlement_applied_today?: boolean
  settlement_next_available_at?: number
}

type AffiliateSettlementBatchStatus = {
  weekly_limit: number
  weekly_used: number
  weekly_remaining: number
  week_starts_at?: number
  week_ends_at?: number
}

type AffiliateSettlementBatchPreviewUser = {
  user_id: number
  username: string
  display_name?: string
  status?: string
  reason?: string
  total_quota?: number
  total_commission?: number
}

type AffiliateSettlementBatchPreview = {
  eligible_count: number
  skipped_today_count: number
  no_eligible_count: number
  total_commission: number
  users: AffiliateSettlementBatchPreviewUser[]
}

type AffiliateSettlementBatchResult = {
  user_id: number
  username: string
  display_name?: string
  status: string
  reason?: string
  application_id?: number
}

type AffiliateSettlementBatchResponse = {
  created_count: number
  skipped_count: number
  failed_count: number
  weekly_remaining: number
  results: AffiliateSettlementBatchResult[]
}

type AffiliateDialog =
  | { type: 'consumption'; user: AffiliateUser }
  | { type: 'transfer'; user: AffiliateUser }
  | { type: 'groups'; user: AffiliateUser }
  | { type: 'settlement'; user: AffiliateUser }
  | null

const AFFILIATE_USER_PAGE_SIZE = 50
const AFFILIATE_SETTLEMENT_PAGE_SIZE = 10

function getShanghaiDateString(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function getYesterdayShanghaiDate(): string {
  const today = getShanghaiDateString(new Date())
  const [year, month, day] = today.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day - 1))
    .toISOString()
    .slice(0, 10)
}

function getShanghaiExclusiveEnd(date: string): number {
  const [year, month, day] = date.split('-').map(Number)
  if (!year || !month || !day) return 0
  return Date.UTC(year, month - 1, day, 16, 0, 0) / 1000
}

function getBatchResultClassName(status: string): string {
  if (status === 'created') return 'text-emerald-600 dark:text-emerald-400'
  if (status === 'failed') return 'text-destructive'
  return 'text-muted-foreground'
}

function getBatchResultLabel(
  result: AffiliateSettlementBatchResult,
  translate: (key: string) => string
): string {
  switch (result.status) {
    case 'created':
      return translate('Application created')
    case 'failed':
      return getAffiliateSettlementReason(result.reason, translate)
    case 'skipped_daily':
      return translate('Already applied today')
    default:
      return translate('No eligible consumption')
  }
}

function getBatchPreviewStatusLabel(
  status: string | undefined,
  reason: string | undefined,
  translate: (key: string) => string
): string {
  if (status === 'skipped_today') return translate('Already applied today')
  if (status === 'no_eligible') return translate('No eligible consumption')
  return getAffiliateSettlementReason(reason, translate)
}

function getAffiliateSettlementReason(
  reason: string | undefined,
  translate: (key: string) => string
): string {
  switch (reason) {
    case 'settlement already requested for this subordinate today':
    case 'already_requested_today':
      return translate('Already applied today')
    case 'failed_to_check_daily_limit':
      return translate('Could not verify the daily settlement limit')
    case 'failed_to_calculate_settlement':
      return translate('Could not calculate settlement')
    case 'settlement_creation_failed':
      return translate('Failed to create settlement application')
    case 'no_eligible_consumption':
      return translate('No eligible consumption')
    default:
      return reason || translate('Failed')
  }
}

async function getAffiliateUsers(keyword: string, page: number) {
  const res = await api.get('/api/user/affiliate/users', {
    params: { p: page, page_size: AFFILIATE_USER_PAGE_SIZE, keyword },
  })
  return res.data as {
    success: boolean
    data?: { items: AffiliateUser[]; total: number; page: number }
    message?: string
  }
}

const toUser = (user: AffiliateUser): User => ({
  ...user,
  request_count: 0,
})

export function Affiliate() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const authUser = useAuthStore((s) => s.auth.user)
  const { data: affiliateCodeResponse, isLoading: affiliateLinkLoading } =
    useQuery({
      queryKey: ['affiliate-code', authUser?.id],
      queryFn: getAffiliateCode,
      enabled: Boolean(authUser?.id),
      staleTime: 5 * 60 * 1000,
    })
  const affiliateLink =
    affiliateCodeResponse?.success && affiliateCodeResponse.data
      ? generateAffiliateLink(affiliateCodeResponse.data)
      : ''
  const [keyword, setKeyword] = useState('')
  const [filter, setFilter] = useState('')
  const [usersPage, setUsersPage] = useState(1)
  const [settlementsPage, setSettlementsPage] = useState(1)
  const [dialog, setDialog] = useState<AffiliateDialog>(null)
  const [amount, setAmount] = useState('')
  const [groups, setGroups] = useState<string[]>([])
  const [availableGroups, setAvailableGroups] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [settlementEnd, setSettlementEnd] = useState(() =>
    getYesterdayShanghaiDate()
  )
  const [settlementPreview, setSettlementPreview] = useState<any>(null)
  const [batchSettlementOpen, setBatchSettlementOpen] = useState(false)
  const [batchSettlementPreview, setBatchSettlementPreview] =
    useState<AffiliateSettlementBatchPreview | null>(null)
  const [batchSettlementResult, setBatchSettlementResult] =
    useState<AffiliateSettlementBatchResponse | null>(null)
  const [batchSettlementLoading, setBatchSettlementLoading] = useState(false)
  const [batchSettlementSubmitting, setBatchSettlementSubmitting] =
    useState(false)
  const [settlementRemark, setSettlementRemark] = useState(
    () => localStorage.getItem('affiliate.settlement.remark') || ''
  )
  const [settlementAttachments, setSettlementAttachments] = useState<string[]>(
    []
  )
  const [selectedSettlement, setSelectedSettlement] = useState<any>(null)
  const [settlementConsumption, setSettlementConsumption] = useState<any>(null)
  const [ruleSalesSearch, setRuleSalesSearch] = useState('')
  const [ruleSalesResults, setRuleSalesResults] = useState<any[]>([])
  const [selectedRuleSales, setSelectedRuleSales] = useState<any>(null)
  const [ruleGroup, setRuleGroup] = useState('')
  const [ruleRate, setRuleRate] = useState('1')
  const [ruleEnabled, setRuleEnabled] = useState(true)
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null)
  const [ruleFilter, setRuleFilter] = useState('')
  const [planName, setPlanName] = useState('')
  const [planRates, setPlanRates] = useState<Record<string, string>>({})
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null)
  const [planEnabled, setPlanEnabled] = useState(true)
  const [assignmentPlanId, setAssignmentPlanId] = useState('')
  const [assignmentSales, setAssignmentSales] = useState<any>(null)
  const [activeTab, setActiveTab] = useState('subordinates')
  const [statsSalesID, setStatsSalesID] = useState('all')
  const [remarkUser, setRemarkUser] = useState<AffiliateUser | null>(null)
  const [remarkValue, setRemarkValue] = useState('')
  const isRoot = authUser?.role === 100
  const statsScopeParams = isRoot ? { sales_id: statsSalesID } : undefined

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['affiliate-users', filter, usersPage],
    queryFn: () => getAffiliateUsers(filter, usersPage),
  })

  const { data: rulesData } = useQuery({
    queryKey: ['affiliate-rules', authUser?.id],
    queryFn: async () =>
      (
        await api.get('/api/user/affiliate/commission-rules', {
          params: isRoot ? { sales_id: authUser?.id } : undefined,
        })
      ).data,
  })
  const { data: adminRulesData, refetch: refetchAdminRules } = useQuery({
    queryKey: ['affiliate-rules-admin'],
    queryFn: async () =>
      (await api.get('/api/user/affiliate/commission-rules')).data,
    enabled: isRoot,
  })
  const { data: commissionPlansData, refetch: refetchCommissionPlans } =
    useQuery({
      queryKey: ['affiliate-commission-plans'],
      queryFn: async () =>
        (await api.get('/api/user/affiliate/commission-plans')).data,
      enabled: isRoot,
    })
  const { data: groupsResponse } = useQuery({
    queryKey: ['affiliate-configurable-groups'],
    queryFn: async () => (await api.get('/api/group/')).data,
    enabled: isRoot,
  })
  const { data: settlementsData, refetch: refetchSettlements } = useQuery({
    queryKey: [
      'affiliate-settlements',
      isRoot ? statsSalesID : authUser?.id,
      settlementsPage,
    ],
    queryFn: async () =>
      (
        await api.get('/api/user/affiliate/settlements', {
          params: {
            ...statsScopeParams,
            p: settlementsPage,
            page_size: AFFILIATE_SETTLEMENT_PAGE_SIZE,
          },
        })
      ).data,
  })
  const {
    data: settlementBatchStatusResponse,
    refetch: refetchSettlementBatchStatus,
  } = useQuery({
    queryKey: ['affiliate-settlement-batch-status', authUser?.id],
    queryFn: async () =>
      (
        await api.get<{
          success: boolean
          data?: AffiliateSettlementBatchStatus
          message?: string
        }>('/api/user/affiliate/settlement-batch-status')
      ).data,
    enabled: Boolean(authUser?.id) && !isRoot,
    staleTime: 30_000,
  })
  const { data: statsResponse, refetch: refetchAffiliateStats } = useQuery({
    queryKey: ['affiliate-stats', authUser?.id, statsSalesID],
    queryFn: async () =>
      (
        await api.get('/api/user/affiliate/stats', {
          params: statsScopeParams,
        })
      ).data,
  })
  const { data: settlementSalesResponse } = useQuery({
    queryKey: ['affiliate-settlement-sales'],
    queryFn: async () =>
      (await api.get('/api/user/affiliate/settlement-sales')).data,
    enabled: isRoot,
  })
  const loadSettlementPreview = async (
    user: AffiliateUser,
    endDate: string
  ) => {
    const end = getShanghaiExclusiveEnd(endDate)
    if (!end) {
      setSettlementPreview(null)
      return
    }
    const res = await api.get(
      `/api/user/affiliate/users/${user.id}/settlement-preview`,
      { params: { end_at: end } }
    )
    if (res.data.success) setSettlementPreview(res.data.data)
  }
  const loadBatchSettlementPreview = async (endDate: string) => {
    setBatchSettlementLoading(true)
    setBatchSettlementPreview(null)
    setBatchSettlementResult(null)
    const end = getShanghaiExclusiveEnd(endDate)
    if (!end) {
      setBatchSettlementLoading(false)
      return
    }
    try {
      const res = await api.get<{
        success: boolean
        data?: AffiliateSettlementBatchPreview
        message?: string
      }>('/api/user/affiliate/settlement-batch-preview', {
        params: { end_at: end },
      })
      if (!res.data.success || !res.data.data) {
        toast.error(res.data.message || t('Failed to preview batch settlement'))
        return
      }
      setBatchSettlementPreview(res.data.data)
    } catch {
      toast.error(t('Failed to preview batch settlement'))
    } finally {
      setBatchSettlementLoading(false)
    }
  }
  const submitBatchSettlement = async () => {
    if (
      !batchSettlementPreview ||
      batchSettlementPreview.eligible_count <= 0 ||
      (settlementBatchStatusResponse?.data?.weekly_remaining ?? 0) <= 0
    ) {
      return
    }
    setBatchSettlementSubmitting(true)
    try {
      const end = getShanghaiExclusiveEnd(settlementEnd)
      if (!end) return
      const res = await api.post<{
        success: boolean
        data?: AffiliateSettlementBatchResponse
        message?: string
      }>('/api/user/affiliate/settlements/batch', {
        end_at: end,
        remark: settlementRemark,
        attachment_keys: settlementAttachments,
      })
      if (!res.data.success || !res.data.data) {
        toast.error(res.data.message || t('Batch settlement failed'))
        await refetchSettlementBatchStatus()
        return
      }
      localStorage.setItem('affiliate.settlement.remark', settlementRemark)
      setBatchSettlementResult(res.data.data)
      setBatchSettlementPreview(null)
      setSettlementsPage(1)
      await Promise.all([
        refetchSettlements(),
        refetchAffiliateStats(),
        refetchSettlementBatchStatus(),
        refetch(),
      ])
    } catch {
      toast.error(t('Batch settlement failed'))
      await refetchSettlementBatchStatus()
    } finally {
      setBatchSettlementSubmitting(false)
    }
  }
  const saveRule = async () => {
    const isEditing = editingRuleId !== null
    const rate = Number(ruleRate)
    if (
      !Number.isFinite(rate) ||
      rate < 0.1 ||
      rate > 50 ||
      !selectedRuleSales ||
      !ruleGroup
    ) {
      toast.error(t('Rate must be between 0.1% and 50%'))
      return
    }
    const res = await api.post('/api/user/affiliate/commission-rules', {
      sales_id: selectedRuleSales.id,
      group_name: ruleGroup,
      rate_bps: Math.round(rate * 100),
      enabled: ruleEnabled,
    })
    if (res.data.success) {
      toast.success(t('Saved'))
      if (!isEditing) {
        setRuleGroup('')
        setRuleEnabled(true)
      }
      await Promise.all([refetchAdminRules(), refetch()])
    } else toast.error(res.data.message || t('Save failed'))
  }
  const submitSettlement = async () => {
    if (dialog?.type !== 'settlement' || !settlementPreview?.items?.length) {
      return
    }
    setSubmitting(true)
    try {
      const res = await api.post('/api/user/affiliate/settlements', {
        target_user_id: dialog.user.id,
        start_at: settlementPreview.start_at,
        end_at: settlementPreview.end_at,
        total_quota: settlementPreview.total_quota,
        total_commission: settlementPreview.total_commission,
        items: settlementPreview.items,
        remark: settlementRemark,
        attachment_keys: settlementAttachments,
      })
      if (!res.data.success) {
        toast.error(
          res.data.message
            ? getAffiliateSettlementReason(res.data.message, t)
            : t('Submission failed')
        )
        return
      }
      localStorage.setItem('affiliate.settlement.remark', settlementRemark)
      toast.success(t('Settlement application submitted'))
      setDialog(null)
      setSettlementPreview(null)
      setSettlementAttachments([])
      setSettlementsPage(1)
      await Promise.all([
        refetchSettlements(),
        refetchAffiliateStats(),
        refetchSettlementBatchStatus(),
        refetch(),
      ])
    } finally {
      setSubmitting(false)
    }
  }
  const saveCommissionPlan = async () => {
    const isEditing = editingPlanId !== null
    const groups = Array.isArray(groupsResponse?.data)
      ? groupsResponse.data
      : []
    const rates = groups
      .filter((group: string) => Number(planRates[group]) > 0)
      .map((group: string) => ({
        group_name: group,
        rate_bps: Math.round(Number(planRates[group]) * 100),
        enabled: true,
      }))
    if (
      !planName.trim() ||
      rates.some((rate: any) => rate.rate_bps < 10 || rate.rate_bps > 5000)
    ) {
      toast.error(t('Enter a plan name and valid rates between 0.1% and 50%'))
      return
    }
    const res = await api.post('/api/user/affiliate/commission-plans', {
      id: editingPlanId || 0,
      name: planName.trim(),
      enabled: planEnabled,
      rates,
    })
    if (res.data.success) {
      toast.success(t('Saved'))
      if (!isEditing) {
        setPlanName('')
        setPlanRates({})
        setEditingPlanId(null)
        setPlanEnabled(true)
      }
      await refetchCommissionPlans()
    } else toast.error(res.data.message || t('Save failed'))
  }
  const assignCommissionPlan = async () => {
    if (!assignmentSales || !assignmentPlanId) return
    const res = await api.put(
      '/api/user/affiliate/commission-plans/assignment',
      {
        sales_id: assignmentSales.id,
        plan_id: Number(assignmentPlanId),
      }
    )
    if (res.data.success) {
      toast.success(t('Plan assigned'))
      setAssignmentSales(null)
      setAssignmentPlanId('')
      setRuleSalesSearch('')
      await refetchCommissionPlans()
    } else toast.error(res.data.message || t('Save failed'))
  }
  const removeCommissionPlan = async (plan: any) => {
    if (
      !window.confirm(t('Delete this plan? Sales must be unassigned first.'))
    ) {
      return
    }
    const res = await api.delete(
      `/api/user/affiliate/commission-plans/${plan.id}`
    )
    if (res.data.success) {
      toast.success(t('Deleted'))
      await refetchCommissionPlans()
    } else toast.error(res.data.message || t('Delete failed'))
  }
  const removeCommissionAssignment = async (salesId: number) => {
    const res = await api.put(
      '/api/user/affiliate/commission-plans/assignment',
      {
        sales_id: salesId,
        plan_id: 0,
      }
    )
    if (res.data.success) {
      toast.success(t('Assignment removed'))
      await refetchCommissionPlans()
    } else toast.error(res.data.message || t('Save failed'))
  }
  const removeLegacyRule = async (ruleId: number) => {
    if (
      !window.confirm(
        t(
          'Delete this legacy rule? Existing settlement records will not change.'
        )
      )
    ) {
      return
    }
    const res = await api.delete(
      `/api/user/affiliate/commission-rules/${ruleId}`
    )
    if (res.data.success) {
      toast.success(t('Deleted'))
      await refetchAdminRules()
    } else toast.error(res.data.message || t('Delete failed'))
  }
  const searchRuleSales = async () => {
    if (!ruleSalesSearch.trim()) {
      setRuleSalesResults([])
      return
    }
    const res = await api.get('/api/user/affiliate/commission-rules/users', {
      params: { keyword: ruleSalesSearch.trim() },
    })
    setRuleSalesResults(res.data.data || [])
  }
  const beginEditRule = (rule: any) => {
    setEditingRuleId(rule.id)
    setSelectedRuleSales({
      id: rule.sales_id,
      username: rule.sales_username,
      display_name: rule.sales_display_name,
    })
    setRuleSalesSearch(
      `${rule.sales_display_name || rule.sales_username} (#${rule.sales_id})`
    )
    setRuleGroup(rule.group_name)
    setRuleRate(String(rule.rate_bps / 100))
    setRuleEnabled(rule.enabled)
  }
  const resetRuleForm = () => {
    setEditingRuleId(null)
    setSelectedRuleSales(null)
    setRuleSalesSearch('')
    setRuleGroup('')
    setRuleRate('1')
    setRuleEnabled(true)
    setRuleSalesResults([])
  }
  const loadConsumption = useCallback(
    async (startTimestamp: number, endTimestamp: number) => {
      if (!dialog?.user) {
        return { success: true, data: [] }
      }
      const res = await api.get(
        `/api/user/affiliate/users/${dialog.user.id}/consumption-data`,
        {
          params: {
            start_timestamp: startTimestamp,
            end_timestamp: endTimestamp,
          },
        }
      )
      return res.data
    },
    [dialog]
  )

  const loadSettlementConsumption = useCallback(
    async (startTimestamp: number, endTimestamp: number) => {
      if (!settlementConsumption) return { success: true, data: [] }
      const res = await api.get(
        `/api/user/affiliate/settlements/${settlementConsumption.id}/consumption-data`,
        {
          params: {
            start_timestamp: startTimestamp,
            end_timestamp: endTimestamp,
          },
        }
      )
      return res.data
    },
    [settlementConsumption]
  )

  const openGroups = async (user: AffiliateUser) => {
    const res = await api.get('/api/user/affiliate/groups')
    if (!res.data.success) {
      toast.error(res.data.message || t('Failed to load groups'))
      return
    }
    setAvailableGroups(res.data.data || [])
    setGroups([])
    setDialog({ type: 'groups', user })
  }

  const transferQuota = async () => {
    if (dialog?.type !== 'transfer') return
    const quota = parseQuotaFromDollars(Number(amount))
    if (!Number.isFinite(quota) || quota <= 0) {
      toast.error(t('Transfer amount must be greater than 0'))
      return
    }
    setSubmitting(true)
    try {
      const res = await api.post(
        `/api/user/affiliate/users/${dialog.user.id}/transfer-quota`,
        { quota }
      )
      if (!res.data.success) {
        toast.error(res.data.message || t('Transfer failed'))
        return
      }
      toast.success(t('Quota transferred successfully'))
      setDialog(null)
      setAmount('')
      await refetch()
    } finally {
      setSubmitting(false)
    }
  }

  const addGroups = async () => {
    if (dialog?.type !== 'groups' || groups.length === 0) return
    setSubmitting(true)
    try {
      const res = await api.post(
        `/api/user/affiliate/users/${dialog.user.id}/groups`,
        { groups }
      )
      if (!res.data.success) {
        toast.error(res.data.message || t('Failed to add groups'))
        return
      }
      toast.success(t('Groups added successfully'))
      setDialog(null)
      setGroups([])
      await refetch()
    } finally {
      setSubmitting(false)
    }
  }

  const users = data?.data?.items || []
  const usersTotal = data?.data?.total || 0
  const usersPageCount = Math.max(
    1,
    Math.ceil(usersTotal / AFFILIATE_USER_PAGE_SIZE)
  )
  const settlements = settlementsData?.data || []
  const settlementsTotal = settlementsData?.total || 0
  const settlementsPageCount = Math.max(
    1,
    Math.ceil(settlementsTotal / AFFILIATE_SETTLEMENT_PAGE_SIZE)
  )
  const openSettlementConsumption = (settlement: any) =>
    setSettlementConsumption({
      id: settlement.id,
      user: {
        id: settlement.target_user_id,
        username: settlement.target_username || `#${settlement.target_user_id}`,
        display_name: settlement.target_display_name || '',
      },
    })
  const openRemark = (user: AffiliateUser) => {
    setRemarkUser(user)
    setRemarkValue(user.sales_remark || '')
  }
  const saveRemark = async () => {
    if (!remarkUser) return
    setSubmitting(true)
    try {
      const res = await api.put(
        `/api/user/affiliate/users/${remarkUser.id}/remark`,
        { remark: remarkValue }
      )
      if (!res.data.success) {
        toast.error(res.data.message || t('Save failed'))
        return
      }
      toast.success(t('Subordinate remark saved'))
      setRemarkUser(null)
      await refetch()
    } finally {
      setSubmitting(false)
    }
  }
  const renderSettlementActions = (settlement: any) => (
    <div className='flex items-center justify-end gap-1 whitespace-nowrap'>
      <Button
        size='sm'
        variant='outline'
        onClick={() => setSelectedSettlement(settlement)}
      >
        {t('View details')}
      </Button>
      <Button
        size='sm'
        variant='outline'
        onClick={() => openSettlementConsumption(settlement)}
      >
        <BarChart3 className='mr-1 size-4' />
        {t('View user consumption')}
      </Button>
      {isRoot && settlement.status === 'pending' && (
        <>
          <Button
            size='sm'
            onClick={async () => {
              await api.post(
                `/api/user/affiliate/settlements/${settlement.id}/review`,
                { approved: true }
              )
              await Promise.all([refetchSettlements(), refetchAffiliateStats()])
            }}
          >
            {t('Approve')}
          </Button>
          <Button
            size='sm'
            variant='outline'
            onClick={async () => {
              await api.post(
                `/api/user/affiliate/settlements/${settlement.id}/review`,
                { approved: false }
              )
              await Promise.all([refetchSettlements(), refetchAffiliateStats()])
            }}
          >
            {t('Reject')}
          </Button>
        </>
      )}
      {isRoot && settlement.status === 'approved' && (
        <Button
          size='sm'
          onClick={async () => {
            await api.post(
              `/api/user/affiliate/settlements/${settlement.id}/review`,
              { paid: true }
            )
            await Promise.all([refetchSettlements(), refetchAffiliateStats()])
          }}
        >
          {t('Mark as paid')}
        </Button>
      )}
    </div>
  )
  const renderUserActions = (user: AffiliateUser, compact = false) => (
    <div className={compact ? 'grid grid-cols-2 gap-2' : 'flex gap-1'}>
      <Button
        size='sm'
        variant='outline'
        className={compact ? 'w-full' : undefined}
        onClick={() =>
          void navigate({
            to: '/affiliate/tasks/$userId',
            params: { userId: String(user.id) },
          })
        }
      >
        <ListChecks />
        {t('View tasks')}
      </Button>
      <Button
        size='sm'
        variant='outline'
        className={compact ? 'w-full' : undefined}
        onClick={() => {
          setAmount('')
          setDialog({ type: 'transfer', user })
        }}
      >
        {t('Transfer quota')}
      </Button>
      <Button
        size='sm'
        variant='outline'
        className={compact ? 'w-full' : undefined}
        onClick={() => openGroups(user)}
      >
        {t('Add groups')}
      </Button>
      <Button
        size='sm'
        variant='outline'
        className={compact ? 'col-span-2 w-full' : undefined}
        disabled={user.settlement_applied_today === true}
        title={
          user.settlement_applied_today
            ? t('Settlement application already submitted today')
            : undefined
        }
        onClick={() => {
          setSettlementPreview(null)
          setSettlementAttachments([])
          setDialog({ type: 'settlement', user })
          loadSettlementPreview(user, settlementEnd)
        }}
      >
        {user.settlement_applied_today
          ? t('Applied today')
          : t('Apply settlement')}
      </Button>
    </div>
  )
  let tableBody = users.map((user) => (
    <tr key={user.id} className='border-b align-middle'>
      <td className='p-3 font-mono tabular-nums'>{user.id}</td>
      <td className='p-3 font-medium'>{user.username}</td>
      <td className='max-w-56'>
        <Button
          variant='ghost'
          size='sm'
          className='h-auto max-w-full justify-start px-1 text-left'
          title={user.sales_remark || t('Add subordinate remark')}
          onClick={() => openRemark(user)}
        >
          <span className='truncate'>{user.sales_remark || '-'}</span>
          <Pencil className='ml-2 size-3.5 shrink-0' />
        </Button>
      </td>
      <td>{user.status === 1 ? t('Enabled') : t('Disabled')}</td>
      <td>{formatQuota(user.quota)}</td>
      <td>
        <Button
          variant='ghost'
          size='sm'
          onClick={() => setDialog({ type: 'consumption', user })}
        >
          {formatQuota(user.used_quota)}
          <BarChart3 className='ml-2 size-4' />
        </Button>
      </td>
      <td className='max-w-64 break-words'>{user.group}</td>
      <td>{user.role}</td>
      <td>{t('{{count}} invited', { count: user.aff_count })}</td>
      <td>{new Date(user.created_at * 1000).toLocaleString()}</td>
      <td>
        {user.last_login_at
          ? new Date(user.last_login_at * 1000).toLocaleString()
          : '-'}
      </td>
      <td>{renderUserActions(user)}</td>
    </tr>
  ))
  if (isLoading) {
    tableBody = [
      <tr key='loading'>
        <td className='p-3' colSpan={12}>
          {t('Loading...')}
        </td>
      </tr>,
    ]
  } else if (users.length === 0) {
    tableBody = [
      <tr key='empty'>
        <td className='text-muted-foreground p-8 text-center' colSpan={12}>
          {t('No direct subordinates')}
        </td>
      </tr>,
    ]
  }

  return (
    <>
      <SectionPageLayout>
        <SectionPageLayout.Title>
          {t('My direct subordinates')}
        </SectionPageLayout.Title>
        <SectionPageLayout.Content>
          <UserCurrencyNote />
          <div className='mb-4 flex min-w-0 items-center gap-2 rounded-md border px-3 py-2'>
            <span className='shrink-0 text-xs font-medium'>
              {t('Referral link')}
            </span>
            <Input
              value={affiliateLink}
              readOnly
              aria-label={t('Referral link')}
              placeholder={
                affiliateLinkLoading
                  ? t('Loading...')
                  : t('Referral link unavailable')
              }
              className='h-8 min-w-0 flex-1 font-mono text-xs'
            />
            {affiliateLink ? (
              <CopyButton
                value={affiliateLink}
                variant='outline'
                className='size-8 shrink-0'
                tooltip={t('Copy referral link')}
                aria-label={t('Copy referral link')}
              />
            ) : (
              <Button
                variant='outline'
                size='sm'
                disabled
                className='h-8 shrink-0'
              >
                {t('Copy')}
              </Button>
            )}
          </div>
          {isRoot && (
            <Tabs
              value={activeTab}
              onValueChange={setActiveTab}
              className='mb-4'
            >
              <TabsList>
                <TabsTrigger value='subordinates'>
                  {t('Direct subordinates')}
                </TabsTrigger>
                <TabsTrigger value='rules'>
                  {t('Sales commission rules')}
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}
          {isRoot && activeTab === 'rules' && (
            <div className='space-y-4'>
              <section className='space-y-3 rounded-md border p-4'>
                <h3 className='font-medium'>{t('Commission plans')}</h3>
                <div className='grid gap-3 md:grid-cols-[minmax(180px,1fr)_auto]'>
                  <Input
                    value={planName}
                    onChange={(event) => setPlanName(event.target.value)}
                    placeholder={t('Plan name')}
                  />
                  <label className='flex items-center gap-2 text-sm'>
                    <input
                      type='checkbox'
                      checked={planEnabled}
                      onChange={(event) => setPlanEnabled(event.target.checked)}
                    />
                    {t('Enabled')}
                  </label>
                </div>
                <div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-3'>
                  {(Array.isArray(groupsResponse?.data)
                    ? groupsResponse.data
                    : []
                  ).map((group: string) => (
                    <label
                      key={group}
                      className='grid grid-cols-[1fr_120px] items-center gap-2 text-sm'
                    >
                      <span>{group}</span>
                      <Input
                        type='number'
                        min='0'
                        max='50'
                        step='0.1'
                        value={planRates[group] || ''}
                        placeholder='0'
                        aria-label={t('Commission rate for {{group}}', {
                          group,
                        })}
                        onChange={(event) =>
                          setPlanRates((current) => ({
                            ...current,
                            [group]: event.target.value,
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className='flex gap-2'>
                  <Button onClick={saveCommissionPlan}>
                    {editingPlanId ? t('Save changes') : t('Save plan')}
                  </Button>
                  {editingPlanId && (
                    <Button
                      variant='outline'
                      onClick={() => {
                        setPlanName('')
                        setPlanRates({})
                        setEditingPlanId(null)
                        setPlanEnabled(true)
                      }}
                    >
                      {t('Cancel')}
                    </Button>
                  )}
                </div>
                <div className='grid gap-2 border-t pt-3 md:grid-cols-[minmax(220px,1fr)_minmax(180px,240px)_auto]'>
                  <div className='space-y-2'>
                    {assignmentSales ? (
                      <div className='flex h-9 items-center justify-between rounded-md border px-3 text-sm'>
                        <span>
                          {assignmentSales.display_name ||
                            assignmentSales.username}{' '}
                          ({assignmentSales.username}, #{assignmentSales.id})
                        </span>
                        <Button
                          size='sm'
                          variant='ghost'
                          onClick={() => setAssignmentSales(null)}
                        >
                          {t('Change')}
                        </Button>
                      </div>
                    ) : (
                      <div className='flex gap-2'>
                        <Input
                          value={ruleSalesSearch}
                          onChange={(event) =>
                            setRuleSalesSearch(event.target.value)
                          }
                          onKeyDown={(event) =>
                            event.key === 'Enter' && searchRuleSales()
                          }
                          placeholder={t('Search sales to assign')}
                        />
                        <Button variant='outline' onClick={searchRuleSales}>
                          {t('Search')}
                        </Button>
                      </div>
                    )}
                    {!assignmentSales && ruleSalesResults.length > 0 && (
                      <div className='max-h-40 overflow-auto rounded-md border'>
                        {ruleSalesResults.map((user: any) => (
                          <button
                            key={user.id}
                            type='button'
                            className='hover:bg-muted block w-full border-b p-2 text-left text-sm last:border-0'
                            onClick={() => {
                              setAssignmentSales(user)
                              setRuleSalesResults([])
                            }}
                          >
                            {user.display_name || user.username} (
                            {user.username}, #{user.id})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <Select
                    value={assignmentPlanId}
                    onValueChange={(value) => setAssignmentPlanId(value || '')}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={t('Select a plan')} />
                    </SelectTrigger>
                    <SelectContent>
                      {(commissionPlansData?.data || [])
                        .filter((entry: any) => entry.plan.enabled)
                        .map((entry: any) => (
                          <SelectItem
                            key={entry.plan.id}
                            value={String(entry.plan.id)}
                          >
                            {entry.plan.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <Button
                    onClick={assignCommissionPlan}
                    disabled={!assignmentSales || !assignmentPlanId}
                  >
                    {t('Assign plan')}
                  </Button>
                </div>
                <div className='space-y-3'>
                  {(commissionPlansData?.data || []).map((entry: any) => (
                    <div
                      key={entry.plan.id}
                      className='space-y-2 rounded-md border p-3'
                    >
                      <div className='flex flex-wrap items-center justify-between gap-2'>
                        <div>
                          <span className='font-medium'>{entry.plan.name}</span>
                          <span className='text-muted-foreground ml-2 text-xs'>
                            {entry.plan.enabled ? t('Enabled') : t('Disabled')}
                          </span>
                        </div>
                        <div className='flex gap-2'>
                          <Button
                            size='sm'
                            variant='outline'
                            onClick={() => {
                              setEditingPlanId(entry.plan.id)
                              setPlanName(entry.plan.name)
                              setPlanEnabled(entry.plan.enabled)
                              setPlanRates(
                                Object.fromEntries(
                                  entry.plan.rates.map((rate: any) => [
                                    rate.group_name,
                                    String(rate.rate_bps / 100),
                                  ])
                                )
                              )
                            }}
                          >
                            {t('Edit')}
                          </Button>
                          <Button
                            size='icon'
                            variant='ghost'
                            title={t('Delete plan')}
                            aria-label={t('Delete plan')}
                            onClick={() => removeCommissionPlan(entry.plan)}
                          >
                            <Trash2 className='size-4' />
                          </Button>
                        </div>
                      </div>
                      <div className='flex flex-wrap gap-2 text-sm'>
                        {entry.plan.rates
                          .filter((rate: any) => rate.enabled)
                          .map((rate: any) => (
                            <span
                              key={rate.group_name}
                              className='bg-muted rounded px-2 py-1'
                            >
                              {rate.group_name}:{' '}
                              {(rate.rate_bps / 100).toFixed(2)}%
                            </span>
                          ))}
                      </div>
                      <div className='flex flex-wrap gap-2 border-t pt-2'>
                        {(entry.assignments || []).map((sale: any) => (
                          <span
                            key={sale.sales_id}
                            className='inline-flex items-center gap-1 rounded border px-2 py-1 text-xs'
                          >
                            {sale.display_name || sale.username} (
                            {sale.username}, #{sale.sales_id})
                            <Button
                              size='icon'
                              variant='ghost'
                              className='size-6'
                              title={t('Remove assignment')}
                              aria-label={t('Remove assignment')}
                              onClick={() =>
                                removeCommissionAssignment(sale.sales_id)
                              }
                            >
                              <Trash2 className='size-3' />
                            </Button>
                          </span>
                        ))}
                        {(entry.assignments || []).length === 0 && (
                          <span className='text-muted-foreground text-xs'>
                            {t('No sales assigned')}
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
              {!isRoot && (
                <section className='space-y-3 rounded-md border p-4'>
                  <div className='font-medium'>
                    {editingRuleId
                      ? t('Edit commission rule')
                      : t('Add commission rule')}
                  </div>
                  <div className='grid gap-3 md:grid-cols-2'>
                    <div className='space-y-2'>
                      <label className='text-sm font-medium'>
                        {t('Sales user')}
                      </label>
                      {selectedRuleSales ? (
                        <div className='flex items-center justify-between rounded-md border px-3 py-2 text-sm'>
                          <span>
                            {selectedRuleSales.display_name ||
                              selectedRuleSales.username}{' '}
                            · {selectedRuleSales.username} · #
                            {selectedRuleSales.id}
                          </span>
                          <Button
                            size='sm'
                            variant='ghost'
                            onClick={() => {
                              setSelectedRuleSales(null)
                              setRuleSalesSearch('')
                            }}
                          >
                            {t('Change')}
                          </Button>
                        </div>
                      ) : (
                        <>
                          <div className='flex gap-2'>
                            <Input
                              value={ruleSalesSearch}
                              onChange={(e) =>
                                setRuleSalesSearch(e.target.value)
                              }
                              onKeyDown={(e) =>
                                e.key === 'Enter' && searchRuleSales()
                              }
                              placeholder={t(
                                'Search any user by ID, username, or display name'
                              )}
                            />
                            <Button variant='outline' onClick={searchRuleSales}>
                              {t('Search')}
                            </Button>
                          </div>
                          {ruleSalesResults.length > 0 && (
                            <div className='max-h-48 overflow-auto rounded-md border'>
                              {ruleSalesResults.map((u) => (
                                <button
                                  type='button'
                                  key={u.id}
                                  className='hover:bg-muted flex w-full items-center justify-between border-b p-2 text-left text-sm last:border-0'
                                  onClick={() => {
                                    setSelectedRuleSales(u)
                                    setRuleSalesSearch(
                                      `${u.display_name || u.username} (#${u.id})`
                                    )
                                    setRuleSalesResults([])
                                  }}
                                >
                                  <span>
                                    {u.display_name || u.username} ·{' '}
                                    {u.username} · #{u.id}
                                  </span>
                                  <span className='text-muted-foreground'>
                                    {t('Role {{role}}', { role: u.role })}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    <div className='space-y-2'>
                      <label className='text-sm font-medium'>
                        {t('Group')}
                      </label>
                      <select
                        className='border-input bg-background h-9 w-full rounded-md border px-3 text-sm'
                        value={ruleGroup}
                        onChange={(e) => setRuleGroup(e.target.value)}
                      >
                        <option value=''>{t('Select a group')}</option>
                        {(Array.isArray(groupsResponse?.data)
                          ? groupsResponse.data
                          : []
                        ).map((g: string) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className='space-y-2'>
                      <label className='text-sm font-medium'>
                        {t('Commission rate (%)')}
                      </label>
                      <Input
                        type='number'
                        min='0.1'
                        max='50'
                        step='0.1'
                        value={ruleRate}
                        onChange={(e) => setRuleRate(e.target.value)}
                      />
                      <p className='text-muted-foreground text-xs'>
                        {t('Rate must be between 0.1% and 50%')}
                      </p>
                    </div>
                    <label className='flex items-center gap-2 self-center text-sm'>
                      <input
                        type='checkbox'
                        checked={ruleEnabled}
                        onChange={(e) => setRuleEnabled(e.target.checked)}
                      />
                      {t('Enabled')}
                    </label>
                  </div>
                  <div className='flex gap-2'>
                    <Button onClick={saveRule}>
                      {editingRuleId ? t('Save changes') : t('Save rule')}
                    </Button>
                    {editingRuleId && (
                      <Button variant='outline' onClick={resetRuleForm}>
                        {t('Cancel')}
                      </Button>
                    )}
                  </div>
                </section>
              )}
              <section className='space-y-3 rounded-md border p-4'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <h3 className='font-medium'>
                    {t('Configured commission rules')}
                  </h3>
                  <Input
                    className='max-w-xs'
                    value={ruleFilter}
                    onChange={(e) => setRuleFilter(e.target.value)}
                    placeholder={t('Search sales or group')}
                  />
                </div>
                <div className='overflow-auto'>
                  <table className='w-full min-w-[720px] text-sm'>
                    <thead>
                      <tr className='border-b text-left'>
                        <th className='p-2'>{t('Sales user')}</th>
                        <th>{t('Group')}</th>
                        <th>{t('Commission rate')}</th>
                        <th>{t('Status')}</th>
                        <th>{t('Updated at')}</th>
                        <th>{t('Actions')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(adminRulesData?.data || [])
                        .filter((r: any) =>
                          `${r.sales_username} ${r.sales_display_name} ${r.sales_id} ${r.group_name}`
                            .toLowerCase()
                            .includes(ruleFilter.toLowerCase())
                        )
                        .map((r: any) => (
                          <tr key={r.id} className='border-b'>
                            <td className='p-2'>
                              {r.sales_display_name || r.sales_username} ·{' '}
                              {r.sales_username} · #{r.sales_id}
                            </td>
                            <td>{r.group_name}</td>
                            <td>{(r.rate_bps / 100).toFixed(2)}%</td>
                            <td>{r.enabled ? t('Enabled') : t('Disabled')}</td>
                            <td>
                              {r.updated_at
                                ? new Date(r.updated_at * 1000).toLocaleString()
                                : '-'}
                            </td>
                            <td>
                              <Button
                                size='sm'
                                variant='outline'
                                onClick={() => beginEditRule(r)}
                              >
                                {t('Edit')}
                              </Button>
                              <Button
                                size='icon'
                                variant='ghost'
                                title={t('Delete legacy rule')}
                                aria-label={t('Delete legacy rule')}
                                onClick={() => removeLegacyRule(r.id)}
                              >
                                <Trash2 className='size-4' />
                              </Button>
                            </td>
                          </tr>
                        ))}
                      {(adminRulesData?.data || []).length === 0 && (
                        <tr>
                          <td
                            colSpan={6}
                            className='text-muted-foreground p-6 text-center'
                          >
                            {t('No commission rules')}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <p className='text-muted-foreground text-xs'>
                  {t('Rule changes only apply to new settlement applications.')}
                </p>
              </section>
            </div>
          )}
          {(!isRoot || activeTab === 'subordinates') && (
            <>
              {!isRoot && (
                <section className='mb-4 rounded-md border p-4'>
                  <h3 className='mb-2 font-medium'>
                    {t('My commission rates')}
                  </h3>
                  {(rulesData?.data || []).length ? (
                    <div className='flex flex-wrap gap-2'>
                      {(rulesData?.data || [])
                        .filter((r: any) => r.enabled)
                        .map((r: any) => (
                          <div
                            key={r.id}
                            className='bg-muted rounded-md px-3 py-2 text-sm'
                          >
                            <span className='font-medium'>{r.group_name}</span>
                            <span className='ml-2'>
                              {(r.rate_bps / 100).toFixed(2)}%
                            </span>
                          </div>
                        ))}
                    </div>
                  ) : (
                    <p className='text-muted-foreground text-sm'>
                      {t(
                        'No commission rules are configured for you. Please contact the root administrator.'
                      )}
                    </p>
                  )}
                  <p className='text-muted-foreground mt-2 text-xs'>
                    {t(
                      'Only configured active groups are included in settlement applications.'
                    )}
                  </p>
                </section>
              )}
              {isRoot && (
                <div className='mb-3 flex flex-wrap items-center justify-between gap-2'>
                  <span className='text-muted-foreground text-sm'>
                    {t('Statistics scope')}
                  </span>
                  <Select
                    value={statsSalesID}
                    onValueChange={(value) => {
                      setStatsSalesID(value || 'all')
                      setSettlementsPage(1)
                    }}
                  >
                    <SelectTrigger className='w-full sm:w-72'>
                      <SelectValue placeholder={t('All sales')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='all'>{t('All sales')}</SelectItem>
                      {(settlementSalesResponse?.data || []).map(
                        (sale: {
                          id: number
                          username: string
                          display_name: string
                        }) => (
                          <SelectItem key={sale.id} value={String(sale.id)}>
                            {sale.display_name || sale.username} ·{' '}
                            {sale.username} · #{sale.id}
                          </SelectItem>
                        )
                      )}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <section className='mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6'>
                {[
                  [
                    t('Direct subordinates'),
                    String(statsResponse?.data?.direct_subordinates || 0),
                  ],
                  [
                    t('Total consumption'),
                    formatQuota(statsResponse?.data?.total_consumption || 0),
                  ],
                  [
                    t('Approved and paid commission'),
                    formatQuota(
                      statsResponse?.data?.total_settled_commission || 0
                    ),
                  ],
                  [
                    t('Paid commission'),
                    formatQuota(statsResponse?.data?.paid_commission || 0),
                  ],
                  [
                    t('Pending review'),
                    formatQuota(statsResponse?.data?.pending_commission || 0),
                  ],
                  [
                    t('Awaiting payment'),
                    formatQuota(statsResponse?.data?.approved_commission || 0),
                  ],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className='min-w-0 rounded-md border p-3 sm:p-4'
                  >
                    <div className='text-muted-foreground truncate text-xs sm:text-sm'>
                      {label}
                    </div>
                    <div className='mt-1 text-lg font-semibold break-words tabular-nums sm:text-xl'>
                      {value}
                    </div>
                  </div>
                ))}
              </section>
              <div className='mb-4 flex flex-wrap items-center gap-2'>
                <div className='flex min-w-56 flex-1 gap-2'>
                  <Input
                    value={keyword}
                    onChange={(event) => setKeyword(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        setFilter(keyword.trim())
                        setUsersPage(1)
                      }
                    }}
                    placeholder={t(
                      'Search username, user ID, or subordinate remark'
                    )}
                  />
                  <Button
                    onClick={() => {
                      setFilter(keyword.trim())
                      setUsersPage(1)
                    }}
                  >
                    {t('Search')}
                  </Button>
                </div>
                {!isRoot && (
                  <div className='flex flex-wrap items-center gap-2 sm:ml-auto'>
                    <span className='text-muted-foreground text-xs'>
                      {settlementBatchStatusResponse?.data
                        ? t('Batch settlement remaining this week: {{remaining}} / {{limit}}', {
                            remaining:
                              settlementBatchStatusResponse.data.weekly_remaining,
                            limit:
                              settlementBatchStatusResponse.data.weekly_limit,
                          })
                        : t('Loading batch settlement limit...')}
                    </span>
                    <Button
                      size='sm'
                      disabled={
                        !settlementBatchStatusResponse?.success ||
                        (settlementBatchStatusResponse.data?.weekly_remaining ??
                          0) <= 0 ||
                        batchSettlementLoading ||
                        batchSettlementSubmitting
                      }
                      onClick={() => {
                        setSettlementAttachments([])
                        setBatchSettlementPreview(null)
                        setBatchSettlementResult(null)
                        setBatchSettlementOpen(true)
                        void loadBatchSettlementPreview(settlementEnd)
                        void refetchSettlementBatchStatus()
                      }}
                    >
                      {t('Batch apply settlement')}
                    </Button>
                  </div>
                )}
              </div>
              <div className='hidden overflow-auto rounded-md border lg:block'>
                <table className='w-full min-w-[1320px] text-sm'>
                  <thead>
                    <tr className='border-b text-left'>
                      <th className='p-3'>{t('User ID')}</th>
                      <th className='p-3'>{t('Username')}</th>
                      <th>{t('Subordinate remark')}</th>
                      <th>{t('Status')}</th>
                      <th>{t('Quota')}</th>
                      <th>{t('Consumption')}</th>
                      <th>{t('Group')}</th>
                      <th>{t('Role')}</th>
                      <th>{t('Invitation information')}</th>
                      <th>{t('Created at')}</th>
                      <th>{t('Last login')}</th>
                      <th>{t('Actions')}</th>
                    </tr>
                  </thead>
                  <tbody>{tableBody}</tbody>
                </table>
              </div>
              <div className='space-y-3 lg:hidden'>
                {isLoading && (
                  <div className='text-muted-foreground rounded-md border p-6 text-center'>
                    {t('Loading...')}
                  </div>
                )}
                {!isLoading && users.length === 0 && (
                  <div className='text-muted-foreground rounded-md border p-6 text-center'>
                    {t('No direct subordinates')}
                  </div>
                )}
                {!isLoading &&
                  users.length > 0 &&
                  users.map((user) => (
                    <article
                      key={user.id}
                      className='space-y-3 rounded-lg border p-3'
                    >
                      <div className='flex items-start justify-between gap-3'>
                        <div className='min-w-0'>
                          <div className='font-semibold break-all'>
                            {user.display_name || user.username}
                          </div>
                          <div className='text-muted-foreground text-xs break-all'>
                            {user.display_name && `${user.username} · `}
                            {t('User ID')}: {user.id}
                          </div>
                        </div>
                        <span className='shrink-0 rounded-full border px-2 py-1 text-xs'>
                          {user.status === 1 ? t('Enabled') : t('Disabled')}
                        </span>
                      </div>
                      <div className='grid grid-cols-2 gap-2'>
                        <div className='bg-muted/40 rounded-md p-2'>
                          <div className='text-muted-foreground text-xs'>
                            {t('Quota')}
                          </div>
                          <div className='font-medium'>
                            {formatQuota(user.quota)}
                          </div>
                        </div>
                        <div className='bg-muted/40 rounded-md p-2'>
                          <div className='text-muted-foreground text-xs'>
                            {t('Consumption')}
                          </div>
                          <Button
                            variant='ghost'
                            size='sm'
                            className='h-auto p-0 font-medium'
                            onClick={() =>
                              setDialog({ type: 'consumption', user })
                            }
                          >
                            {formatQuota(user.used_quota)}
                            <BarChart3 className='ml-1 size-4' />
                          </Button>
                        </div>
                      </div>
                      <div className='text-sm break-all'>
                        <span className='text-muted-foreground'>
                          {t('Group')}:
                        </span>{' '}
                        {user.group || '-'}
                      </div>
                      <button
                        type='button'
                        className='bg-muted/30 hover:bg-muted/60 flex w-full items-start justify-between gap-2 rounded-md p-2 text-left text-sm'
                        onClick={() => openRemark(user)}
                      >
                        <span className='min-w-0'>
                          <span className='text-muted-foreground block text-xs'>
                            {t('Subordinate remark')}
                          </span>
                          <span className='block break-words'>
                            {user.sales_remark || '-'}
                          </span>
                        </span>
                        <Pencil className='mt-0.5 size-4 shrink-0' />
                      </button>
                      <div className='grid grid-cols-2 gap-x-3 gap-y-1 text-xs'>
                        <div>
                          <span className='text-muted-foreground'>
                            {t('Role')}:
                          </span>{' '}
                          {user.role}
                        </div>
                        <div>
                          <span className='text-muted-foreground'>
                            {t('Invitation information')}:
                          </span>{' '}
                          {t('{{count}} invited', { count: user.aff_count })}
                        </div>
                        <div className='col-span-2'>
                          <span className='text-muted-foreground'>
                            {t('Created at')}:
                          </span>{' '}
                          {new Date(user.created_at * 1000).toLocaleString()}
                        </div>
                        <div className='col-span-2'>
                          <span className='text-muted-foreground'>
                            {t('Last login')}:
                          </span>{' '}
                          {user.last_login_at
                            ? new Date(
                                user.last_login_at * 1000
                              ).toLocaleString()
                            : '-'}
                        </div>
                      </div>
                      {renderUserActions(user, true)}
                    </article>
                  ))}
              </div>
              {usersTotal > AFFILIATE_USER_PAGE_SIZE && (
                <div className='mt-4 flex flex-wrap items-center justify-between gap-2'>
                  <span className='text-muted-foreground text-sm'>
                    {t('Page {{current}} of {{total}}', {
                      current: usersPage,
                      total: usersPageCount,
                    })}{' '}
                    · {t('{{count}} records', { count: usersTotal })}
                  </span>
                  <div className='flex gap-2'>
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={usersPage <= 1}
                      onClick={() => setUsersPage((page) => page - 1)}
                    >
                      <ChevronLeft />
                      {t('Previous page')}
                    </Button>
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={usersPage >= usersPageCount}
                      onClick={() => setUsersPage((page) => page + 1)}
                    >
                      {t('Next page')}
                      <ChevronRight />
                    </Button>
                  </div>
                </div>
              )}
              <div className='mt-5 mb-4 rounded-md border p-3'>
                <div className='mb-2 font-medium'>
                  {t('Settlement applications')}
                  {isRoot && (
                    <span className='text-muted-foreground ml-2 text-xs font-normal'>
                      {statsSalesID === 'all'
                        ? t('All sales')
                        : (settlementSalesResponse?.data || []).find(
                            (sale: { id: number }) =>
                              String(sale.id) === statsSalesID
                          )?.username || `#${statsSalesID}`}
                    </span>
                  )}
                </div>
                {settlements.length === 0 ? (
                  <div className='text-muted-foreground text-sm'>
                    {t('No settlement applications')}
                  </div>
                ) : (
                  <>
                    <div className='hidden overflow-x-auto md:block'>
                      <table className='w-full min-w-[980px] text-sm'>
                        <thead>
                          <tr className='border-b text-left'>
                            <th className='px-3 py-2'>{t('Application ID')}</th>
                            <th className='px-3 py-2'>{t('Target user')}</th>
                            {isRoot && (
                              <th className='px-3 py-2'>{t('Sales user')}</th>
                            )}
                            <th className='px-3 py-2'>{t('Created at')}</th>
                            <th className='px-3 py-2'>{t('Commission')}</th>
                            <th className='px-3 py-2'>{t('Status')}</th>
                            <th className='px-3 py-2 text-right'>
                              {t('Actions')}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {settlements.map((a: any) => (
                            <tr key={a.id} className='border-b last:border-b-0'>
                              <td className='px-3 py-2 font-mono whitespace-nowrap tabular-nums'>
                                #{a.id}
                              </td>
                              <td className='px-3 py-2 whitespace-nowrap'>
                                <div className='font-medium'>
                                  {a.target_display_name ||
                                    a.target_username ||
                                    `#${a.target_user_id}`}
                                </div>
                                {a.target_display_name && a.target_username && (
                                  <div className='text-muted-foreground text-xs'>
                                    {a.target_username}
                                  </div>
                                )}
                              </td>
                              {isRoot && (
                                <td className='px-3 py-2 whitespace-nowrap'>
                                  <div className='font-medium'>
                                    {a.sales_display_name ||
                                      a.sales_username ||
                                      `#${a.sales_id}`}
                                  </div>
                                  {a.sales_display_name && a.sales_username && (
                                    <div className='text-muted-foreground text-xs'>
                                      {a.sales_username}
                                    </div>
                                  )}
                                </td>
                              )}
                              <td className='px-3 py-2 whitespace-nowrap'>
                                {new Date(a.created_at * 1000).toLocaleString()}
                              </td>
                              <td className='px-3 py-2 font-medium whitespace-nowrap tabular-nums'>
                                {formatQuota(a.total_commission)}
                              </td>
                              <td className='px-3 py-2 whitespace-nowrap'>
                                {t(`Settlement ${a.status}`)}
                              </td>
                              <td className='px-3 py-2'>
                                {renderSettlementActions(a)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className='space-y-2 text-sm md:hidden'>
                      {settlements.map((a: any) => (
                        <div
                          key={a.id}
                          className='space-y-3 rounded-md border p-3'
                        >
                          <div>
                            <div className='font-medium'>
                              #{a.id} ·{' '}
                              {a.target_display_name ||
                                a.target_username ||
                                `#${a.target_user_id}`}
                            </div>
                            {a.target_display_name && a.target_username && (
                              <div className='text-muted-foreground text-xs'>
                                {t('Username')}: {a.target_username}
                              </div>
                            )}
                            {isRoot && (
                              <div className='text-muted-foreground text-xs'>
                                {t('Sales user')}:{' '}
                                {a.sales_display_name ||
                                  a.sales_username ||
                                  `#${a.sales_id}`}
                                {a.sales_display_name &&
                                  a.sales_username &&
                                  ` · ${t('Username')}: ${a.sales_username}`}
                              </div>
                            )}
                            <div className='text-muted-foreground text-xs'>
                              {t('Created at')}:{' '}
                              {new Date(a.created_at * 1000).toLocaleString(
                                undefined,
                                {
                                  year: 'numeric',
                                  month: '2-digit',
                                  day: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                }
                              )}
                            </div>
                          </div>
                          <span>
                            {formatQuota(a.total_commission)} ·{' '}
                            {t(`Settlement ${a.status}`)}
                          </span>
                          <div className='flex flex-wrap gap-1'>
                            <Button
                              size='sm'
                              variant='outline'
                              onClick={() => setSelectedSettlement(a)}
                            >
                              {t('View details')}
                            </Button>
                            <Button
                              size='sm'
                              variant='outline'
                              onClick={() => openSettlementConsumption(a)}
                            >
                              <BarChart3 className='mr-1 size-4' />
                              {t('View user consumption')}
                            </Button>
                            {isRoot && a.status === 'pending' && (
                              <>
                                <Button
                                  size='sm'
                                  onClick={async () => {
                                    await api.post(
                                      `/api/user/affiliate/settlements/${a.id}/review`,
                                      { approved: true }
                                    )
                                    await Promise.all([
                                      refetchSettlements(),
                                      refetchAffiliateStats(),
                                    ])
                                  }}
                                >
                                  {t('Approve')}
                                </Button>
                                <Button
                                  size='sm'
                                  variant='outline'
                                  onClick={async () => {
                                    await api.post(
                                      `/api/user/affiliate/settlements/${a.id}/review`,
                                      { approved: false }
                                    )
                                    await Promise.all([
                                      refetchSettlements(),
                                      refetchAffiliateStats(),
                                    ])
                                  }}
                                >
                                  {t('Reject')}
                                </Button>
                              </>
                            )}
                            {isRoot && a.status === 'approved' && (
                              <Button
                                size='sm'
                                onClick={async () => {
                                  await api.post(
                                    `/api/user/affiliate/settlements/${a.id}/review`,
                                    { paid: true }
                                  )
                                  await Promise.all([
                                    refetchSettlements(),
                                    refetchAffiliateStats(),
                                  ])
                                }}
                              >
                                {t('Mark as paid')}
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              {settlementsTotal > AFFILIATE_SETTLEMENT_PAGE_SIZE && (
                <div className='mb-5 flex flex-wrap items-center justify-between gap-2'>
                  <span className='text-muted-foreground text-sm'>
                    {t('Page {{current}} of {{total}}', {
                      current: settlementsPage,
                      total: settlementsPageCount,
                    })}{' '}
                    · {t('{{count}} records', { count: settlementsTotal })}
                  </span>
                  <div className='flex gap-2'>
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={settlementsPage <= 1}
                      onClick={() => setSettlementsPage((page) => page - 1)}
                    >
                      <ChevronLeft />
                      {t('Previous page')}
                    </Button>
                    <Button
                      variant='outline'
                      size='sm'
                      disabled={settlementsPage >= settlementsPageCount}
                      onClick={() => setSettlementsPage((page) => page + 1)}
                    >
                      {t('Next page')}
                      <ChevronRight />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </SectionPageLayout.Content>
      </SectionPageLayout>

      <Dialog
        open={remarkUser !== null}
        onOpenChange={(open) => !open && setRemarkUser(null)}
        title={t('Edit subordinate remark')}
        description={
          remarkUser
            ? `${remarkUser.display_name || remarkUser.username} · ID ${remarkUser.id}`
            : undefined
        }
        contentHeight='auto'
        footer={
          <>
            <Button variant='outline' onClick={() => setRemarkUser(null)}>
              {t('Cancel')}
            </Button>
            <Button disabled={submitting} onClick={saveRemark}>
              {submitting ? t('Saving...') : t('Save')}
            </Button>
          </>
        }
      >
        <div className='space-y-2'>
          <Textarea
            value={remarkValue}
            maxLength={500}
            rows={5}
            placeholder={t(
              'Add a private remark for managing this subordinate'
            )}
            onChange={(event) => setRemarkValue(event.target.value)}
          />
          <div className='text-muted-foreground text-right text-xs tabular-nums'>
            {remarkValue.length}/500
          </div>
        </div>
      </Dialog>

      {dialog?.type === 'consumption' && (
        <UserConsumptionDialog
          user={toUser(dialog.user)}
          open
          onOpenChange={(open) => !open && setDialog(null)}
          loadConsumption={loadConsumption}
        />
      )}

      {selectedSettlement && (
        <Dialog
          open
          onOpenChange={(open) => !open && setSelectedSettlement(null)}
          title={t('Settlement application details')}
          description={`#${selectedSettlement.id} · ${selectedSettlement.target_display_name || selectedSettlement.target_username || `#${selectedSettlement.target_user_id}`}`}
          contentClassName='sm:max-w-3xl'
        >
          <div className='space-y-4 text-sm'>
            <div className='grid gap-3 rounded-md border p-3 sm:grid-cols-2'>
              <div>
                <span className='text-muted-foreground'>
                  {t('Sales user')}:
                </span>{' '}
                {selectedSettlement.sales_display_name ||
                  selectedSettlement.sales_username ||
                  `#${selectedSettlement.sales_id}`}
              </div>
              <div>
                <span className='text-muted-foreground'>
                  {t('Target user')}:
                </span>{' '}
                {selectedSettlement.target_display_name ||
                  selectedSettlement.target_username ||
                  `#${selectedSettlement.target_user_id}`}
              </div>
              <div>
                <span className='text-muted-foreground'>
                  {t('Settlement period')}:
                </span>{' '}
                {selectedSettlement.start_at > 0
                  ? new Date(selectedSettlement.start_at * 1000).toLocaleString(
                      undefined,
                      {
                        year: 'numeric',
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      }
                    )
                  : t('All available history')}{' '}
                –{' '}
                {new Date(selectedSettlement.end_at * 1000).toLocaleString(
                  undefined,
                  {
                    year: 'numeric',
                    month: '2-digit',
                    day: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  }
                )}
              </div>
              <div>
                <span className='text-muted-foreground'>{t('Status')}:</span>{' '}
                {t(`Settlement ${selectedSettlement.status}`)}
              </div>
              <div>
                <span className='text-muted-foreground'>
                  {t('Created at')}:
                </span>{' '}
                {new Date(
                  selectedSettlement.created_at * 1000
                ).toLocaleString()}
              </div>
              {selectedSettlement.review_comment && (
                <div>
                  <span className='text-muted-foreground'>
                    {t('Review comment')}:
                  </span>{' '}
                  {selectedSettlement.review_comment}
                </div>
              )}
              {selectedSettlement.remark && (
                <div className='sm:col-span-2'>
                  <span className='text-muted-foreground'>
                    {t('Calculation remark')}:
                  </span>
                  <p className='mt-1 whitespace-pre-wrap'>
                    {selectedSettlement.remark}
                  </p>
                </div>
              )}
            </div>
            <div className='rounded-md border p-3'>
              <div className='mb-2 font-medium'>
                {t('Settlement breakdown')}
              </div>
              {(selectedSettlement.items || []).map((item: any) => (
                <div
                  key={item.id || item.group_name}
                  className='flex justify-between gap-3 border-b py-2 last:border-0'
                >
                  <span>
                    {item.group_name} · {(item.rate_bps / 100).toFixed(2)}%
                  </span>
                  <span>
                    {formatQuota(item.quota)} → {formatQuota(item.commission)}
                  </span>
                </div>
              ))}
              <div className='flex justify-between pt-2 font-semibold'>
                <span>{t('Total')}</span>
                <span>{formatQuota(selectedSettlement.total_commission)}
                  {isUserUSDDisplay() && <span className='block text-xs text-muted-foreground'>{t('Settlement amount (CNY)')}: {formatSettlementQuota(selectedSettlement.total_commission)}</span>}
                </span>
              </div>
            </div>
            {(selectedSettlement.payment_type ||
              selectedSettlement.payment_note) && (
              <div>
                <span className='text-muted-foreground'>
                  {t('Payment method')}:
                </span>{' '}
                {[
                  selectedSettlement.payment_type,
                  selectedSettlement.payment_note,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
            )}
            {(selectedSettlement.attachment_urls || []).length > 0 && (
              <div>
                <div className='mb-2 font-medium'>
                  {t('Payment method image')}
                </div>
                <div className='flex flex-wrap gap-2'>
                  {selectedSettlement.attachment_urls.map((url: string) => (
                    <a key={url} href={url} target='_blank' rel='noreferrer'>
                      <img
                        src={url}
                        alt={t('Payment method image')}
                        className='h-28 w-28 rounded border object-cover'
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}
            <Button
              variant='outline'
              onClick={() => {
                setSettlementConsumption({
                  id: selectedSettlement.id,
                  user: {
                    id: selectedSettlement.target_user_id,
                    username:
                      selectedSettlement.target_username ||
                      `#${selectedSettlement.target_user_id}`,
                    display_name: selectedSettlement.target_display_name || '',
                  },
                })
                setSelectedSettlement(null)
              }}
            >
              {t('View user consumption')}
            </Button>
          </div>
        </Dialog>
      )}

      {settlementConsumption && (
        <UserConsumptionDialog
          user={
            {
              id: settlementConsumption.user.id,
              username: settlementConsumption.user.username,
              display_name: settlementConsumption.user.display_name,
              request_count: 0,
            } as User
          }
          open
          onOpenChange={(open) => !open && setSettlementConsumption(null)}
          loadConsumption={loadSettlementConsumption}
        />
      )}

      <Dialog
        open={batchSettlementOpen}
        onOpenChange={(open) => {
          if (batchSettlementSubmitting) return
          setBatchSettlementOpen(open)
          if (!open) {
            setBatchSettlementPreview(null)
            setBatchSettlementResult(null)
          }
        }}
        title={t('Batch apply settlement')}
        description={t(
          'Creates a separate settlement application for every eligible subordinate across all pages.'
        )}
        contentClassName='sm:max-w-3xl'
        footer={
          batchSettlementResult ? (
            <Button onClick={() => setBatchSettlementOpen(false)}>
              {t('Close')}
            </Button>
          ) : (
            <Button
              onClick={submitBatchSettlement}
              disabled={
                batchSettlementLoading ||
                batchSettlementSubmitting ||
                !batchSettlementPreview ||
                batchSettlementPreview.eligible_count <= 0 ||
                (settlementBatchStatusResponse?.data?.weekly_remaining ?? 0) <=
                  0
              }
            >
              {batchSettlementSubmitting
                ? t('Submitting...')
                : t('Submit batch settlement')}
            </Button>
          )
        }
      >
        <div className='space-y-4'>
          {!batchSettlementResult && (
            <>
              <div className='grid gap-3 sm:grid-cols-[minmax(180px,1fr)_auto] sm:items-end'>
                <label className='space-y-1'>
                  <span className='text-sm font-medium'>
                    {t('Settlement end date')}
                  </span>
                  <Input
                    type='date'
                    max={getYesterdayShanghaiDate()}
                    value={settlementEnd}
                    disabled={batchSettlementSubmitting}
                    onChange={(event) => {
                      setSettlementEnd(event.target.value)
                      void loadBatchSettlementPreview(event.target.value)
                    }}
                  />
                </label>
                <p className='text-muted-foreground text-xs'>
                  {t('Batch settlement remaining this week: {{remaining}} / {{limit}}', {
                    remaining:
                      settlementBatchStatusResponse?.data?.weekly_remaining ??
                      0,
                    limit:
                      settlementBatchStatusResponse?.data?.weekly_limit ?? 2,
                  })}
                </p>
              </div>
              <div className='bg-muted/30 text-muted-foreground rounded-md border p-3 text-xs'>
                {t(
                  'The calculation remark and uploaded images below will be copied to every application created in this batch.'
                )}
                <p className='mt-1'>
                  {t(
                    "Submitting a batch uses one of this week's two batch runs."
                  )}
                </p>
              </div>
              {batchSettlementLoading && (
                <div className='text-muted-foreground rounded-md border p-6 text-center text-sm'>
                  {t('Loading batch settlement preview...')}
                </div>
              )}
              {!batchSettlementLoading && batchSettlementPreview && (
                <>
                  <div className='grid grid-cols-2 gap-2 sm:grid-cols-4'>
                    {[
                      [
                        t('Eligible subordinates'),
                        batchSettlementPreview.eligible_count,
                      ],
                      [
                        t('Already applied today'),
                        batchSettlementPreview.skipped_today_count,
                      ],
                      [
                        t('No eligible consumption'),
                        batchSettlementPreview.no_eligible_count,
                      ],
                      [
                        t('Estimated total commission'),
                        formatQuota(batchSettlementPreview.total_commission),
                      ],
                    ].map(([label, value]) => (
                      <div key={String(label)} className='bg-muted/30 rounded-md border p-2.5'>
                        <div className='text-muted-foreground text-xs'>
                          {label}
                        </div>
                        <div className='mt-1 font-semibold tabular-nums'>
                          {value}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className='max-h-52 overflow-auto rounded-md border'>
                    {batchSettlementPreview.users.length > 0 ? (
                      batchSettlementPreview.users.map((user) => (
                        <div
                          key={user.user_id}
                          className='flex items-center justify-between gap-3 border-b px-3 py-2 text-sm last:border-b-0'
                        >
                          <span className='min-w-0 truncate'>
                            {user.display_name || user.username}{' '}
                            <span className='text-muted-foreground text-xs'>
                              #{user.user_id}
                            </span>
                          </span>
                          {user.status === 'eligible' ? (
                            <span className='shrink-0 font-medium tabular-nums'>
                              {formatQuota(user.total_commission ?? 0)}
                            </span>
                          ) : (
                            <span className='text-muted-foreground shrink-0 text-xs'>
                              {getBatchPreviewStatusLabel(
                                user.status,
                                user.reason,
                                t
                              )}
                            </span>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className='text-muted-foreground p-4 text-center text-sm'>
                        {t('No eligible subordinates for batch settlement')}
                      </p>
                    )}
                  </div>
                  <label className='block space-y-1'>
                    <span className='text-sm font-medium'>
                      {t('Calculation remark')}
                    </span>
                    <Textarea
                      value={settlementRemark}
                      maxLength={2000}
                      rows={3}
                      onChange={(event) => setSettlementRemark(event.target.value)}
                      placeholder={t('Enter calculation remark')}
                    />
                  </label>
                  <div className='space-y-1'>
                    <label className='text-sm font-medium'>
                      {t('Payment method image')}
                    </label>
                    <Input
                      type='file'
                      accept='image/*'
                      multiple
                      disabled={batchSettlementSubmitting}
                      onChange={async (event) => {
                        const files = [...(event.target.files || [])].slice(0, 3)
                        const keys: string[] = []
                        for (const file of files) {
                          if (file.size > 10 * 1024 * 1024) {
                            toast.error(t('Attachment exceeds 10 MB'))
                            continue
                          }
                          const body = new FormData()
                          body.append('file', file)
                          const response = await api.post(
                            '/api/user/affiliate/settlement-attachments/upload',
                            body,
                            {
                              headers: {
                                'Content-Type': 'multipart/form-data',
                              },
                            }
                          )
                          if (response.data.success) {
                            keys.push(response.data.data.object_key)
                          }
                        }
                        setSettlementAttachments(keys)
                      }}
                    />
                    <p className='text-muted-foreground text-xs'>
                      {t('Optional, up to 3 images, 10 MB each')}
                    </p>
                  </div>
                </>
              )}
            </>
          )}
          {batchSettlementResult && (
            <div className='space-y-3'>
              <div className='grid grid-cols-3 gap-2'>
                {[
                  [t('Created applications'), batchSettlementResult.created_count],
                  [t('Skipped'), batchSettlementResult.skipped_count],
                  [t('Failed'), batchSettlementResult.failed_count],
                ].map(([label, value]) => (
                  <div key={String(label)} className='bg-muted/30 rounded-md border p-3 text-center'>
                    <div className='text-muted-foreground text-xs'>{label}</div>
                    <div className='mt-1 text-lg font-semibold tabular-nums'>
                      {value}
                    </div>
                  </div>
                ))}
              </div>
              <div className='max-h-72 overflow-auto rounded-md border'>
                {batchSettlementResult.results.map((result) => (
                  <div
                    key={result.user_id}
                    className='flex items-start justify-between gap-3 border-b px-3 py-2 text-sm last:border-b-0'
                  >
                    <span className='min-w-0 break-all'>
                      {result.display_name || result.username}{' '}
                      <span className='text-muted-foreground text-xs'>
                        #{result.user_id}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-xs ${getBatchResultClassName(result.status)}`}
                    >
                      {getBatchResultLabel(result, t)}
                    </span>
                  </div>
                ))}
              </div>
              <p className='text-muted-foreground text-xs'>
                {t('Batch settlement remaining this week: {{remaining}} / {{limit}}', {
                  remaining: batchSettlementResult.weekly_remaining,
                  limit:
                    settlementBatchStatusResponse?.data?.weekly_limit ?? 2,
                })}
              </p>
            </div>
          )}
        </div>
      </Dialog>

      <Dialog
        open={dialog?.type === 'transfer'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('Transfer quota')}
        description={dialog?.user.username}
        footer={
          <Button onClick={transferQuota} disabled={submitting || !amount}>
            {t('Confirm transfer')}
          </Button>
        }
      >
        <div className='space-y-2'>
          <label className='text-sm font-medium'>{t('Transfer amount')} ({getSettlementCurrencyLabel()})</label>
          <Input
            type='number'
            min='0'
            step='0.000001'
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder={t('Enter transfer amount')}
          />
          <p className='text-muted-foreground text-xs'>
            {t(
              'The amount is deducted from your balance and credited to the subordinate.'
            )}
          </p>
        </div>
      </Dialog>

      <Dialog
        open={dialog?.type === 'settlement'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('Apply settlement')}
        description={dialog?.user.username}
        contentClassName='sm:max-w-3xl'
        footer={
          <Button
            onClick={submitSettlement}
            disabled={submitting || !settlementPreview?.items?.length}
          >
            {t('Submit settlement')}
          </Button>
        }
      >
        <div className='space-y-4'>
          <div>
            <label className='text-sm font-medium'>
              {t('Settlement end date')}
            </label>
            <Input
              type='date'
              max={getYesterdayShanghaiDate()}
              value={settlementEnd}
              onChange={(e) => {
                setSettlementEnd(e.target.value)
                if (dialog?.type === 'settlement') {
                  loadSettlementPreview(dialog.user, e.target.value)
                }
              }}
            />
          </div>
          {settlementPreview?.items?.length ? (
            <div className='rounded border p-3'>
              <div className='mb-2 text-sm font-medium'>
                {t('Eligible group consumption')}
              </div>
              {settlementPreview.items.map((item: any) => (
                <div
                  key={item.group_name}
                  className='flex justify-between border-b py-2 text-sm'
                >
                  <span>
                    {item.group_name} · {item.rate_bps / 100}%
                  </span>
                  <span>
                    {formatQuota(item.quota)} → {formatQuota(item.commission)}
                  </span>
                </div>
              ))}
              <div className='pt-2 text-right font-semibold'>
                {t('Total')}: {formatQuota(settlementPreview.total_commission)}
                {isUserUSDDisplay() && <p className='text-muted-foreground text-xs'>{t('Settlement amount (CNY)')}: {formatSettlementQuota(settlementPreview.total_commission)}</p>}
              </div>
            </div>
          ) : (
            <p className='text-muted-foreground text-sm'>
              {t('No eligible consumption')}
            </p>
          )}
          <div>
            <label className='text-sm font-medium'>
              {t('Calculation remark')}
            </label>
            <textarea
              className='border-input bg-background min-h-24 w-full rounded-md border p-2 text-sm'
              value={settlementRemark}
              onChange={(e) => setSettlementRemark(e.target.value)}
              placeholder={t('Enter calculation remark')}
            />
          </div>
          <div>
            <label className='text-sm font-medium'>
              {t('Payment method image')}
            </label>
            <Input
              type='file'
              accept='image/*'
              multiple
              onChange={async (e) => {
                const files = [...(e.target.files || [])].slice(0, 3)
                const keys: string[] = []
                for (const file of files) {
                  if (file.size > 10 * 1024 * 1024) {
                    toast.error(t('Attachment exceeds 10 MB'))
                    continue
                  }
                  const body = new FormData()
                  body.append('file', file)
                  const res = await api.post(
                    '/api/user/affiliate/settlement-attachments/upload',
                    body,
                    { headers: { 'Content-Type': 'multipart/form-data' } }
                  )
                  if (res.data.success) keys.push(res.data.data.object_key)
                }
                setSettlementAttachments(keys)
              }}
            />
            <div className='text-muted-foreground text-xs'>
              {t('Optional, up to 3 images, 10 MB each')}
            </div>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={dialog?.type === 'groups'}
        onOpenChange={(open) => !open && setDialog(null)}
        title={t('Add groups')}
        description={dialog?.user.username}
        footer={
          <Button
            onClick={addGroups}
            disabled={submitting || groups.length === 0}
          >
            {t('Confirm add')}
          </Button>
        }
      >
        <MultiSelect
          options={availableGroups.map((group) => ({
            label: group,
            value: group,
          }))}
          selected={groups}
          onChange={setGroups}
          placeholder={t('Select groups')}
          emptyText={t('No group found.')}
          maxVisibleChips={4}
        />
        <p className='text-muted-foreground mt-2 text-xs'>
          {t(
            'Only groups available to you can be added. Existing groups will not be removed.'
          )}
        </p>
      </Dialog>
    </>
  )
}
