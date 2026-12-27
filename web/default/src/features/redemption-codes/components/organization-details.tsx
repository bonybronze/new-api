import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet'
import { UserInfoLink } from '@/features/users/components/user-info-link'
import { useDebounce } from '@/hooks'

import { amount, orgData, type Details } from '../organizations'

export function OrganizationDetails(props: { id: number; close: () => void }) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const keyword = useDebounce(search.trim(), 300)
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['voucher-organizations', 'members', props.id, page, keyword],
    queryFn: () =>
      orgData<Details>(`/${props.id}/users`, {
        keyword,
        p: page,
        page_size: 50,
      }),
    refetchInterval: 60000,
  })
  const row = query.data?.summary
  const pages = Math.max(1, Math.ceil((query.data?.total ?? 0) / 50))
  const stats: [string, number][] = row
    ? [
        [t('Total issue value'), row.issued],
        [t('Redeemed credit'), row.redeemed],
        [t('Consumed credit'), row.consumed],
        [t('Unredeemed credit'), row.available],
        [t('Remaining credit'), row.remaining],
        [t('Expired credit'), row.expired_unused + row.recovered],
      ]
    : []
  return (
    <Sheet
      open
      onOpenChange={(v) => {
        if (!v) props.close()
      }}
    >
      <SheetContent className='flex w-full flex-col gap-3 overflow-auto p-5 sm:max-w-4xl'>
        <SheetHeader className='p-0 pr-8'>
          <SheetTitle>{row?.name ?? t('Organization usage')}</SheetTitle>
          <SheetDescription>
            {row &&
              t(
                'Issued: {{issued}} · Redeemed: {{redeemed}} · Users: {{users}}',
                {
                  issued: row.issued_count,
                  redeemed: row.redeemed_count,
                  users: row.user_count,
                }
              )}
          </SheetDescription>
        </SheetHeader>
        {row && (
          <>
            <div className='bg-border grid grid-cols-2 gap-px overflow-hidden rounded-lg border sm:grid-cols-3'>
              {stats.map(([label, n], i) => (
                <div className='bg-background p-3' key={label}>
                  <p className='text-muted-foreground text-xs'>{label}</p>
                  <p
                    className={`mt-1 text-lg font-semibold tabular-nums ${
                      i === 2 ? 'text-blue-600 dark:text-blue-400' : ''
                    }`}
                  >
                    {amount(n)}
                  </p>
                </div>
              ))}
            </div>
            <div className='text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-xs'>
              <span>
                {t('Expired before redemption')}: {amount(row.expired_unused)}
              </span>
              <span>
                {t('Reclaimed credit')}: {amount(row.recovered)}
              </span>
              <span>
                {t('Voided credit')}: {amount(row.revoked)}
              </span>
              <span>
                {t('Disabled credit')}: {amount(row.disabled)}
              </span>
              <span>
                {t('Recovery waived')}: {amount(row.waived)}
              </span>
            </div>
          </>
        )}
        <div className='flex items-center gap-2'>
          <Input
            className='max-w-xs'
            aria-label={t('Search by username, display name or ID')}
            placeholder={t('Search by username, display name or ID')}
            value={search}
            onChange={(e) => {
              setPage(1)
              setSearch(e.target.value)
            }}
          />
          <Button
            className='ml-auto'
            size='sm'
            variant='outline'
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t('Refresh')}
          </Button>
        </div>
        {query.isError && (
          <p role='alert'>{t('Failed to load organizations')}</p>
        )}
        <div className='min-h-40 flex-1 overflow-auto rounded-lg border'>
          <table className='w-full text-right text-sm whitespace-nowrap tabular-nums'>
            <thead className='bg-muted sticky top-0 text-xs'>
              <tr className='[&>th]:p-2'>
                <th className='text-left'>{t('User')}</th>
                <th>{t('Codes redeemed')}</th>
                <th>{t('Redeemed credit')}</th>
                <th>{t('Consumed credit')}</th>
                <th>{t('Remaining credit')}</th>
                <th>{t('Reclaimed credit')}</th>
                <th>{t('Recovery waived')}</th>
              </tr>
            </thead>
            <tbody>
              {query.data?.items.map((user) => (
                <tr className='border-t [&>td]:p-2' key={user.user_id}>
                  <td className='text-left'>
                    <UserInfoLink userId={user.user_id}>
                      {user.username}{' '}
                      <span className='text-muted-foreground text-xs'>
                        ID {user.user_id}
                      </span>
                    </UserInfoLink>
                    {user.display_name && (
                      <div className='text-muted-foreground text-xs'>
                        {user.display_name}
                      </div>
                    )}
                  </td>
                  <td>{user.redeemed_count}</td>
                  <td>{amount(user.redeemed)}</td>
                  <td className='font-semibold text-blue-600 dark:text-blue-400'>
                    {amount(user.consumed)}
                  </td>
                  <td>{amount(user.remaining)}</td>
                  <td>{amount(user.recovered)}</td>
                  <td>{amount(user.waived)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!query.data?.items.length && (
            <div className='text-muted-foreground p-5 text-center text-sm'>
              {query.isLoading ? t('Loading...') : t('No users found')}
            </div>
          )}
        </div>
        <div className='flex items-center justify-end gap-3 text-xs'>
          <Button
            variant='outline'
            size='sm'
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            {t('Previous')}
          </Button>
          {page} / {pages}
          <Button
            variant='outline'
            size='sm'
            disabled={page >= pages}
            onClick={() => setPage(page + 1)}
          >
            {t('Next')}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}
