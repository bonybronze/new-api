import { useSystemConfigStore } from '@/stores/system-config-store'

// Pricing editors only change the label; their numeric values are never converted.
export function usePricingSymbol(): string {
  return useSystemConfigStore((state) => {
    const currency = state.config.currency
    if (currency.quotaDisplayType === 'CNY') return '¥'
    if (currency.quotaDisplayType === 'CUSTOM') {
      return (currency.customCurrencySymbol ?? '').trim() || '¤'
    }
    return '$'
  })
}
