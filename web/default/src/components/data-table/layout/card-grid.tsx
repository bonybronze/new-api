import type { Row, Table } from '@tanstack/react-table'
import { Database } from 'lucide-react'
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
import * as React from 'react'
import { useTranslation } from 'react-i18next'

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { tableHasCompactMeta } from './card-cell-utils'
import { CardRowContent } from './card-row-content'

/** Helpers passed to a custom {@link DataTableCardGridProps.renderCard}. */
export type DataTableCardHelpers = {
  /**
   * Whether the table declares compact card meta (`mobileTitle`/`mobileBadge`).
   * Provided so custom renderers can match the default layout decision.
   */
  compact: boolean
  /**
   * Row selection state captured before entering memoized custom card renderers.
   */
  isSelected: boolean
}

export interface DataTableCardGridProps<TData> {
  table: Table<TData>
  isLoading?: boolean
  emptyTitle?: string
  emptyDescription?: string
  emptyIcon?: React.ReactNode
  getRowKey?: (row: Row<TData>) => string | number
  getRowClassName?: (row: Row<TData>) => string | undefined
  /**
   * Custom card renderer. When omitted, cards render generically from the
   * column definitions via {@link CardRowContent} (driven by column meta).
   */
  renderCard?: (
    row: Row<TData>,
    helpers: DataTableCardHelpers
  ) => React.ReactNode
  cardGroupBy?: (row: Row<TData>) => {
    key: string
    label: React.ReactNode
    count?: number
    sort?: number
  } | null
  /**
   * Responsive grid className override. Defaults to a 1/2/3-column grid.
   */
  gridClassName?: string
  /** Stable key prefix for skeleton cards. */
  skeletonKeyPrefix?: string
}

const DEFAULT_GRID_CLASSNAME =
  'grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-2 lg:grid-cols-3'

function CardGridSkeleton(props: {
  gridClassName?: string
  keyPrefix?: string
}) {
  const prefix = props.keyPrefix ?? 'card-skeleton'
  return (
    <div className={props.gridClassName ?? DEFAULT_GRID_CLASSNAME}>
      {[1, 2, 3, 4, 5, 6].map((i) => (
        <div
          key={`${prefix}-${i}`}
          className='space-y-3 rounded-lg border bg-(--table-row) p-3'
        >
          <div className='flex items-center justify-between gap-2'>
            <Skeleton className='h-4 w-32' />
            <Skeleton className='h-5 w-16 rounded-md' />
          </div>
          <div className='grid grid-cols-2 gap-x-3 gap-y-1.5'>
            {[1, 2, 3, 4].map((j) => (
              <div key={j}>
                <Skeleton className='mb-1 h-2 w-8' />
                <Skeleton className='h-4 w-full' />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * Desktop card view for table data — a responsive grid of bordered cards.
 *
 * Renders the same per-row content as {@link MobileCardList} (via
 * {@link CardRowContent}) unless a custom `renderCard` is supplied. This keeps
 * the card view reusable across any table with zero per-feature work while
 * still allowing a bespoke card design when desired.
 *
 * The default generic card omits the `select` column. Custom `renderCard`
 * implementations can use `helpers.isSelected` to keep selection UI in sync.
 */
export function DataTableCardGrid<TData>(props: DataTableCardGridProps<TData>) {
  const { t } = useTranslation()

  const resolvedEmptyTitle = props.emptyTitle ?? t('No Data')
  const resolvedEmptyDescription =
    props.emptyDescription ?? t('No data available')

  const visibleColumns = props.table.getVisibleLeafColumns()
  const compact = React.useMemo(
    () => tableHasCompactMeta(props.table),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleColumns]
  )

  if (props.isLoading) {
    return (
      <CardGridSkeleton
        gridClassName={props.gridClassName}
        keyPrefix={props.skeletonKeyPrefix}
      />
    )
  }

  const rows = props.table.getRowModel().rows

  if (!rows || rows.length === 0) {
    return (
      <div className='rounded-lg border p-6'>
        <Empty className='border-none p-0'>
          <EmptyHeader>
            <EmptyMedia variant='icon'>
              {props.emptyIcon ?? <Database className='size-6' />}
            </EmptyMedia>
            <EmptyTitle>{resolvedEmptyTitle}</EmptyTitle>
            <EmptyDescription>{resolvedEmptyDescription}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  const groups = props.cardGroupBy
    ? rows.reduce<
        Array<{
          key: string
          label: React.ReactNode
          count?: number
          sort?: number
          rows: Row<TData>[]
        }>
      >((result, row) => {
        const group = props.cardGroupBy?.(row)
        if (!group) {
          result.push({ key: `row-${row.id}`, label: '', rows: [row] })
          return result
        }
        let existing = result.find((item) => item.key === group.key)
        if (!existing) {
          existing = { ...group, rows: [] }
          result.push(existing)
        }
        existing.rows.push(row)
        return result
      }, [])
    : [{ key: 'all', label: '', count: undefined, sort: undefined, rows }]
  if (props.cardGroupBy) {
    groups.sort(
      (a, b) =>
        (a.sort ?? Number.MAX_SAFE_INTEGER) -
        (b.sort ?? Number.MAX_SAFE_INTEGER)
    )
  }

  const renderRow = (row: Row<TData>) => {
    const key = props.getRowKey ? props.getRowKey(row) : row.id
    const isSelected = row.getIsSelected()
    return (
      <div
        key={key}
        data-slot='data-table-card'
        data-state={isSelected ? 'selected' : undefined}
        className={cn(
          'rounded-lg border bg-(--data-table-card-bg,var(--table-row)) px-3 py-2.5 transition-[background-color,border-color] duration-150 data-[state=selected]:[--data-table-card-bg:color-mix(in_oklch,var(--primary)_7%,var(--table-row))] data-[state=selected]:border-primary/40',
          props.getRowClassName?.(row)
        )}
      >
        {props.renderCard ? (
          props.renderCard(row, { compact, isSelected })
        ) : (
          <CardRowContent row={row} compact={compact} />
        )}
      </div>
    )
  }

  return (
    <div
      className={
        props.cardGroupBy
          ? 'space-y-3'
          : (props.gridClassName ?? DEFAULT_GRID_CLASSNAME)
      }
    >
      {groups.map((group) =>
        props.cardGroupBy ? (
          <details
            key={group.key}
            open={
              localStorage.getItem(`channel-category-open:${group.key}`) !==
              'false'
            }
            className='group rounded-lg border'
          >
            <summary
              onClick={(event) => {
                event.preventDefault()
                const details = event.currentTarget
                  .parentElement as HTMLDetailsElement
                details.open = !details.open
                localStorage.setItem(
                  `channel-category-open:${group.key}`,
                  String(details.open)
                )
              }}
              className='flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-sm font-semibold [&::-webkit-details-marker]:hidden'
            >
              <span>{group.label}</span>
              <span className='text-muted-foreground text-xs'>
                {group.count ?? group.rows.length}
              </span>
            </summary>
            <div
              className={`${props.gridClassName ?? DEFAULT_GRID_CLASSNAME} border-t p-2`}
            >
              {group.rows.map(renderRow)}
            </div>
          </details>
        ) : (
          <div
            key={group.key}
            className={props.gridClassName ?? DEFAULT_GRID_CLASSNAME}
          >
            {group.rows.map(renderRow)}
          </div>
        )
      )}
    </div>
  )
}
