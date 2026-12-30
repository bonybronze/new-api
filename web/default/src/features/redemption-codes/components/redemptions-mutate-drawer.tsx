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
import { zodResolver } from '@hookform/resolvers/zod'
import { type FormEvent, useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { DateTimePicker } from '@/components/datetime-picker'
import {
  SideDrawerSection,
  sideDrawerContentClassName,
  sideDrawerFooterClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { Button } from '@/components/ui/button'
import { ComboboxInput } from '@/components/ui/combobox-input'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { getCurrencyDisplay, getCurrencyLabel } from '@/lib/currency'
import { formatQuota, parseQuotaFromDollars } from '@/lib/format'
import { addTimeToDate } from '@/lib/time'
import { searchUsers } from '@/features/users/api'

import { createRedemption, updateRedemption, getRedemption } from '../api'
import { SUCCESS_MESSAGES } from '../constants'
import {
  getRedemptionFormSchema,
  type RedemptionFormValues,
  REDEMPTION_FORM_DEFAULT_VALUES,
  transformFormDataToPayload,
  transformRedemptionToFormDefaults,
} from '../lib'
import { amount, useOrganizations } from '../organizations'
import type { Redemption } from '../types'
import { OrganizationEditor } from './organization-actions'
import { useRedemptions } from './redemptions-provider'

type RedemptionsMutateDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentRow?: Redemption
}

export function RedemptionsMutateDrawer({
  open,
  onOpenChange,
  currentRow,
}: RedemptionsMutateDrawerProps) {
  const { t } = useTranslation()
  const isUpdate = !!currentRow
  const { root, organizations, failed } = useOrganizations()
  const { triggerRefresh } = useRedemptions()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [userSearch, setUserSearch] = useState('')
  const [userOptions, setUserOptions] = useState<
    { value: string; label: string }[]
  >([])

  const form = useForm<RedemptionFormValues>({
    resolver: zodResolver(getRedemptionFormSchema(t)),
    defaultValues: REDEMPTION_FORM_DEFAULT_VALUES,
  })

  // Load existing data when updating
  useEffect(() => {
    if (open && isUpdate && currentRow) {
      // For update, fetch fresh data
      getRedemption(currentRow.id)
        .then((result) => {
          if (result.success && result.data) {
            form.reset(transformRedemptionToFormDefaults(result.data))
            if (result.data.assigned_user_id > 0) {
              void searchUsers({
                keyword: String(result.data.assigned_user_id),
                p: 1,
                page_size: 10,
              }).then((users) => {
                setUserOptions(
                  (users.data?.items ?? []).map((user) => ({
                    value: String(user.id),
                    label: `${user.display_name || user.username} (${user.username}) · ID ${user.id}`,
                  }))
                )
              }).catch(() => toast.error(t('Failed to search users')))
            }
          }
        })
        .catch(() => toast.error(t('Failed to load redemption code')))
    } else if (open && !isUpdate) {
      // For create, reset to defaults
      form.reset(REDEMPTION_FORM_DEFAULT_VALUES)
      setUserOptions([])
      setUserSearch('')
    }
  }, [open, isUpdate, currentRow, form, t])

  const handleSearchUsers = async () => {
    const keyword = userSearch.trim()
    if (!keyword) return
    try {
      const result = await searchUsers({ keyword, p: 1, page_size: 30 })
      setUserOptions(
        (result.data?.items ?? []).map((user) => ({
          value: String(user.id),
          label: `${user.display_name || user.username} (${user.username}) · ID ${user.id}`,
        }))
      )
    } catch {
      toast.error(t('Failed to search users'))
    }
  }

  const onSubmit = async (data: RedemptionFormValues) => {
    setIsSubmitting(true)
    try {
      const basePayload = transformFormDataToPayload(data)

      if (isUpdate && currentRow) {
        const result = await updateRedemption({
          ...basePayload,
          id: currentRow.id,
        })
        if (result.success) {
          toast.success(t(SUCCESS_MESSAGES.REDEMPTION_UPDATED))
          onOpenChange(false)
          triggerRefresh()
        }
      } else {
        // Create mode
        const result = await createRedemption(basePayload)
        if (result.success) {
          const count = result.data?.length || 0
          toast.success(
            count > 1
              ? t('Successfully created {{count}} redemption codes', {
                  count,
                })
              : t(SUCCESS_MESSAGES.REDEMPTION_CREATED)
          )
          onOpenChange(false)
          triggerRefresh()
        }
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    if (!isUpdate) {
      const name = form.getValues('name')
      if (!name?.trim()) {
        const quota = parseQuotaFromDollars(form.getValues('quota_dollars'))
        form.setValue('name', formatQuota(quota), { shouldValidate: true })
      }
    }

    void form.handleSubmit(onSubmit)(event)
  }

  const handleSetExpiry = (months: number, days: number, hours: number) => {
    const newDate = addTimeToDate(months, days, hours)
    form.setValue('expired_time', newDate, { shouldValidate: true })
  }

  const { meta: currencyMeta } = getCurrencyDisplay()
  const currencyLabel = getCurrencyLabel()
  const tokensOnly = currencyMeta.kind === 'tokens'
  const quotaLabel = t('Quota ({{currency}})', { currency: currencyLabel })
  const quotaPlaceholder = tokensOnly
    ? t('Enter quota in tokens')
    : t('Enter quota in {{currency}}', { currency: currencyLabel })

  return (
    <Sheet
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v)
        if (!v) {
          form.reset()
        }
      }}
    >
      <SheetContent className={sideDrawerContentClassName('sm:max-w-[600px]')}>
        <SheetHeader className={sideDrawerHeaderClassName()}>
          <SheetTitle>
            {isUpdate
              ? t('Update Redemption Code')
              : t('Create Redemption Code')}
          </SheetTitle>
          <SheetDescription>
            {isUpdate
              ? t('Update the redemption code by providing necessary info.')
              : t(
                  'Add new redemption code(s) by providing necessary info.'
                )}{' '}
            {t('Click save when you&apos;re done.')}
          </SheetDescription>
        </SheetHeader>
        <Form {...form}>
          <form
            id='redemption-form'
            onSubmit={handleSubmit}
            className={sideDrawerFormClassName()}
          >
            <SideDrawerSection>
              {root && (
                <FormField
                  control={form.control}
                  name='organization_id'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Organization')}</FormLabel>
                      {isUpdate ? (
                        <div className='text-sm'>
                          {field.value
                            ? (organizations.find((o) => o.id === field.value)
                                ?.name ?? `#${field.value}`)
                            : t('Default')}
                        </div>
                      ) : (
                        <div className='flex items-center gap-2'>
                          <ComboboxInput
                            id='voucher-org'
                            className='flex-1'
                            value={String(field.value)}
                            onValueChange={(v) => field.onChange(Number(v))}
                            options={[
                              { label: t('Default'), value: '0' },
                              ...organizations
                                .filter((o) => !o.deleted_at)
                                .map((o) => ({
                                  label: o.name,
                                  value: String(o.id),
                                })),
                            ]}
                            placeholder={t('Search organizations')}
                            emptyText={t('No organizations found')}
                          />
                          <OrganizationEditor
                            onCreated={(id) => field.onChange(id)}
                          />
                        </div>
                      )}
                      <FormDescription>
                        {failed
                          ? t('Failed to load organizations')
                          : t(
                              'For reporting only. Anyone with the code can redeem it.'
                            )}
                      </FormDescription>
                    </FormItem>
                  )}
                />
              )}
              {root && (
                <FormField
                  control={form.control}
                  name='assigned_user_id'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Assigned user')}</FormLabel>
                      <div className='flex gap-2'>
                        <Input
                          value={userSearch}
                          onChange={(event) => setUserSearch(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              void handleSearchUsers()
                            }
                          }}
                          placeholder={t('Search by user ID, username, or display name')}
                        />
                        <Button type='button' variant='outline' onClick={() => void handleSearchUsers()}>
                          {t('Search')}
                        </Button>
                      </div>
                      <div className='flex gap-2'>
                        <ComboboxInput
                          className='flex-1'
                          value={String(field.value || '')}
                          onValueChange={(value) => field.onChange(Number(value) || 0)}
                          options={userOptions}
                          placeholder={t('Select a user')}
                          emptyText={t('Search for a user first')}
                        />
                        {!!field.value && (
                          <Button type='button' variant='outline' onClick={() => field.onChange(0)}>
                            {t('Clear')}
                          </Button>
                        )}
                      </div>
                      <FormDescription>
                        {t('The assigned user can view and share these codes. Anyone can redeem a code.')}
                      </FormDescription>
                    </FormItem>
                  )}
                />
              )}
              <FormField
                control={form.control}
                name='name'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Name')}</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder={t('Enter a name')} />
                    </FormControl>
                    <FormDescription>
                      {t('Name for this redemption code (1-20 characters)')}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='quota_dollars'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{quotaLabel}</FormLabel>
                    <FormControl>
                      <Input
                        {...field}
                        type='number'
                        step={tokensOnly ? 1 : 0.01}
                        placeholder={quotaPlaceholder}
                        onChange={(e) =>
                          field.onChange(Number.parseFloat(e.target.value) || 0)
                        }
                      />
                    </FormControl>
                    <FormDescription>
                      {tokensOnly
                        ? t('Enter the quota amount in tokens')
                        : t('Enter the quota amount in {{currency}}', {
                            currency: currencyLabel,
                          })}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='expired_time'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Redeem by')}</FormLabel>
                    <div className='flex flex-col gap-2'>
                      <FormControl>
                        <DateTimePicker
                          value={field.value}
                          onChange={field.onChange}
                          placeholder={t('Choose a future redemption deadline')}
                        />
                      </FormControl>
                      <div className='grid grid-cols-3 gap-1.5 sm:flex sm:gap-2'>
                        <Button
                          type='button'
                          variant='outline'
                          size='sm'
                          onClick={() => handleSetExpiry(1, 0, 0)}
                        >
                          {t('1M')}
                        </Button>
                        <Button
                          type='button'
                          variant='outline'
                          size='sm'
                          onClick={() => handleSetExpiry(0, 7, 0)}
                        >
                          {t('1W')}
                        </Button>
                        <Button
                          type='button'
                          variant='outline'
                          size='sm'
                          onClick={() => handleSetExpiry(0, 1, 0)}
                        >
                          {t('1 Day')}
                        </Button>
                      </div>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name='valid_days'
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t('Valid days after redemption')}</FormLabel>
                    <div className='flex flex-wrap gap-1.5'>
                      {[1, 3, 7, 15, 30].map((days) => (
                        <Button
                          type='button'
                          key={days}
                          size='sm'
                          variant={field.value === days ? 'default' : 'outline'}
                          onClick={() => field.onChange(days)}
                        >
                          {t('{{days}} days', { days })}
                        </Button>
                      ))}
                    </div>
                    <FormControl>
                      <Input
                        {...field}
                        type='number'
                        min={1}
                        max={3650}
                        step={1}
                        value={field.value || ''}
                        onChange={(e) => field.onChange(Number(e.target.value))}
                      />
                    </FormControl>
                    <FormDescription>
                      {t(
                        'Unused credit may be reclaimed after expiry. Earliest expiry is used first.'
                      )}
                    </FormDescription>
                    <FormMessage />
                  </FormItem>
                )}
              />

              {!isUpdate && (
                <FormField
                  control={form.control}
                  name='count'
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{t('Quantity')}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type='number'
                          min='1'
                          max='100'
                          placeholder={t('Number of codes to create')}
                          onChange={(e) =>
                            field.onChange(
                              Number.parseInt(e.target.value, 10) || 1
                            )
                          }
                        />
                      </FormControl>
                      <FormDescription>
                        {t('Create multiple redemption codes at once (1-100)')}
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              )}
              {!isUpdate && (
                <div className='bg-muted rounded-md p-3 text-sm font-medium'>
                  {t('Total issue value')}:{' '}
                  {amount(
                    parseQuotaFromDollars(form.watch('quota_dollars')) *
                      (form.watch('count') ?? 1)
                  )}
                </div>
              )}
            </SideDrawerSection>
          </form>
        </Form>
        <SheetFooter className={sideDrawerFooterClassName()}>
          <SheetClose render={<Button variant='outline' />}>
            {t('Close')}
          </SheetClose>
          <Button form='redemption-form' type='submit' disabled={isSubmitting}>
            {isSubmitting ? t('Saving...') : t('Save changes')}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
