import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { processChartData } from '@/features/dashboard/lib/charts'
import { formatRequestPrice } from '@/features/pricing/lib/price'
import type { PricingModel } from '@/features/pricing/types'
import i18n from '@/i18n/config'
import {
  DEFAULT_CURRENCY_CONFIG,
  useSystemConfigStore,
} from '@/stores/system-config-store'

import { formatLocalCurrencyAmount } from './currency'
import {
  formatQuota as formatOriginalQuota,
  parseQuotaFromDollars,
} from './format'
import {
  getCurrencyDisplay,
  getCurrencyLabel,
  getUserDisplayRate,
  isUserUSDDisplay,
} from './user-display-currency'
import { formatQuota, formatLogQuota } from './user-display-format'

const originalConfig = useSystemConfigStore.getState().config
const originalLanguage = i18n.language
after(async () => {
  useSystemConfigStore.getState().setConfig(originalConfig)
  await i18n.changeLanguage(originalLanguage)
})

test('dashboard totals and plotted amounts switch units together without mutating raw quotas', async () => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...DEFAULT_CURRENCY_CONFIG,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 1,
      frontendUsdCnyExchangeRate: 6.7,
    },
  })
  const quota = 670 * DEFAULT_CURRENCY_CONFIG.quotaPerUnit
  const rows = [
    {
      created_at: 1796515200,
      model_name: 'example',
      use_group: 'default',
      count: 2,
      quota,
    },
  ]
  await i18n.changeLanguage('en')
  const overseas = processChartData(rows)
  assert.equal(overseas.totalQuotaDisplay, 'US$100.00')
  const chartData = overseas.spec_line.data as {
    values: { Usage: number; rawQuota: number }[]
  }[]
  assert.equal(
    chartData[0].values.reduce((sum, row) => sum + row.Usage, 0),
    100
  )
  assert.equal(
    chartData[0].values.reduce((sum, row) => sum + row.rawQuota, 0),
    quota
  )
  await i18n.changeLanguage('zh')
  assert.equal(processChartData(rows).totalQuotaDisplay, '¥670.00')
  assert.equal(rows[0].quota, quota)
})

test('CNY language display converts read-only values without changing quota inputs or payments', async () => {
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...DEFAULT_CURRENCY_CONFIG,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 1,
      frontendUsdCnyExchangeRate: 6.7,
    },
  })
  await i18n.changeLanguage('zh')
  const quota = 670 * DEFAULT_CURRENCY_CONFIG.quotaPerUnit
  const chinese = formatQuota(quota)
  const parsedQuota = parseQuotaFromDollars(670)
  const payment = formatLocalCurrencyAmount(730)
  const model = {
    quota_type: 1,
    model_price: 0.67,
    enable_groups: ['default'],
    group_ratio: { default: 1 },
  } as unknown as PricingModel
  const chinesePrice = formatRequestPrice(model)
  assert.equal(chinese, formatOriginalQuota(quota))
  assert.equal(isUserUSDDisplay(), false)

  for (const language of ['en', 'ja', 'fr', 'ru', 'vi']) {
    await i18n.changeLanguage(language)
    assert.match(formatQuota(quota), /^US\$\s*100$/)
    assert.match(formatRequestPrice(model), /^US\$\s*0\.1$/)
    assert.equal(getCurrencyLabel(), 'USD')
    assert.equal(parseQuotaFromDollars(670), parsedQuota)
    assert.equal(formatLocalCurrencyAmount(730), payment)
    assert.equal(formatOriginalQuota(quota), chinese)
    assert.match(formatLogQuota(1), /[1-9]/)
  }
  await i18n.changeLanguage('zh')
  assert.equal(formatQuota(quota), chinese)
  assert.equal(formatRequestPrice(model), chinesePrice)
})

test('display rate is independent of the existing site rate and changes on demand', async () => {
  await i18n.changeLanguage('en')
  useSystemConfigStore.getState().setConfig({
    currency: {
      ...DEFAULT_CURRENCY_CONFIG,
      quotaDisplayType: 'CNY',
      usdExchangeRate: 7,
      frontendUsdCnyExchangeRate: 2,
    },
  })
  assert.equal(getCurrencyDisplay().meta.kind, 'custom')
  assert.match(
    formatQuota(10 * DEFAULT_CURRENCY_CONFIG.quotaPerUnit),
    /^US\$\s*35$/
  )
  for (const invalidRate of [0, -1, Number.NaN, Infinity]) {
    useSystemConfigStore.getState().setConfig({
      currency: {
        ...useSystemConfigStore.getState().config.currency,
        frontendUsdCnyExchangeRate: invalidRate,
      },
    })
    assert.equal(getUserDisplayRate(), 6.7)
  }
})

test('USD, tokens and custom-currency sites retain their original display', async () => {
  await i18n.changeLanguage('en')
  for (const quotaDisplayType of ['USD', 'TOKENS', 'CUSTOM'] as const) {
    useSystemConfigStore.getState().setConfig({
      currency: {
        ...DEFAULT_CURRENCY_CONFIG,
        quotaDisplayType,
        customCurrencySymbol: '€',
        customCurrencyExchangeRate: 0.9,
      },
    })
    assert.equal(isUserUSDDisplay(), false)
    assert.equal(formatQuota(500000), formatOriginalQuota(500000))
  }
})
