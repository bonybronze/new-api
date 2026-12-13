import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  combineBillingExpr,
  parseTiersFromExpr,
  splitBillingExprAndRequestRules,
} from './billing-expr'
import {
  generateExprFromVisualConfig,
  normalizeVisualTier,
  tryParseVisualConfig,
  evalExprLocally,
} from './tier-expr'

test('existing GPT pricing stays v1 and round-trips without changing the cache policy', () => {
  const expr = 'tier("base", p * 2 + c * 8 + cr * 0.04)'
  const config = tryParseVisualConfig(expr)
  assert.ok(config)
  assert.equal(generateExprFromVisualConfig(config), expr)
  assert.notEqual(config.cacheReadGroupRatio, false)
})

test('cache read and write group policies survive editing, rule composition and log parsing', () => {
  for (const read of [true, false]) {
    for (const write of [true, false]) {
      const config = {
        version: 2 as const,
        cacheReadGroupRatio: read,
        cacheWriteGroupRatio: write,
        tiers: [
          normalizeVisualTier({
            label: 'base',
            input_unit_cost: 2,
            output_unit_cost: 8,
            cache_read_unit_cost: 0.039998,
            cache_create_unit_cost: 0.017,
            cache_create_1h_unit_cost: 0.025,
          }),
        ],
      }
      const expr = generateExprFromVisualConfig(config)
      const rule = '(weekday("Asia/Shanghai") == 6 ? 0.5 : 1)'
      const combined = combineBillingExpr(expr, rule)
      assert.ok(combined.startsWith('v2:('))
      const split = splitBillingExprAndRequestRules(combined)
      assert.equal(split.billingExpr, expr)
      assert.equal(split.requestRuleExpr, rule)
      const parsed = tryParseVisualConfig(split.billingExpr)
      assert.ok(parsed)
      assert.equal(parsed.cacheReadGroupRatio, read)
      assert.equal(parsed.cacheWriteGroupRatio, write)
      assert.equal(generateExprFromVisualConfig(parsed), expr)
      const tiers = parseTiersFromExpr(combined)
      assert.equal(tiers.length, 1)
      assert.equal(tiers[0].cacheReadPrice, 0.039998)
      assert.equal(tiers[0].cacheCreatePrice, 0.017)
      assert.equal(tiers[0].cacheCreate1hPrice, 0.025)
      assert.equal(tiers[0].outputPrice, 8)
    }
  }
})

test('multiple v2 tiers preserve their conditions and refuse lossy visual conversion', () => {
  const config = {
    version: 2 as const,
    cacheReadGroupRatio: false,
    tiers: [
      normalizeVisualTier({
        label: 'short',
        conditions: [{ var: 'len', op: '<=', value: 200000 }],
        input_unit_cost: 2,
        output_unit_cost: 8,
        cache_read_unit_cost: 0.04,
      }),
      normalizeVisualTier({
        label: 'long',
        input_unit_cost: 4,
        output_unit_cost: 16,
        cache_read_unit_cost: 0.08,
      }),
    ],
  }
  const expr = generateExprFromVisualConfig(config)
  const parsed = tryParseVisualConfig(expr)
  assert.ok(parsed)
  assert.equal(generateExprFromVisualConfig(parsed), expr)
  assert.equal(parseTiersFromExpr(expr).length, 2)
  assert.equal(tryParseVisualConfig(`${expr} + 100`), null)
  assert.equal(
    tryParseVisualConfig('v2:tier("base", group(p * 2) + c * 8 + cr * 0.04)'),
    null
  )
})

test('v2 estimator uses the same base prices with a neutral preview group ratio', () => {
  const result = evalExprLocally(
    'v2:tier("base", group(p * 2 + c * 8) + cr * 0.04)',
    1560,
    1222,
    {
      cacheReadTokens: 65280,
      cacheCreateTokens: 0,
      cacheCreate1hTokens: 0,
    cacheCreate12hTokens: 0,
      imageTokens: 0,
      imageOutputTokens: 0,
      audioInputTokens: 0,
      audioOutputTokens: 0,
    }
  )
  assert.equal(result.error, null)
  assert.equal(result.matchedTier, 'base')
  assert.ok(Math.abs(result.cost - 15507.2) < 0.000001)
})


test('OpenAI 12h expression round-trips and selects the full-context tier', () => {
  const expression = 'len <= 272000 ? tier("standard", p * 8 + c * 40 + cr * 0.4 + cc * 10 + cc12h * 20) : tier("long_context", p * 16 + c * 60 + cr * 0.8 + cc * 20 + cc12h * 40)'
  const config = tryParseVisualConfig(expression)
  assert.ok(config)
  assert.equal(generateExprFromVisualConfig(config), expression)
  const tiers = parseTiersFromExpr(expression)
  assert.equal(tiers[0].cacheCreate12hPrice, 20)
  const extras = { cacheReadTokens: 4000, cacheCreateTokens: 3000, cacheCreate1hTokens: 0, cacheCreate12hTokens: 4000, imageTokens: 0, imageOutputTokens: 0, audioInputTokens: 0, audioOutputTokens: 0 }
  assert.deepEqual(evalExprLocally(expression, 1000, 0, extras), {cost: 119600, matchedTier: 'standard', error: null})
  assert.equal(evalExprLocally(expression, 261000, 0, extras).matchedTier, 'standard')
  assert.equal(evalExprLocally(expression, 261001, 0, extras).matchedTier, 'long_context')
  config.version = 2
  config.cacheWriteGroupRatio = false
  const v2 = generateExprFromVisualConfig(config)
  assert.equal(tryParseVisualConfig(v2)?.cacheWriteGroupRatio, false)
})
