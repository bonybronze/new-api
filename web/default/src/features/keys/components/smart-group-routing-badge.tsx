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
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import type {
  SmartGroupRoutingDestination,
  SmartGroupRoutingNode,
  SmartGroupRoutingTarget,
  UserGroupInfo,
} from '@/lib/api'

type RoutingDestinations = Record<string, SmartGroupRoutingDestination>

function RoutingBranch({
  condition,
  target,
  destinations,
}: {
  condition: ReactNode
  target: SmartGroupRoutingTarget
  destinations?: RoutingDestinations
}) {
  const { t } = useTranslation()
  const destination = target.group ? destinations?.[target.group] : undefined

  return (
    <li className='border-border space-y-1 border-s py-0.5 ps-2'>
      <p className='[overflow-wrap:anywhere]'>{condition}</p>
      {target.node ? (
        <RoutingBranches node={target.node} destinations={destinations} />
      ) : (
        <p className='text-muted-foreground flex flex-wrap items-center gap-x-1 [overflow-wrap:anywhere]'>
          <span aria-hidden='true'>→</span>
          <span>{t('Pricing group')}</span>
          <span className='text-foreground font-medium'>{target.group}</span>
          {destination?.ratio !== undefined && (
            <Badge variant='outline' className='font-mono'>
              {destination.ratio}×
            </Badge>
          )}
          {destination?.available === false && (
            <span>{t('Unavailable for your account')}</span>
          )}
        </p>
      )}
    </li>
  )
}

function RoutingBranches({
  node,
  destinations,
}: {
  node: SmartGroupRoutingNode
  destinations?: RoutingDestinations
}) {
  const { t } = useTranslation()

  return (
    <div className='space-y-1'>
      <p className='text-muted-foreground [overflow-wrap:anywhere]'>
        {t('Check request parameter')}{' '}
        <code className='text-foreground font-semibold'>{node.parameter}</code>
      </p>
      {node.mode === 'presence' && (
        <p className='text-muted-foreground'>
          {t('False and zero count as values.')}
        </p>
      )}
      {node.mode === 'value' &&
        node.parameter.includes('[]') &&
        (node.routes?.length ?? 0) > 1 && (
          <p className='text-muted-foreground'>
            {t(
              'If several array items match, the first matching branch shown here is used.'
            )}
          </p>
        )}
      <ul className='space-y-1'>
        {node.mode === 'value' ? (
          <>
            {node.routes?.map((route) => (
              <RoutingBranch
                key={route.values.join('\u0000')}
                condition={
                  <>
                    {t('Matches any of')} <code>{route.values.join(', ')}</code>
                  </>
                }
                target={route.target}
                destinations={destinations}
              />
            ))}
            <RoutingBranch
              condition={t('Default if missing or unmatched')}
              target={node.default}
              destinations={destinations}
            />
          </>
        ) : (
          <>
            <RoutingBranch
              condition={t('Has a value')}
              target={node.present}
              destinations={destinations}
            />
            <RoutingBranch
              condition={t('Missing or empty')}
              target={node.absent}
              destinations={destinations}
            />
          </>
        )}
      </ul>
    </div>
  )
}

export function SmartGroupRoutingBadge(props: {
  name: string
  info: UserGroupInfo
}) {
  const { t } = useTranslation()
  const title = t('Routing rules for {{group}}', { group: props.name })

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={180}
        closeDelay={200}
        aria-label={title}
        className='focus-visible:ring-ring pointer-events-auto relative z-10 inline-flex shrink-0 cursor-help rounded-full focus-visible:ring-2 focus-visible:outline-none'
      >
        <Badge
          variant='outline'
          className='h-4 border-red-600/30 bg-red-500/10 px-1 text-[9px] text-red-700 dark:text-red-300'
        >
          {t('Smart group')}
        </Badge>
      </PopoverTrigger>
      <PopoverContent
        align='end'
        collisionPadding={8}
        className='w-[min(27rem,calc(100vw-1rem))] gap-2 p-3'
      >
        <PopoverTitle className='[overflow-wrap:anywhere]'>
          {title}
        </PopoverTitle>
        <PopoverDescription className='text-xs'>
          {t(
            'Smart groups route requests to pricing groups based on request parameters. Billing uses the multiplier of the final pricing group.'
          )}
        </PopoverDescription>
        {props.info.routing && (
          <div
            className='focus-visible:ring-ring max-h-[min(23rem,50vh)] overflow-y-auto overscroll-contain rounded border p-2 text-xs focus-visible:ring-2 focus-visible:outline-none'
            tabIndex={0}
          >
            <RoutingBranches
              node={props.info.routing}
              destinations={props.info.routing_targets}
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
