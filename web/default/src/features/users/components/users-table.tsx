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
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { OnChangeFn, SortingState } from '@tanstack/react-table'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  DISABLED_ROW_DESKTOP,
  DISABLED_ROW_MOBILE,
  DataTablePage,
  useDataTable,
} from '@/components/data-table'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useMediaQuery } from '@/hooks'
import { useTableUrlState } from '@/hooks/use-table-url-state'
import { formatQuota } from '@/lib/format'

import { getUsers, searchUsers } from '../api'
import {
  USER_STATUS,
  getUserStatusOptions,
  getUserRoleOptions,
  isUserDeleted,
} from '../constants'
import type { User } from '../types'
import { DataTableBulkActions } from './data-table-bulk-actions'
import { useUsersColumns } from './users-columns'
import { useUsers } from './users-provider'

const route = getRouteApi('/_authenticated/users/')

function isDisabledUserRow(user: User) {
  return isUserDeleted(user) || user.status === USER_STATUS.DISABLED
}

export function UsersTable() {
  const { t } = useTranslation()
  const columns = useUsersColumns()
  const { refreshTrigger } = useUsers()
  const isMobile = useMediaQuery('(max-width: 640px)')
  const [sorting, setSorting] = useState<SortingState>([])
  const search = route.useSearch()
  const navigate = route.useNavigate()
  const globalFilter = search.filter ?? ''
  const [draft, setDraft] = useState({
    applied: globalFilter,
    value: globalFilter,
  })
  const searchPlaceholder = t('Filter by username, name or email...')

  // Synchronize the draft when navigating to another committed keyword.
  if (draft.applied !== globalFilter) {
    setDraft({ applied: globalFilter, value: globalFilter })
  }

  const {
    columnFilters,
    onColumnFiltersChange,
    pagination,
    onPaginationChange,
    ensurePageInRange,
  } = useTableUrlState({
    search,
    navigate,
    pagination: { defaultPage: 1, defaultPageSize: isMobile ? 10 : 20 },
    globalFilter: { enabled: false },
    columnFilters: [
      { columnId: 'status', searchKey: 'status', type: 'array' },
      { columnId: 'role', searchKey: 'role', type: 'array' },
      { columnId: 'group', searchKey: 'group', type: 'string' },
    ],
  })
  const onGlobalFilterChange: OnChangeFn<string> = (updater) => {
    const value = (
      typeof updater === 'function' ? updater(globalFilter) : updater
    ).trim()
    setDraft({ applied: globalFilter, value })
    void navigate({
      search: (prev) => ({
        ...prev,
        filter: value || undefined,
        page: undefined,
      }),
    })
  }
  const handleSearch = () => onGlobalFilterChange(draft.value)

  const statusFilter =
    (columnFilters.find((filter) => filter.id === 'status')?.value as
      | string[]
      | undefined) ?? []
  const roleFilter =
    (columnFilters.find((filter) => filter.id === 'role')?.value as
      | string[]
      | undefined) ?? []
  const groupFilter =
    (columnFilters.find((filter) => filter.id === 'group')?.value as string) ??
    ''
  const activeSort = sorting[0]
  const sortParams =
    activeSort?.id === 'quota'
      ? {
          sort: 'quota' as const,
          sort_order: activeSort.desc ? ('desc' as const) : ('asc' as const),
        }
      : {}
  const handleSortingChange: OnChangeFn<SortingState> = (updater) => {
    setSorting((previous) => {
      const next = typeof updater === 'function' ? updater(previous) : updater
      if (pagination.pageIndex > 0) {
        onPaginationChange({ ...pagination, pageIndex: 0 })
      }
      return next
    })
  }

  // Fetch data with React Query
  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      'users',
      pagination.pageIndex + 1,
      pagination.pageSize,
      globalFilter,
      statusFilter,
      roleFilter,
      groupFilter,
      sortParams,
      refreshTrigger,
    ],
    queryFn: async () => {
      const hasFilter = globalFilter?.trim()
      const hasColumnFilter =
        statusFilter.length > 0 || roleFilter.length > 0 || Boolean(groupFilter)
      const params = {
        p: pagination.pageIndex + 1,
        page_size: pagination.pageSize,
        ...sortParams,
      }

      const result =
        hasFilter || hasColumnFilter
          ? await searchUsers({
              ...params,
              keyword: globalFilter,
              status: statusFilter[0] ?? '',
              role: roleFilter[0] ?? '',
              group: groupFilter,
            })
          : await getUsers(params)

      if (!result.success) {
        toast.error(
          result.message || `Failed to ${hasFilter ? 'search' : 'load'} users`
        )
        return { items: [], total: 0, totalQuotaRemaining: 0 }
      }

      return {
        items: result.data?.items || [],
        total: result.data?.total || 0,
        totalQuotaRemaining: result.data?.total_quota_remaining || 0,
      }
    },
    placeholderData: (previousData) => previousData,
  })

  const users = data?.items || []
  const currentPageQuotaRemaining = users.reduce(
    (total, user) => total + user.quota,
    0
  )

  const { table } = useDataTable({
    data: users,
    columns,
    enableRowSelection: true,
    columnFilters,
    globalFilter,
    pagination,
    sorting,
    globalFilterFn: (row, _columnId, filterValue) => {
      const searchValue = String(filterValue).toLowerCase()
      const fields = [
        row.getValue('username'),
        row.original.display_name,
        row.original.email,
      ]
      return fields.some((field) =>
        String(field || '')
          .toLowerCase()
          .includes(searchValue)
      )
    },
    onPaginationChange,
    onSortingChange: handleSortingChange,
    onGlobalFilterChange,
    onColumnFiltersChange,
    manualPagination: true,
    manualSorting: true,
    manualFiltering: true,
    totalCount: data?.total || 0,
    ensurePageInRange,
  })

  return (
    <div className='flex h-full min-h-0 flex-col gap-2'>
      <div className='text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 px-1 text-sm'>
        <span>
          {t('Total remaining quota')}:{' '}
          <span className='text-foreground font-semibold'>
            {formatQuota(data?.totalQuotaRemaining || 0)}
          </span>
        </span>
        <span>
          {t('Current page remaining quota')}:{' '}
          <span className='text-foreground font-semibold'>
            {formatQuota(currentPageQuotaRemaining)}
          </span>
        </span>
      </div>
      <div className='min-h-0 flex-1'>
        <DataTablePage
          table={table}
          columns={columns}
          isLoading={isLoading}
          isFetching={isFetching}
          emptyTitle={t('No Users Found')}
          emptyDescription={t(
            'No users available. Try adjusting your search or filters.'
          )}
          skeletonKeyPrefix='users-skeleton'
          applyHeaderSize
          toolbarProps={{
            customSearch: (
              <div className='flex w-full min-w-0 items-center gap-2 sm:w-auto'>
                <Input
                  aria-label={searchPlaceholder}
                  placeholder={searchPlaceholder}
                  value={draft.value}
                  onChange={(event) =>
                    setDraft({
                      applied: globalFilter,
                      value: event.target.value,
                    })
                  }
                  onKeyDown={(event) => {
                    if (
                      event.key === 'Enter' &&
                      !event.nativeEvent.isComposing &&
                      event.keyCode !== 229
                    ) {
                      event.preventDefault()
                      handleSearch()
                    }
                  }}
                  className='min-w-0 sm:w-[200px] lg:w-[240px]'
                />
                <Button type='button' onClick={handleSearch}>
                  {t('Search')}
                </Button>
              </div>
            ),
            hasAdditionalFilters: draft.value !== globalFilter,
            filters: [
              {
                columnId: 'status',
                title: t('Status'),
                options: getUserStatusOptions(t),
                singleSelect: true,
              },
              {
                columnId: 'role',
                title: t('Role'),
                options: getUserRoleOptions(t),
                singleSelect: true,
              },
            ],
          }}
          getRowClassName={(row, { isMobile }) => {
            if (!isDisabledUserRow(row.original)) return undefined
            return isMobile ? DISABLED_ROW_MOBILE : DISABLED_ROW_DESKTOP
          }}
          bulkActions={<DataTableBulkActions table={table} />}
        />
      </div>
    </div>
  )
}
