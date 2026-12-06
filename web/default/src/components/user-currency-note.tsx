import { useTranslation } from '@/hooks/use-user-display-translation'
import {
  getUserDisplayRate,
  isUserUSDDisplay,
} from '@/lib/user-display-currency'

export function UserCurrencyNote() {
  const { t } = useTranslation()
  if (!isUserUSDDisplay()) return null
  return (
    <p className='text-muted-foreground text-xs'>
      {t(
        'USD display only · 1 USD = {{rate}} CNY. Billing and payments are unchanged.',
        { rate: getUserDisplayRate() }
      )}
    </p>
  )
}
