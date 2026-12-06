import i18n from '@/i18n/config'

import * as billing from './currency'
import type { CurrencyFormatOptions } from './currency'

export * from './currency'

export function getUserDisplayRate(): number {
  const value = billing.getCurrencyDisplay().config.frontendUsdCnyExchangeRate
  return Number.isFinite(value) && value > 0 ? value : 6.7
}

export function isUserUSDDisplay(): boolean {
  const language = (
    i18n.resolvedLanguage ||
    i18n.language ||
    'en'
  ).toLowerCase()
  const simplified = ['zh', 'zh-cn', 'zh-sg', 'zh-hans'].includes(language)
  return (
    billing.getCurrencyDisplay().config.quotaDisplayType === 'CNY' &&
    !simplified
  )
}

export function getCurrencyDisplay() {
  const original = billing.getCurrencyDisplay()
  if (!isUserUSDDisplay()) return original
  return {
    config: original.config,
    meta: {
      kind: 'custom' as const,
      symbol: 'US$',
      exchangeRate: original.config.usdExchangeRate / getUserDisplayRate(),
    },
  }
}

export function formatCurrencyFromUSD(
  value: number | null | undefined,
  options?: CurrencyFormatOptions
): string {
  if (!isUserUSDDisplay()) return billing.formatCurrencyFromUSD(value, options)
  const { meta } = getCurrencyDisplay()
  const rate = 'exchangeRate' in meta ? meta.exchangeRate : 1
  return billing.formatAmountForDisplay(
    value == null ? value : value * rate,
    meta,
    { digitsSmall: 6, ...options }
  )
}

export function formatBillingCurrencyFromUSD(
  value: number | null | undefined,
  options?: CurrencyFormatOptions
): string {
  if (!isUserUSDDisplay()) {
    return billing.formatBillingCurrencyFromUSD(value, options)
  }
  return formatCurrencyFromUSD(value, options)
}

export function formatQuotaWithCurrency(
  quota: number | null | undefined,
  options?: CurrencyFormatOptions
): string {
  return formatCurrencyFromUSD(
    quota == null
      ? quota
      : quota / billing.getCurrencyDisplay().config.quotaPerUnit,
    options
  )
}

export function getCurrencyLabel(): string {
  return isUserUSDDisplay() ? 'USD' : billing.getCurrencyLabel()
}
