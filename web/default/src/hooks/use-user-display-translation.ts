import { useMemo } from 'react'
import { useTranslation as useBaseTranslation } from 'react-i18next'

import { useSystemConfigStore } from '@/stores/system-config-store'

// Rebuild memoized prices, columns and chart specifications on currency changes,
// as well as language changes, without remounting forms or clearing their drafts.
export function useTranslation() {
  const translation = useBaseTranslation()
  const currency = useSystemConfigStore((state) => state.config.currency)
  const t = useMemo(
    () => translation.t.bind(null) as typeof translation.t,
    // Currency is intentionally an invalidation dependency for downstream memos.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [translation.t, translation.i18n.resolvedLanguage, currency]
  )
  return { ...translation, t }
}
