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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeftRight,
  Check,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  WalletCards,
} from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { saveUserId } from '@/features/auth/lib/storage'
import { useTranslation } from '@/hooks/use-user-display-translation'
import { api, getSelf } from '@/lib/api'
import { formatQuota } from '@/lib/user-display-format'
import { useAuthStore } from '@/stores/auth-store'

interface MonitorAccount {
  id: number
  username: string
  display_name?: string
  quota: number
}

interface MonitorAccountsData {
  current_account: MonitorAccount
  monitor_account: MonitorAccount | null
}

async function fetchMonitorAccounts(): Promise<MonitorAccountsData> {
  const response = await api.get('/api/user/self/account-monitor/balance')
  return response.data.data as MonitorAccountsData
}

export function AccountMonitor() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((state) => state.auth.user)
  const setUser = useAuthStore((state) => state.auth.setUser)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [clock, setClock] = useState(Date.now())

  const linkedAccount = useQuery({
    queryKey: ['dashboard', 'account-monitor', 'balance', currentUser?.id],
    queryFn: fetchMonitorAccounts,
    enabled: Boolean(currentUser?.id),
    refetchInterval: 60_000,
    staleTime: 0,
  })

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const addAccount = useMutation({
    mutationFn: async () => {
      const response = await api.post(
        '/api/user/self/account-monitor',
        { username, password, code },
        { skipBusinessError: true, skipErrorHandler: true }
      )
      if (!response.data?.success) {
        if (response.data?.data?.require_2fa) {
          throw new Error(t('Enter the verification code for this account'))
        }
        throw new Error(
          t(response.data?.message || 'Account verification failed')
        )
      }
      return response.data.data as { account: MonitorAccount }
    },
    onSuccess: () => {
      setPassword('')
      setCode('')
      setDialogOpen(false)
      void queryClient.invalidateQueries({
        queryKey: ['dashboard', 'account-monitor'],
      })
      toast.success(t('Account linked'))
    },
    onError: (error: Error) => toast.error(t(error.message)),
  })

  const switchAccount = useMutation({
    mutationFn: async () => {
      const response = await api.post(
        '/api/user/self/account-monitor/switch',
        {},
        { skipBusinessError: true, skipErrorHandler: true }
      )
      if (!response.data?.success) {
        throw new Error(t(response.data?.message || 'Account switch failed'))
      }
      return response.data.data as MonitorAccount
    },
    onSuccess: async (account) => {
      saveUserId(account.id)
      const response = await getSelf()
      if (!response?.success || !response.data) {
        window.location.reload()
        return
      }
      setUser(response.data)
      await queryClient.clear()
      toast.success(t('Account switched'))
    },
    onError: (error: Error) => toast.error(t(error.message)),
  })

  const removeAccount = useMutation({
    mutationFn: async () => {
      await api.delete('/api/user/self/account-monitor')
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['dashboard', 'account-monitor'],
      })
      toast.success(t('Linked account removed'))
    },
  })

  const primary = linkedAccount.data?.current_account
  const secondary = linkedAccount.data?.monitor_account
  const accounts: MonitorAccount[] = []
  if (primary) {
    accounts.push(primary)
    if (secondary) accounts.push(secondary)
  }
  const secondsUntilRefresh = Math.max(
    0,
    60 - Math.floor((clock - linkedAccount.dataUpdatedAt) / 1000)
  )
  const handleAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    addAccount.mutate()
  }

  return (
    <section
      className='bg-card flex flex-col overflow-hidden rounded-xl border shadow-xs xl:flex-row xl:items-center'
      aria-labelledby='account-monitor-title'
    >
      <div className='flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-3 py-2 xl:order-last xl:justify-end xl:border-b-0 xl:border-l'>
        <div className='flex min-w-0 items-center gap-3'>
          <span
            className='bg-primary/10 text-primary flex size-7 shrink-0 items-center justify-center rounded-lg'
            title={t('Account balance monitor')}
          >
            <WalletCards className='size-4' aria-hidden='true' />
          </span>
          <div className='min-w-0 xl:sr-only'>
            <h2 id='account-monitor-title' className='text-sm font-semibold'>
              {t('Account balance monitor')}
            </h2>
          </div>
        </div>
        <div className='flex flex-wrap items-center justify-end gap-2'>
          <div className='text-muted-foreground text-right text-[10px] leading-relaxed sm:text-[11px]'>
            {linkedAccount.dataUpdatedAt > 0 && (
              <>
                <div>
                  {t('Updated {{time}}', {
                    time: new Date(
                      linkedAccount.dataUpdatedAt
                    ).toLocaleTimeString(),
                  })}
                </div>
                <div>
                  {t('Next refresh in {{seconds}}s', {
                    seconds: secondsUntilRefresh,
                  })}
                </div>
              </>
            )}
          </div>
          <Button
            variant='ghost'
            size='icon-sm'
            aria-label={t('Refresh balances')}
            title={t('Refresh balances')}
            onClick={() => void linkedAccount.refetch()}
            disabled={linkedAccount.isFetching || linkedAccount.isLoading}
          >
            <RefreshCw
              className={linkedAccount.isFetching ? 'animate-spin' : ''}
            />
          </Button>
          {secondary ? (
            <Button
              variant='outline'
              size='sm'
              onClick={() => removeAccount.mutate()}
              disabled={removeAccount.isPending}
            >
              <Trash2 data-icon='inline-start' />
              {t('Unlink')}
            </Button>
          ) : (
            <Button
              size='sm'
              onClick={() => setDialogOpen(true)}
              disabled={linkedAccount.isLoading || linkedAccount.isError}
            >
              <Plus data-icon='inline-start' />
              {t('Add account')}
            </Button>
          )}
        </div>
      </div>

      {accounts.length > 0 ? (
        <div className='grid min-w-0 flex-1 divide-y md:grid-cols-2 md:divide-x md:divide-y-0'>
          {accounts.map((account) => {
            const active = account.id === currentUser?.id
            return (
              <div
                key={account.id}
                className='flex min-w-0 items-center justify-between gap-3 px-3 py-2.5'
              >
                <div className='flex min-w-0 items-start justify-between gap-3'>
                  <div className='flex min-w-0 items-center gap-3'>
                    <div className='min-w-0'>
                      <div className='flex flex-wrap items-center gap-2'>
                        <span
                          className='truncate text-sm font-semibold'
                          title={account.display_name || account.username}
                        >
                          {account.display_name || account.username}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${active ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground'}`}
                        >
                          {active ? (
                            <Check className='size-3' />
                          ) : (
                            <Eye className='size-3' />
                          )}
                          {active
                            ? t('Current account')
                            : t('Read-only monitor')}
                        </span>
                      </div>
                      <div
                        className='text-muted-foreground truncate text-xs'
                        title={account.username}
                      >
                        @{account.username}
                      </div>
                    </div>
                  </div>
                </div>
                <div className='flex shrink-0 items-center gap-2'>
                  <div>
                    <div className='text-muted-foreground text-[10px]'>
                      {t('Balance')}
                    </div>
                    <div className='font-mono text-lg font-semibold tabular-nums'>
                      {formatQuota(Number(account.quota) || 0)}
                    </div>
                  </div>
                  {!active && (
                    <Button
                      size='icon-sm'
                      title={t('Switch to this account')}
                      aria-label={
                        switchAccount.isPending
                          ? t('Switching...')
                          : t('Switch to this account')
                      }
                      onClick={() => switchAccount.mutate()}
                      disabled={switchAccount.isPending}
                    >
                      <ArrowLeftRight data-icon='inline-start' />
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          {!secondary && (
            <div
              className='bg-muted/20 flex items-center justify-center px-3 py-2.5 text-center'
              title={t(
                'Link a second account to view its live balance here. Only the active account can use other pages.'
              )}
            >
              <p className='text-muted-foreground text-xs'>
                {t('Monitor another account')}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className='text-muted-foreground px-5 py-7 text-center text-sm'>
          {linkedAccount.isLoading
            ? t('Loading account status...')
            : t('Unable to load account balances')}
          {linkedAccount.isError && (
            <Button
              variant='outline'
              size='sm'
              className='mt-3'
              onClick={() => void linkedAccount.refetch()}
            >
              {t('Retry')}
            </Button>
          )}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('Add account to monitor')}</DialogTitle>
            <DialogDescription>
              {t(
                'The password is used once for verification and is not retained by this app.'
              )}
            </DialogDescription>
          </DialogHeader>
          <form className='grid gap-4' onSubmit={handleAdd}>
            <div className='grid gap-2'>
              <Label htmlFor='monitor-username'>{t('Username')}</Label>
              <Input
                id='monitor-username'
                autoComplete='username'
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                required
              />
            </div>
            <div className='grid gap-2'>
              <Label htmlFor='monitor-password'>{t('Password')}</Label>
              <div className='relative'>
                <Input
                  id='monitor-password'
                  type={showPassword ? 'text' : 'password'}
                  autoComplete='current-password'
                  className='pr-10'
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
                <button
                  type='button'
                  className='text-muted-foreground hover:text-foreground absolute inset-y-0 right-2 flex items-center'
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={
                    showPassword ? t('Hide password') : t('Show password')
                  }
                >
                  {showPassword ? (
                    <EyeOff className='size-4' />
                  ) : (
                    <Eye className='size-4' />
                  )}
                </button>
              </div>
            </div>
            <div className='grid gap-2'>
              <Label htmlFor='monitor-code'>
                {t('Two-factor code (if enabled)')}
              </Label>
              <Input
                id='monitor-code'
                inputMode='numeric'
                autoComplete='one-time-code'
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </div>
            <div className='bg-muted/60 text-muted-foreground flex items-start gap-2 rounded-lg p-3 text-xs leading-relaxed'>
              <ShieldCheck className='text-success mt-0.5 size-4 shrink-0' />
              {t(
                'Only the account name, display name, and balance are available in monitor mode.'
              )}
            </div>
            <div className='flex justify-end gap-2'>
              <Button
                type='button'
                variant='outline'
                onClick={() => setDialogOpen(false)}
              >
                {t('Cancel')}
              </Button>
              <Button type='submit' disabled={addAccount.isPending}>
                {addAccount.isPending
                  ? t('Verifying...')
                  : t('Verify and link')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}
