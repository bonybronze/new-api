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
import { useTranslation } from 'react-i18next'

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'

export function SmartGroupAssignmentBadge() {
  const { t } = useTranslation()

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            tabIndex={0}
            className='bg-muted text-muted-foreground focus-visible:ring-ring inline-flex shrink-0 cursor-help items-center rounded border px-1.5 py-0.5 text-[10px] font-medium focus-visible:ring-2 focus-visible:outline-none'
          />
        }
      >
        {t('Smart group access')}
      </TooltipTrigger>
      <TooltipContent>
        {t(
          'You have access to this pricing group through a smart group. When using a smart-group API key, request parameters determine the final pricing group and its billing multiplier.'
        )}
      </TooltipContent>
    </Tooltip>
  )
}
