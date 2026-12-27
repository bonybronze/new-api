import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import {
  amount,
  orgData,
  useOrganizationAction,
  type Summary,
} from '../organizations'
import { OrganizationEditor, RevokeCodes } from './organization-actions'
import { OrganizationDetails } from './organization-details'
import { useRedemptions } from './redemptions-provider'

export function OrganizationReport() {
  const { t } = useTranslation()
  const { refreshTrigger } = useRedemptions()
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const [selected, setSelected] = useState<number>()
  const [archive, setArchive] = useState<Summary>()
  const action = useOrganizationAction()
  const report = useQuery({
    queryKey: ['voucher-organizations', 'summary', refreshTrigger],
    queryFn: () => orgData<Summary[]>('/stats'),
    refetchInterval: selected ? false : 60000,
  })
  const rows =
    report.data?.filter(
      (row) =>
        Boolean(row.deleted_at) === archived &&
        row.name.toLowerCase().includes(search.trim().toLowerCase())
    ) ?? []
  return (
    <div className='flex h-full flex-col gap-3'>
      <div className='flex flex-wrap items-center gap-2'>
        <Input
          className='max-w-xs'
          placeholder={t('Search organizations')}
          aria-label={t('Search organizations')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button
          size='sm'
          variant={archived ? 'secondary' : 'outline'}
          aria-pressed={archived}
          onClick={() => setArchived(!archived)}
        >
          {t('Archived organizations')}
        </Button>
        <div className='ml-auto flex gap-2'>
          <Button
            size='sm'
            variant='outline'
            disabled={report.isFetching}
            onClick={() => void report.refetch()}
          >
            {t('Refresh')}
          </Button>
          <OrganizationEditor />
        </div>
      </div>
      <p className='text-muted-foreground text-xs'>
        {t(
          'Consumption includes pending charges and is updated after refunds. Expired includes unused expired codes and reclaimed credit.'
        )}
      </p>
      {report.isError && (
        <p role='alert'>{t('Failed to load organizations')}</p>
      )}
      <div className='min-h-0 overflow-auto rounded-lg border'>
        <table className='w-full text-right text-sm whitespace-nowrap tabular-nums'>
          <thead className='bg-muted sticky top-0 text-xs'>
            <tr className='[&>th]:px-3 [&>th]:py-2'>
              <th className='text-left'>{t('Organization')}</th>
              <th>{t('Codes issued')}</th>
              <th>{t('Total issue value')}</th>
              <th>{t('Redeemed credit')}</th>
              <th>{t('Consumed credit')}</th>
              <th>{t('Remaining credit')}</th>
              <th>{t('Expired credit')}</th>
              <th>{t('Consumption rate')}</th>
              <th>{t('Actions')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const pct = row.issued ? (row.consumed * 100) / row.issued : 0
              return (
                <tr
                  key={row.id}
                  className='hover:bg-muted/40 border-t [&>td]:px-3 [&>td]:py-2'
                >
                  <td className='text-left'>
                    <button
                      type='button'
                      className='max-w-60 cursor-pointer truncate font-medium text-blue-600 hover:underline dark:text-blue-400'
                      title={row.name}
                      onClick={() => setSelected(row.id)}
                    >
                      {row.name}
                    </button>
                  </td>
                  <td>{row.issued_count}</td>
                  <td>{amount(row.issued)}</td>
                  <td>{amount(row.redeemed)}</td>
                  <td className='font-semibold text-blue-600 dark:text-blue-400'>
                    {amount(row.consumed)}
                  </td>
                  <td className='text-amber-700 dark:text-amber-400'>
                    {amount(row.remaining)}
                  </td>
                  <td className='text-muted-foreground'>
                    {amount(row.recovered + row.expired_unused)}
                  </td>
                  <td>
                    {pct.toFixed(2)}%
                    <div className='bg-muted mt-1 h-1 min-w-20 rounded'>
                      <div
                        className='h-full rounded bg-blue-500'
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </td>
                  <td>
                    <div className='flex items-center justify-end gap-1'>
                      <Button
                        variant='ghost'
                        size='sm'
                        onClick={() => setSelected(row.id)}
                      >
                        {t('Details')}
                      </Button>
                      {!archived && <OrganizationEditor org={row} />}
                      {row.revoke_count > 0 && (
                        <RevokeCodes
                          name={row.name}
                          id={row.id}
                          count={row.revoke_count}
                          quota={row.available + row.disabled}
                        />
                      )}
                      {!archived && (
                        <Button
                          variant='ghost'
                          className='text-destructive'
                          size='sm'
                          onClick={() => setArchive(row)}
                        >
                          {t('Archive')}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!rows.length && (
          <p className='text-muted-foreground p-8 text-center text-sm'>
            {report.isLoading ? t('Loading...') : t('No organizations found')}
          </p>
        )}
      </div>
      {selected && (
        <OrganizationDetails
          id={selected}
          close={() => {
            setSelected(undefined)
            void report.refetch()
          }}
        />
      )}
      {archive && (
        <ConfirmDialog
          destructive
          open
          onOpenChange={(v) => {
            if (!v) setArchive(undefined)
          }}
          title={t('Archive organization')}
          desc={t(
            'Archive {{name}}? Existing codes remain redeemable and all history is retained.',
            { name: archive.name }
          )}
          confirmText={t('Archive')}
          isLoading={action.isPending}
          handleConfirm={() =>
            action.mutate(
              { type: 'archive', id: archive.id },
              { onSuccess: () => setArchive(undefined) }
            )
          }
        />
      )}
    </div>
  )
}
