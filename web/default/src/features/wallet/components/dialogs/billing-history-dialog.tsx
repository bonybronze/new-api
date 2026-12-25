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
import {
  Search,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { StatusBadge } from '@/components/status-badge'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { formatCurrencyFromUSD } from '@/lib/currency'
import { formatNumber, formatQuota } from '@/lib/format'

import { useBillingHistory } from '../../hooks/use-billing-history'
import {
  getStatusConfig,
  getPaymentMethodName,
  formatTimestamp,
} from '../../lib/billing'

interface BillingHistoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function BillingHistoryDialog({
  open,
  onOpenChange,
}: BillingHistoryDialogProps) {
  const { t } = useTranslation()
  const {
    records,
    total,
    page,
    pageSize,
    keyword,
    loading,
    completing,
    deleting,
    isRoot,
    statusFilter,
    paymentMethodFilter,
    stats,
    statsLoading,
    handlePageChange,
    handlePageSizeChange,
    handleSearch,
    handleStatusFilter,
    handlePaymentMethodFilter,
    handleCompleteOrder,
    handleDeleteOrder,
  } = useBillingHistory()

  const [confirmTradeNo, setConfirmTradeNo] = useState<string | null>(null)
  const [confirmDeleteTradeNo, setConfirmDeleteTradeNo] = useState<
    string | null
  >(null)
  const { copyToClipboard, copiedText } = useCopyToClipboard({ notify: false })

  const totalPages = Math.ceil(total / pageSize)

  const handleConfirmComplete = async () => {
    if (confirmTradeNo) {
      const success = await handleCompleteOrder(confirmTradeNo)
      if (success) {
        setConfirmTradeNo(null)
      }
    }
  }

  const handleConfirmDelete = async () => {
    if (confirmDeleteTradeNo) {
      const success = await handleDeleteOrder(confirmDeleteTradeNo)
      if (success) {
        setConfirmDeleteTradeNo(null)
      }
    }
  }

  const statsSummary = stats.reduce(
    (summary, item) => ({
      orderCount: summary.orderCount + item.order_count,
      creditedAmount: summary.creditedAmount + item.credited_amount,
      paidAmount: summary.paidAmount + item.paid_amount,
    }),
    { orderCount: 0, creditedAmount: 0, paidAmount: 0 }
  )

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        title={t('Billing History')}
        description={t(
          'View your topup transaction records and payment history'
        )}
        contentClassName='flex max-h-[calc(100dvh-2rem)] flex-col max-sm:w-screen max-sm:max-w-none max-sm:rounded-none max-sm:p-4 sm:max-w-4xl'
        contentHeight='auto'
        bodyClassName='space-y-3'
      >
        <div className='min-h-0 space-y-3'>
          {isRoot && (
            <div className='bg-muted/20 space-y-2 rounded-lg border p-3'>
              <div className='flex items-center justify-between gap-2'>
                <div className='text-sm font-semibold'>
                  {t('Daily top-up statistics')}
                </div>
                <div className='text-muted-foreground text-xs'>
                  {t('Last 30 days')}
                </div>
              </div>
              <div className='grid grid-cols-3 gap-2'>
                <div className='bg-background rounded-md border p-2'>
                  <div className='text-muted-foreground text-xs'>
                    {t('Successful orders')}
                  </div>
                  <div className='text-sm font-semibold'>
                    {statsLoading ? '—' : statsSummary.orderCount}
                  </div>
                </div>
                <div className='bg-background rounded-md border p-2'>
                  <div className='text-muted-foreground text-xs'>
                    {t('Credited amount')}
                  </div>
                  <div className='text-sm font-semibold'>
                    {statsLoading
                      ? '—'
                      : formatNumber(statsSummary.creditedAmount)}
                  </div>
                </div>
                <div className='bg-background rounded-md border p-2'>
                  <div className='text-muted-foreground text-xs'>
                    {t('Paid amount')}
                  </div>
                  <div className='text-sm font-semibold'>
                    {statsLoading ? '—' : formatNumber(statsSummary.paidAmount)}
                  </div>
                </div>
              </div>
              {!statsLoading && stats.length > 0 && (
                <div className='bg-background max-h-28 overflow-y-auto rounded-md border'>
                  {stats
                    .slice(-7)
                    .reverse()
                    .map((item) => (
                      <div
                        key={item.date}
                        className='text-muted-foreground flex items-center justify-between px-2 py-1 text-xs'
                      >
                        <span>{item.date}</span>
                        <span>
                          {item.order_count} {t('orders')} ·{' '}
                          {formatNumber(item.credited_amount)}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          )}
          {/* Search and Filter Bar */}
          <div className='flex items-center gap-2'>
            <div className='relative flex-1'>
              <Search className='text-muted-foreground absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2' />
              <Input
                placeholder={t('Search by order number...')}
                value={keyword}
                onChange={(e) => handleSearch(e.target.value)}
                className='h-9 pl-10'
              />
            </div>
            {isRoot && (
              <>
                <Select
                  items={[
                    { value: 'all', label: t('All orders') },
                    { value: 'pending', label: t('Pending') },
                    { value: 'success', label: t('Success') },
                    { value: 'expired', label: t('Expired') },
                    { value: 'failed', label: t('Failed') },
                    { value: 'deleted', label: t('Deleted') },
                  ]}
                  value={statusFilter || 'all'}
                  onValueChange={(value) =>
                    handleStatusFilter((value ?? 'all') as typeof statusFilter)
                  }
                >
                  <SelectTrigger className='h-9 w-28'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectItem value='all'>{t('All orders')}</SelectItem>
                    <SelectItem value='pending'>{t('Pending')}</SelectItem>
                    <SelectItem value='success'>{t('Success')}</SelectItem>
                    <SelectItem value='expired'>{t('Expired')}</SelectItem>
                    <SelectItem value='failed'>{t('Failed')}</SelectItem>
                    <SelectItem value='deleted'>{t('Deleted')}</SelectItem>
                  </SelectContent>
                </Select>
                <Select
                  items={[
                    { value: 'all', label: t('All payment methods') },
                    { value: 'wechat_native', label: t('WeChat Native') },
                    { value: 'antom', label: t('Antom') },
                    { value: 'epay', label: t('Epay') },
                    { value: 'stripe', label: t('Stripe') },
                    { value: 'creem', label: t('Creem') },
                    { value: 'waffo', label: t('Waffo') },
                    { value: 'waffo_pancake', label: t('Waffo Pancake') },
                    { value: 'alipay', label: t('Alipay') },
                    { value: 'wxpay', label: t('WeChat Pay') },
                  ]}
                  value={paymentMethodFilter || 'all'}
                  onValueChange={(value) =>
                    handlePaymentMethodFilter(
                      value === 'all' ? '' : (value ?? '')
                    )
                  }
                >
                  <SelectTrigger className='h-9 w-36'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false}>
                    <SelectItem value='all'>
                      {t('All payment methods')}
                    </SelectItem>
                    <SelectItem value='wechat_native'>
                      {t('WeChat Native')}
                    </SelectItem>
                    <SelectItem value='antom'>{t('Antom')}</SelectItem>
                    <SelectItem value='epay'>{t('Epay')}</SelectItem>
                    <SelectItem value='stripe'>{t('Stripe')}</SelectItem>
                    <SelectItem value='creem'>{t('Creem')}</SelectItem>
                    <SelectItem value='waffo'>{t('Waffo')}</SelectItem>
                    <SelectItem value='waffo_pancake'>
                      {t('Waffo Pancake')}
                    </SelectItem>
                    <SelectItem value='alipay'>{t('Alipay')}</SelectItem>
                    <SelectItem value='wxpay'>{t('WeChat Pay')}</SelectItem>
                  </SelectContent>
                </Select>
              </>
            )}
            <Select
              items={[
                { value: '10', label: t('10 / page') },
                { value: '20', label: t('20 / page') },
                { value: '50', label: t('50 / page') },
                { value: '100', label: t('100 / page') },
              ]}
              value={pageSize.toString()}
              onValueChange={(value) =>
                value !== null && handlePageSizeChange(parseInt(value))
              }
            >
              <SelectTrigger className='h-9 w-[92px] sm:w-32'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectGroup>
                  <SelectItem value='10'>{t('10 / page')}</SelectItem>
                  <SelectItem value='20'>{t('20 / page')}</SelectItem>
                  <SelectItem value='50'>{t('50 / page')}</SelectItem>
                  <SelectItem value='100'>{t('100 / page')}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          {/* Records List */}
          <div className='max-h-[min(54vh,520px)] overflow-y-auto pr-1'>
            {loading ? (
              <div className='space-y-3'>
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className='rounded-lg border p-3 sm:p-4'>
                    <div className='flex items-start justify-between'>
                      <div className='flex-1 space-y-2'>
                        <Skeleton className='h-4 w-48' />
                        <Skeleton className='h-3 w-32' />
                      </div>
                      <Skeleton className='h-5 w-16' />
                    </div>
                    <div className='mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4'>
                      <Skeleton className='h-3 w-full' />
                      <Skeleton className='h-3 w-full' />
                      <Skeleton className='h-3 w-full' />
                    </div>
                  </div>
                ))}
              </div>
            ) : records.length === 0 ? (
              <div className='text-muted-foreground flex min-h-40 flex-col items-center justify-center py-10 text-center'>
                <p className='text-sm font-medium'>
                  {t('No billing records found')}
                </p>
                <p className='mt-1 text-xs'>
                  {keyword
                    ? t('Try adjusting your search')
                    : t('Your transaction history will appear here')}
                </p>
              </div>
            ) : (
              <div className='space-y-3'>
                {records.map((record) => {
                  if (record.type === 'admin_adjustment') {
                    const modeLabel =
                      record.mode === 'add'
                        ? t('Administrator added quota')
                        : record.mode === 'subtract'
                          ? t('Administrator deducted quota')
                          : t('Administrator adjusted quota')
                    return (
                      <div
                        key={`adjustment-${record.id}`}
                        className='rounded-lg border p-3 sm:p-4'
                      >
                        <div className='flex items-start justify-between gap-2'>
                          <div>
                            <div className='text-sm font-semibold'>
                              {modeLabel}
                            </div>
                            <div className='text-muted-foreground mt-1 text-xs'>
                              {formatTimestamp(record.create_time)}
                            </div>
                          </div>
                          <StatusBadge
                            label={
                              record.quota_delta >= 0
                                ? t('Added')
                                : t('Deducted')
                            }
                            variant={
                              record.quota_delta >= 0 ? 'success' : 'danger'
                            }
                            showDot
                            copyable={false}
                          />
                        </div>
                        <div className='mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4'>
                          <div className='space-y-1'>
                            <Label className='text-muted-foreground text-xs'>
                              {t('Quota Change')}
                            </Label>
                            <div
                              className={
                                record.quota_delta >= 0
                                  ? 'text-sm font-semibold text-green-600'
                                  : 'text-sm font-semibold text-red-600'
                              }
                            >
                              {record.quota_delta >= 0 ? '+' : ''}
                              {formatQuota(record.quota_delta)}
                            </div>
                          </div>
                          <div className='space-y-1'>
                            <Label className='text-muted-foreground text-xs'>
                              {t('Quota Before')}
                            </Label>
                            <div className='text-sm font-medium'>
                              {formatQuota(record.quota_before)}
                            </div>
                          </div>
                          <div className='space-y-1'>
                            <Label className='text-muted-foreground text-xs'>
                              {t('Quota After')}
                            </Label>
                            <div className='text-sm font-medium'>
                              {formatQuota(record.quota_after)}
                            </div>
                          </div>
                        </div>
                      </div>
                    )
                  }
                  const isDeleted = record.is_deleted === true
                  const statusConfig = isDeleted
                    ? { label: t('Deleted'), variant: 'neutral' as const }
                    : getStatusConfig(record.status)
                  return (
                    <div
                      key={record.id}
                      className='rounded-lg border p-3 sm:p-4'
                    >
                      {/* Header Row */}
                      <div className='flex items-start justify-between gap-2'>
                        <div className='flex-1 space-y-1'>
                          <div className='flex min-w-0 items-center gap-2'>
                            <code className='text-foreground truncate font-mono text-sm'>
                              {record.trade_no}
                            </code>
                            <Button
                              variant='ghost'
                              size='sm'
                              className='h-5 w-5 p-0'
                              onClick={() => copyToClipboard(record.trade_no)}
                            >
                              {copiedText === record.trade_no ? (
                                <Check className='h-3 w-3' />
                              ) : (
                                <Copy className='h-3 w-3' />
                              )}
                            </Button>
                            {isRoot && record.user_id != null && (
                              <StatusBadge
                                label={`${t('User ID')}: ${record.user_id}`}
                                variant='neutral'
                                size='sm'
                                copyText={String(record.user_id)}
                              />
                            )}
                          </div>
                          <div className='text-muted-foreground text-xs'>
                            {formatTimestamp(record.create_time)}
                          </div>
                        </div>
                        <StatusBadge
                          label={statusConfig.label}
                          variant={statusConfig.variant}
                          showDot
                          copyable={false}
                        />
                      </div>

                      {/* Details Grid */}
                      <div className='mt-3 grid grid-cols-2 gap-3 sm:mt-4 sm:grid-cols-3 sm:gap-4'>
                        <div className='space-y-1'>
                          <Label className='text-muted-foreground text-xs'>
                            {t('Payment Method')}
                          </Label>
                          <div className='text-sm font-medium'>
                            {getPaymentMethodName(record.payment_method, t)}
                          </div>
                        </div>
                        <div className='space-y-1'>
                          <Label className='text-muted-foreground text-xs'>
                            {t('Amount')}
                          </Label>
                          <div className='text-sm font-semibold'>
                            {formatCurrencyFromUSD(record.amount, {
                              digitsLarge: 2,
                              digitsSmall: 2,
                              abbreviate: false,
                            })}
                          </div>
                        </div>
                        <div className='space-y-1'>
                          <Label className='text-muted-foreground text-xs'>
                            {t('Payment')}
                          </Label>
                          <div className='text-sm font-semibold text-red-600'>
                            {formatNumber(record.money)}
                          </div>
                        </div>
                      </div>

                      {/* Admin Actions */}
                      {isRoot && !isDeleted && record.status === 'pending' && (
                        <div className='mt-4 flex justify-end'>
                          <Button
                            size='sm'
                            variant='outline'
                            onClick={() => setConfirmTradeNo(record.trade_no)}
                            disabled={completing}
                          >
                            {t('Complete Order')}
                          </Button>
                        </div>
                      )}
                      {isRoot && !isDeleted && (
                        <div className='mt-2 flex justify-end'>
                          <Button
                            size='sm'
                            variant='ghost'
                            className='text-destructive hover:text-destructive'
                            onClick={() =>
                              setConfirmDeleteTradeNo(record.trade_no)
                            }
                            disabled={deleting}
                          >
                            <Trash2 className='mr-1 h-3.5 w-3.5' />
                            {t('Delete order')}
                          </Button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Pagination */}
          {!loading && records.length > 0 && (
            <div className='flex flex-col items-center gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between'>
              <div className='text-muted-foreground text-xs sm:text-sm'>
                {t('Showing')} {(page - 1) * pageSize + 1}-
                {Math.min(page * pageSize, total)} {t('of')} {total}
              </div>
              <div className='flex items-center gap-2'>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => handlePageChange(page - 1)}
                  disabled={page <= 1}
                  className='h-8 w-8 p-0'
                >
                  <ChevronLeft className='h-4 w-4' />
                </Button>
                <div className='text-muted-foreground flex items-center gap-1 text-sm'>
                  <span className='font-medium'>{page}</span>
                  <span>/</span>
                  <span>{totalPages}</span>
                </div>
                <Button
                  variant='outline'
                  size='sm'
                  onClick={() => handlePageChange(page + 1)}
                  disabled={page >= totalPages}
                  className='h-8 w-8 p-0'
                >
                  <ChevronRight className='h-4 w-4' />
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog>

      {/* Confirm Complete Order Dialog */}
      <AlertDialog
        open={!!confirmTradeNo}
        onOpenChange={(open) => !open && setConfirmTradeNo(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Complete Order')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'Are you sure you want to manually complete this order? The user will be credited with the corresponding quota.'
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={completing}>
              {t('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmComplete}
              disabled={completing}
            >
              {completing ? t('Processing...') : t('Confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={!!confirmDeleteTradeNo}
        onOpenChange={(open) => !open && setConfirmDeleteTradeNo(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Delete order')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'This hides the order from normal history without changing the user balance. Continue?'
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t('Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
            >
              {deleting ? t('Deleting...') : t('Delete order')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
