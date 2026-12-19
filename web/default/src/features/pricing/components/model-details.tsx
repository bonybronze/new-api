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
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import {
  ArrowLeft,
  CalendarClock,
  Code2,
  FileText,
  HeartPulse,
  Info,
  Layers,
  Maximize2,
  Sparkles,
  Timer,
} from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'

import { CopyButton } from '@/components/copy-button'
import { StaticDataTable } from '@/components/data-table'
import { sideDrawerContentClassName } from '@/components/drawer-layout'
import { GroupBadge } from '@/components/group-badge'
import { PublicLayout } from '@/components/layout'
import { SmartGroupAssignmentBadge } from '@/components/smart-group-assignment-badge'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { getPerfMetrics } from '@/features/performance-metrics/api'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateTextClass,
} from '@/features/performance-metrics/lib/format'
import { useIsAdmin } from '@/hooks/use-admin'
import { useTranslation } from '@/hooks/use-user-display-translation'
import { getLobeIcon } from '@/lib/lobe-icon'
import {
  formatBillingCurrencyFromUSD,
  formatCurrencyFromUSD,
} from '@/lib/user-display-currency'
import { cn } from '@/lib/utils'

import { DEFAULT_TOKEN_UNIT, QUOTA_TYPE_VALUES } from '../constants'
import { usePricingData } from '../hooks/use-pricing-data'
import {
  getDynamicPriceEntries,
  getDynamicPricingSummary,
  getDynamicPricingTiers,
  isDynamicPricingModel,
} from '../lib/dynamic-price'
import { parseTags } from '../lib/filters'
import {
  getAvailableGroups,
  getVisibleModelGroups,
  isTokenBasedModel,
} from '../lib/model-helpers'
import {
  formatDoubaoOutputPrice,
  formatFixedPrice,
  formatGroupPrice,
} from '../lib/price'
import type {
  ModelCapability,
  PriceType,
  PricingModel,
  PricingUsableGroups,
  ResolutionPricingTable,
  TokenUnit,
} from '../types'
import { DynamicPricingBreakdown } from './dynamic-pricing-breakdown'
import { ModelDescription } from './model-description'
import { ModelDetailsApi } from './model-details-api'
import { ModelDetailsPerformance } from './model-details-performance'

// ----------------------------------------------------------------------------
// Local UI helpers
// ----------------------------------------------------------------------------

function SectionTitle(props: { children: React.ReactNode }) {
  return (
    <h2 className='text-muted-foreground mb-3 text-xs font-semibold tracking-wider uppercase'>
      {props.children}
    </h2>
  )
}

const CAPABILITY_LABEL_KEYS: Record<ModelCapability, string> = {
  function_calling: 'Function calling',
  streaming: 'Streaming',
  vision: 'Vision',
  json_mode: 'JSON mode',
  structured_output: 'Structured output',
  reasoning: 'Reasoning',
  tools: 'Tools',
  system_prompt: 'System prompt',
  web_search: 'Web search',
  code_interpreter: 'Code interpreter',
  caching: 'Prompt caching',
  embeddings: 'Embeddings',
}

const MODALITY_LABEL_KEYS: Record<string, string> = {
  text: 'Text',
  image: 'Image',
  audio: 'Audio',
  video: 'Video',
  file: 'File',
}

const TOKEN_FORMAT = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 1,
})

function formatCatalogTokenCount(tokens: number): string {
  if (!Number.isFinite(tokens) || tokens <= 0) return ''
  if (tokens >= 1_000_000) {
    return `${TOKEN_FORMAT.format(tokens / 1_000_000)}M`
  }
  if (tokens >= 1_000) {
    return `${TOKEN_FORMAT.format(tokens / 1_000)}K`
  }
  return TOKEN_FORMAT.format(tokens)
}

function formatCatalogYearMonth(value?: string): string {
  if (!value) return ''
  const [yearStr, monthStr] = value.split('-')
  const year = Number(yearStr)
  const month = Number(monthStr)
  if (!Number.isFinite(year) || !Number.isFinite(month)) return value
  const date = new Date(Date.UTC(year, month - 1, 1))
  return date.toLocaleString(undefined, { year: 'numeric', month: 'short' })
}

function normalizeCatalogItems(items?: readonly string[]): string[] {
  if (!items) return []
  return items.filter((item) => item.trim().length > 0)
}

function OverviewMetric(props: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: React.ReactNode
  valueClassName?: string
}) {
  const Icon = props.icon

  return (
    <div className='flex min-w-0 items-center gap-2 px-3 py-2'>
      <Icon className='text-muted-foreground/70 size-3.5 shrink-0' />
      <div className='min-w-0 flex-1'>
        <div className='text-muted-foreground truncate text-[10px] font-medium tracking-wider uppercase'>
          {props.label}
        </div>
        <div
          className={cn(
            'text-foreground truncate font-mono text-sm font-semibold tabular-nums',
            props.valueClassName
          )}
        >
          {props.value}
        </div>
      </div>
    </div>
  )
}

function OverviewSummaryGrid(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const metricsQuery = useQuery({
    queryKey: ['perf-metrics', props.model.model_name],
    queryFn: () => getPerfMetrics(props.model.model_name, 24),
    staleTime: 60 * 1000,
  })

  const groups = metricsQuery.data?.data.groups ?? []
  const successRates = groups
    .map((group) => group.success_rate)
    .filter((rate) => Number.isFinite(rate))
  const successRate =
    successRates.length > 0
      ? successRates.reduce((sum, rate) => sum + rate, 0) / successRates.length
      : Number.NaN
  const tpsValues = groups
    .map((group) => group.avg_tps)
    .filter((value) => value > 0)
  const avgTps =
    tpsValues.length > 0
      ? tpsValues.reduce((sum, value) => sum + value, 0) / tpsValues.length
      : 0
  const latencyValues = groups
    .map((group) => group.avg_latency_ms)
    .filter((value) => value > 0)
  const avgLatency =
    latencyValues.length > 0
      ? Math.round(
          latencyValues.reduce((sum, value) => sum + value, 0) /
            latencyValues.length
        )
      : 0

  return (
    <div className='bg-muted/20 grid overflow-hidden rounded-lg border sm:grid-cols-3 sm:divide-x'>
      <OverviewMetric
        icon={Timer}
        label='TPS'
        value={formatThroughput(avgTps)}
      />
      <OverviewMetric
        icon={Timer}
        label={t('Average latency')}
        value={formatLatency(avgLatency)}
      />
      <OverviewMetric
        icon={HeartPulse}
        label={t('Success rate')}
        value={formatUptimePct(successRate)}
        valueClassName={getSuccessRateTextClass(successRate)}
      />
    </div>
  )
}

function CatalogPillList(props: { items: string[] }) {
  return (
    <div className='flex min-w-0 flex-wrap gap-1.5'>
      {props.items.map((item) => (
        <span
          key={item}
          className='bg-muted text-muted-foreground rounded-md px-2 py-1 text-xs font-medium'
        >
          {item}
        </span>
      ))}
    </div>
  )
}

function CatalogTextValue(props: { children: React.ReactNode }) {
  return (
    <span className='text-foreground min-w-0 truncate text-sm font-semibold'>
      {props.children}
    </span>
  )
}

function CatalogInfoCell(props: { label: string; children: React.ReactNode }) {
  return (
    <div className='bg-card flex min-w-0 flex-col gap-1 px-3 py-2.5'>
      <span className='text-muted-foreground text-[10px] font-medium tracking-wider uppercase'>
        {props.label}
      </span>
      {props.children}
    </div>
  )
}

function ModalityLabels(props: { items: string[] }) {
  const { t } = useTranslation()
  if (props.items.length === 0) return null

  return (
    <span className='inline-flex items-center gap-1 align-middle'>
      {props.items.map((item) => (
        <span key={item} className='font-medium'>
          {t(MODALITY_LABEL_KEYS[item] ?? item)}
        </span>
      ))}
    </span>
  )
}

function ModelBackendQuickStats(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const model = props.model
  const inputModalities = normalizeCatalogItems(model.input_modalities)
  const outputModalities = normalizeCatalogItems(model.output_modalities)
  const contextLength = model.context_length ?? 0
  const maxOutput = model.max_output_tokens ?? 0
  const knowledgeCutoff = formatCatalogYearMonth(model.knowledge_cutoff)
  const releaseDate = formatCatalogYearMonth(model.release_date)

  const stats: {
    key: string
    icon: React.ComponentType<{ className?: string }>
    label: string
    value: React.ReactNode
    hint?: string
  }[] = []

  if (contextLength > 0) {
    stats.push({
      key: 'context',
      icon: Layers,
      label: t('Context'),
      value: formatCatalogTokenCount(contextLength),
      hint: t('Maximum input window'),
    })
  }

  if (maxOutput > 0) {
    stats.push({
      key: 'max-output',
      icon: Maximize2,
      label: t('Max output'),
      value: formatCatalogTokenCount(maxOutput),
      hint: t('Maximum tokens per response'),
    })
  }

  if (inputModalities.length > 0 || outputModalities.length > 0) {
    stats.push({
      key: 'modalities',
      icon: FileText,
      label: t('Modalities'),
      value: (
        <span className='inline-flex items-center gap-1'>
          <ModalityLabels items={inputModalities} />
          {inputModalities.length > 0 && outputModalities.length > 0 && (
            <span className='text-muted-foreground/40'>→</span>
          )}
          <ModalityLabels items={outputModalities} />
        </span>
      ),
    })
  }

  if (knowledgeCutoff) {
    stats.push({
      key: 'knowledge',
      icon: Sparkles,
      label: t('Knowledge cutoff'),
      value: knowledgeCutoff,
    })
  }

  if (releaseDate) {
    stats.push({
      key: 'release',
      icon: CalendarClock,
      label: t('Released'),
      value: releaseDate,
    })
  }

  if (stats.length === 0) return null

  return (
    <div className='bg-muted/20 grid grid-cols-2 gap-px overflow-hidden rounded-lg border @md/details:grid-cols-3 @2xl/details:grid-cols-5'>
      {stats.map((stat) => {
        const Icon = stat.icon
        return (
          <div
            key={stat.key}
            className='bg-background flex min-w-0 flex-col gap-0.5 px-3 py-2.5'
          >
            <span className='text-muted-foreground inline-flex min-w-0 items-center gap-1 text-[10px] font-medium tracking-wider uppercase'>
              <Icon className='size-3 shrink-0' />
              <span className='truncate'>{stat.label}</span>
            </span>
            <span className='text-foreground truncate text-sm font-semibold tabular-nums'>
              {stat.value}
            </span>
            {stat.hint && (
              <span className='text-muted-foreground/60 truncate text-[10px]'>
                {stat.hint}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}

function ModelBackendSignalsSection(props: { model: PricingModel }) {
  const { t } = useTranslation()
  const capabilities = normalizeCatalogItems(props.model.capabilities)
  const inputModalities = normalizeCatalogItems(props.model.input_modalities)
  const outputModalities = normalizeCatalogItems(props.model.output_modalities)

  if (
    capabilities.length === 0 &&
    inputModalities.length === 0 &&
    outputModalities.length === 0
  ) {
    return null
  }

  return (
    <section>
      <SectionTitle>
        {t('Capabilities')} / {t('Supported modalities')}
      </SectionTitle>
      <div className='grid gap-3 rounded-xl border p-3 @2xl/details:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]'>
        {capabilities.length > 0 ? (
          <CatalogPillList
            items={capabilities.map((capability) =>
              t(
                CAPABILITY_LABEL_KEYS[capability as ModelCapability] ??
                  capability
              )
            )}
          />
        ) : (
          <div />
        )}
        {(inputModalities.length > 0 || outputModalities.length > 0) && (
          <div className='grid gap-2 sm:grid-cols-2'>
            {inputModalities.length > 0 && (
              <div className='flex items-center justify-between gap-3 rounded-lg border px-3 py-2'>
                <span className='text-muted-foreground text-xs font-medium'>
                  {t('Input')}
                </span>
                <CatalogTextValue>
                  <ModalityLabels items={inputModalities} />
                </CatalogTextValue>
              </div>
            )}
            {outputModalities.length > 0 && (
              <div className='flex items-center justify-between gap-3 rounded-lg border px-3 py-2'>
                <span className='text-muted-foreground text-xs font-medium'>
                  {t('Output')}
                </span>
                <CatalogTextValue>
                  <ModalityLabels items={outputModalities} />
                </CatalogTextValue>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function ModelBackendProviderSection(props: {
  model: PricingModel
  showAdminGroups?: boolean
}) {
  const { t } = useTranslation()
  const model = props.model
  const groups = normalizeCatalogItems(model.enable_groups)
  const endpoints = normalizeCatalogItems(model.supported_endpoint_types)
  const tags = parseTags(model.tags)
  const cells: React.ReactNode[] = []

  if (model.vendor_name) {
    cells.push(
      <CatalogInfoCell key='provider' label={t('Provider')}>
        <CatalogTextValue>{model.vendor_name}</CatalogTextValue>
      </CatalogInfoCell>
    )
  }

  cells.push(
    <CatalogInfoCell key='type' label={t('Type')}>
      <CatalogTextValue>
        {model.quota_type === QUOTA_TYPE_VALUES.TOKEN
          ? t('Token-based')
          : t('Per Request')}
      </CatalogTextValue>
    </CatalogInfoCell>
  )

  if (props.showAdminGroups && groups.length > 0) {
    cells.push(
      <CatalogInfoCell key='groups' label={t('Groups')}>
        <CatalogPillList items={groups} />
      </CatalogInfoCell>
    )
  }

  if (endpoints.length > 0) {
    cells.push(
      <CatalogInfoCell key='endpoints' label={t('Endpoints')}>
        <CatalogPillList items={endpoints} />
      </CatalogInfoCell>
    )
  }

  if (tags.length > 0) {
    cells.push(
      <CatalogInfoCell key='tags' label={t('Tags')}>
        <CatalogPillList items={tags} />
      </CatalogInfoCell>
    )
  }

  if (model.parameter_count) {
    cells.push(
      <CatalogInfoCell key='parameters' label={t('Parameters')}>
        <CatalogTextValue>{model.parameter_count}</CatalogTextValue>
      </CatalogInfoCell>
    )
  }

  if (cells.length === 0) return null

  return (
    <section>
      <SectionTitle>{t('Model')}</SectionTitle>
      <div className='border-border/60 bg-border/60 grid grid-cols-1 gap-px overflow-hidden rounded-lg border sm:grid-cols-2'>
        {cells}
      </div>
    </section>
  )
}

function ModelBackendDetailsSection(props: {
  model: PricingModel
  showAdminGroups?: boolean
}) {
  return (
    <>
      <ModelBackendQuickStats model={props.model} />
      <ModelBackendSignalsSection model={props.model} />
      <ModelBackendProviderSection
        model={props.model}
        showAdminGroups={props.showAdminGroups}
      />
    </>
  )
}

// ----------------------------------------------------------------------------
// Model header (always visible above the detail sections)
// ----------------------------------------------------------------------------

function ModelHeader(props: { model: PricingModel }) {
  const { t, i18n } = useTranslation()
  const model = props.model
  const modelIconKey = model.icon || model.vendor_icon
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 20) : null
  const localizedDescription = i18n.resolvedLanguage
    ?.toLowerCase()
    .startsWith('zh')
    ? model.description
    : model.description_en || model.description
  const description = localizedDescription || model.vendor_description || null
  const isSpecialExpression =
    model.billing_mode === 'tiered_expr' &&
    Boolean(model.billing_expr) &&
    getDynamicPricingTiers(model).length === 0

  return (
    <header className='pb-4'>
      <div className='flex items-center gap-2.5'>
        {modelIcon}
        <h1 className='font-mono text-xl font-bold tracking-tight sm:text-2xl'>
          {model.model_name}
        </h1>
        <CopyButton
          value={model.model_name || ''}
          className='size-6'
          iconClassName='size-3'
          tooltip={t('Copy model name')}
          successTooltip={t('Copied!')}
          aria-label={t('Copy model name')}
        />
      </div>
      <div className='mt-1 flex flex-wrap items-center gap-1.5 text-xs'>
        {model.vendor_name && (
          <span className='text-muted-foreground'>{model.vendor_name}</span>
        )}
        <span className='text-muted-foreground/30'>·</span>
        <span className='text-muted-foreground/70'>
          {model.quota_type === QUOTA_TYPE_VALUES.TOKEN
            ? t('Token-based')
            : t('Per Request')}
        </span>
        {model.billing_mode === 'tiered_expr' && model.billing_expr && (
          <>
            <span className='text-muted-foreground/30'>·</span>
            <span className='rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'>
              {isSpecialExpression
                ? t('Special billing expression')
                : t('Dynamic Pricing')}
            </span>
          </>
        )}
      </div>
      {description && (
        <p className='text-muted-foreground mt-2 text-sm leading-relaxed'>
          <ModelDescription text={description} />
        </p>
      )}
    </header>
  )
}

// ----------------------------------------------------------------------------
// Base price card (used in the Overview tab)
// ----------------------------------------------------------------------------

function PriceSection(props: {
  model: PricingModel
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice: boolean
}) {
  const { t } = useTranslation()
  const isTokenBased = isTokenBasedModel(props.model)
  const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'
  const baseGroupKey = '_base'
  const baseGroupRatioMap = { [baseGroupKey]: 1 }
  const dynamicSummary = getDynamicPricingSummary(props.model, {
    tokenUnit: props.tokenUnit,
    showRechargePrice: props.showRechargePrice,
    priceRate: props.priceRate,
    usdExchangeRate: props.usdExchangeRate,
    groupRatioMultiplier: 1,
  })

  const primaryPriceTypes: { label: string; type: PriceType }[] = [
    { label: t('Input'), type: 'input' },
    { label: t('Output'), type: 'output' },
  ]
  const secondaryPriceTypes: {
    label: string
    type: PriceType
    available: boolean
  }[] = [
    {
      label: t('Cached input'),
      type: 'cache',
      available: props.model.cache_ratio != null,
    },
    {
      label: t('Cache write'),
      type: 'create_cache',
      available: props.model.create_cache_ratio != null,
    },
    {
      label: t('Image input'),
      type: 'image',
      available: props.model.image_ratio != null,
    },
    {
      label: t('Audio input'),
      type: 'audio_input',
      available: props.model.audio_ratio != null,
    },
    {
      label: t('Audio output'),
      type: 'audio_output',
      available:
        props.model.audio_ratio != null &&
        props.model.audio_completion_ratio != null,
    },
  ]

  if (dynamicSummary) {
    if (dynamicSummary.isSpecialExpression) {
      return (
        <section>
          <SectionTitle>{t('Base Price')}</SectionTitle>
          <div className='rounded-lg border border-amber-200/70 bg-amber-50/70 p-3 dark:border-amber-500/20 dark:bg-amber-500/10'>
            <div className='text-sm font-medium text-amber-800 dark:text-amber-200'>
              {t('Special billing expression')}
            </div>
            <p className='text-muted-foreground mt-1 text-xs'>
              {t('Unable to parse structured pricing')}
            </p>
            <div className='mt-3'>
              <div className='text-muted-foreground mb-1 text-[10px] font-medium tracking-wider uppercase'>
                {t('Raw expression')}
              </div>
              <code className='text-muted-foreground bg-background/80 block max-h-28 overflow-auto rounded-md border px-2 py-1.5 font-mono text-xs break-all'>
                {dynamicSummary.rawExpression}
              </code>
            </div>
          </div>
        </section>
      )
    }

    return (
      <section>
        <SectionTitle>{t('Base Price')}</SectionTitle>
        {dynamicSummary.primaryEntries.length > 0 ? (
          <div className='grid grid-cols-2 gap-2'>
            {dynamicSummary.primaryEntries.map((entry) => (
              <div
                key={entry.key}
                className='bg-muted/20 rounded-lg border p-3'
              >
                <div className='text-muted-foreground text-xs'>
                  {t(entry.shortLabel)}
                </div>
                <div className='text-foreground mt-1 font-mono text-base font-semibold tabular-nums'>
                  {entry.formatted}
                  <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
                    / {tokenUnitLabel}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className='text-muted-foreground text-sm'>
            {t('Dynamic Pricing')}
          </p>
        )}
        {dynamicSummary.secondaryEntries.length > 0 && (
          <div className='bg-muted/20 mt-3 rounded-lg border px-3 py-2.5'>
            <div className='space-y-1.5'>
              {dynamicSummary.secondaryEntries.map((entry) => (
                <div
                  key={entry.key}
                  className='flex items-baseline justify-between gap-4'
                >
                  <span className='text-muted-foreground/70 text-sm'>
                    {t(entry.shortLabel)}
                  </span>
                  <span className='text-muted-foreground font-mono text-sm tabular-nums'>
                    {entry.formatted}
                    <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
                      / {tokenUnitLabel}
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    )
  }

  if (!isTokenBased) {
    return (
      <section>
        <SectionTitle>{t('Base Price')}</SectionTitle>
        <div className='flex items-baseline justify-between'>
          <span className='text-muted-foreground text-sm'>
            {t('Per request')}
          </span>
          <span className='text-foreground font-mono text-sm font-semibold tabular-nums'>
            {formatFixedPrice(
              props.model,
              baseGroupKey,
              props.showRechargePrice,
              props.priceRate,
              props.usdExchangeRate,
              baseGroupRatioMap
            )}
          </span>
        </div>
      </section>
    )
  }

  const secondaryItems = secondaryPriceTypes.filter((p) => p.available)
  const renderPrice = (type: PriceType) => (
    <>
      {formatGroupPrice(
        props.model,
        baseGroupKey,
        type,
        props.tokenUnit,
        props.showRechargePrice,
        props.priceRate,
        props.usdExchangeRate,
        baseGroupRatioMap
      )}
      <span className='text-muted-foreground/40 ml-1 text-xs font-normal'>
        / {tokenUnitLabel}
      </span>
    </>
  )

  return (
    <section>
      <SectionTitle>{t('Base Price')}</SectionTitle>
      <div className='grid grid-cols-2 gap-2'>
        {primaryPriceTypes.map((item) => (
          <div key={item.type} className='bg-muted/20 rounded-lg border p-3'>
            <div className='text-muted-foreground text-xs'>{item.label}</div>
            <div className='text-foreground mt-1 font-mono text-base font-semibold tabular-nums'>
              {renderPrice(item.type)}
            </div>
          </div>
        ))}
      </div>
      {secondaryItems.length > 0 && (
        <div className='bg-muted/20 mt-3 rounded-lg border px-3 py-2.5'>
          <div className='space-y-1.5'>
            {secondaryItems.map((item) => (
              <div
                key={item.type}
                className='flex items-baseline justify-between gap-4'
              >
                <span className='text-muted-foreground/70 text-sm'>
                  {item.label}
                </span>
                <span className='text-muted-foreground font-mono text-sm tabular-nums'>
                  {renderPrice(item.type)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

function getHiddenResolution(
  props: { model: PricingModel; usableGroup: PricingUsableGroups },
  group: string,
  pricingTable: ResolutionPricingTable
): string | undefined {
  if (!props.usableGroup[group]?.filter_lowest_resolution) return undefined
  return props.model.lowest_resolutions?.[pricingTable]
}

function OpenAIVideoPricingSection(
  props: ModelDetailsContentProps & {
    renderLegacy: (model: PricingModel) => ReactNode
  }
) {
  const { t } = useTranslation()
  const groups = getVisibleModelGroups(props.model, props.usableGroup)
  const [selectedGroup, setSelectedGroup] = useState('')
  const [protocol, setProtocol] = useState('openai')
  const fallback =
    [...groups].sort(
      (a, b) => (props.groupRatio[a] ?? 1) - (props.groupRatio[b] ?? 1)
    )[0] ?? ''
  const group = groups.includes(selectedGroup) ? selectedGroup : fallback
  const hiddenResolution = getHiddenResolution(props, group, 'openai_video')
  const types = props.model.group_channel_types?.[group] ?? []
  const hasOpenAI =
    types.length === 0 || types.includes(1) || types.includes(55)
  const hasLegacy = types.some((type) => type !== 1 && type !== 55)
  const useOpenAI = hasOpenAI && (!hasLegacy || protocol === 'openai')
  const ratio = props.groupRatio[group] ?? 1
  const multiplier = ratio * (props.showRechargePrice ? props.priceRate : 1)
  const reference = props.model.reference_image_pricing
  const legacyModel = {
    ...props.model,
    enable_groups: group ? [group] : [],
  }
  const hasSpecialLegacyPricing = Boolean(
    props.model.image_resolution_pricing ||
    props.model.seedaudio_pricing ||
    props.model.happywan_pricing ||
    (props.model.doubao_video_output_pricing?.length ?? 0) > 0
  )
  return (
    <section className='space-y-3'>
      <div className='flex flex-wrap items-center gap-3'>
        {groups.length > 0 && (
          <label className='flex items-center gap-2 text-sm'>
            <span>{t('Pricing group')}</span>
            <select
              className='bg-background max-w-full rounded-md border px-2 py-1'
              value={group}
              onChange={(event) => setSelectedGroup(event.target.value)}
            >
              {groups.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <span>{ratio}x</span>
          </label>
        )}
        {hasOpenAI && hasLegacy && (
          <label className='flex items-center gap-2 text-sm'>
            <span>{t('API protocol')}</span>
            <select
              className='bg-background rounded-md border px-2 py-1'
              value={protocol}
              onChange={(event) => setProtocol(event.target.value)}
            >
              <option value='openai'>{t('OpenAI video model prices')}</option>
              <option value='legacy'>{t('Other API pricing')}</option>
            </select>
          </label>
        )}
      </div>
      {props.usableGroup[group]?.desc && (
        <p className='text-muted-foreground text-xs'>
          {props.usableGroup[group].desc}
        </p>
      )}
      {useOpenAI ? (
        <>
          <p className='text-muted-foreground text-xs'>
            {t(
              'Video fee = resolution price per second × requested duration × group multiplier.'
            )}
          </p>
          <code className='block text-xs'>POST /v1/videos</code>
          <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-4'>
            {Object.entries(props.model.openai_video_resolution_pricing ?? {})
              .filter(([resolution]) => resolution !== hiddenResolution)
              .sort(([a], [b]) =>
                a.localeCompare(b, undefined, { numeric: true })
              )
              .map(([resolution, price]) => (
                <div
                  key={resolution}
                  className='bg-muted/20 rounded-lg border p-3'
                >
                  <div className='text-muted-foreground text-xs'>
                    {resolution}
                  </div>
                  <div className='mt-1 font-mono text-sm font-semibold'>
                    {formatBillingCurrencyFromUSD(price * multiplier, {
                      digitsLarge: 6,
                      digitsSmall: 6,
                      abbreviate: false,
                    })}{' '}
                    / {t('second')}
                  </div>
                </div>
              ))}
          </div>
          {reference && (
            <div className='rounded-md border p-3 text-sm'>
              {t('Reference image price per image')}:{' '}
              {formatBillingCurrencyFromUSD(reference.unit_price * multiplier)}{' '}
              · {t('Free reference images per request')}: {reference.free_count}
            </div>
          )}
        </>
      ) : (
        <>
          {props.renderLegacy(legacyModel)}
          {!hasSpecialLegacyPricing && (
            <GroupPricingSection
              {...props}
              model={legacyModel}
              showRechargePrice={props.showRechargePrice ?? false}
            />
          )}
        </>
      )}
    </section>
  )
}

function ImageResolutionPricingSection(props: ModelDetailsContentProps) {
  const { t } = useTranslation()
  const prices = props.model.image_resolution_pricing
  const pricingParameter = props.model.image_pricing_parameter ?? 'resolution'
  const pricingParameterLabel = t(
    pricingParameter === 'size' ? 'Size' : 'Resolution'
  )
  const referencePricing = props.model.reference_image_pricing
  const groups = getVisibleModelGroups(props.model, props.usableGroup)
  const [selectedGroup, setSelectedGroup] = useState('')
  if ((!prices || Object.keys(prices).length === 0) && !referencePricing) {
    return null
  }
  const fallbackGroup =
    [...groups].sort(
      (a, b) => (props.groupRatio[a] ?? 1) - (props.groupRatio[b] ?? 1)
    )[0] ?? ''
  const group = groups.includes(selectedGroup) ? selectedGroup : fallbackGroup
  const hiddenResolution = getHiddenResolution(props, group, 'image')
  const ratio = group ? (props.groupRatio[group] ?? 1) : 1
  const retailMultiplier = props.showRechargePrice ? props.priceRate : 1
  return (
    <section className='space-y-3'>
      <SectionTitle>
        {t('Image {{parameter}} prices', {
          parameter: pricingParameterLabel,
        })}
      </SectionTitle>
      <p className='text-muted-foreground text-xs'>
        {t(
          'The {{parameter}} value determines the image price. Ratio only controls the aspect ratio and does not affect pricing.',
          { parameter: pricingParameterLabel }
        )}
      </p>
      {groups.length > 0 && (
        <label className='flex items-center gap-2 text-sm'>
          <span>{t('Pricing group')}</span>
          <select
            className='bg-background border-input rounded-md border px-2 py-1'
            value={group}
            onChange={(event) => setSelectedGroup(event.target.value)}
          >
            {groups.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <span className='text-muted-foreground font-mono text-xs'>
            {ratio}x
          </span>
        </label>
      )}
      {prices && Object.keys(prices).length > 0 && (
        <div className='grid gap-2 sm:grid-cols-2 lg:grid-cols-5'>
          {Object.entries(prices)
            .filter(([resolution]) => resolution !== hiddenResolution)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([resolution, price]) => (
              <div
                key={resolution}
                className='bg-muted/20 rounded-lg border p-3'
              >
                <div className='text-muted-foreground text-xs'>
                  {pricingParameterLabel}: {resolution}
                </div>
                <div className='mt-1 space-y-0.5 font-mono text-sm'>
                  {ratio < 1 && (
                    <div className='text-muted-foreground text-xs'>
                      <span>{t('Official original price')}: </span>
                      <s>{formatCurrencyFromUSD(price * retailMultiplier)}</s>
                    </div>
                  )}
                  <div className='font-semibold'>
                    {ratio < 1 && (
                      <span className='mr-1 font-sans text-xs font-normal text-muted-foreground'>
                        {t('Discounted price')}:
                      </span>
                    )}
                    {formatCurrencyFromUSD(price * ratio * retailMultiplier)} /{' '}
                    {t('Image')}
                  </div>
                </div>
              </div>
            ))}
        </div>
      )}
      {referencePricing && (
        <div className='bg-muted/20 grid gap-3 rounded-lg border p-3 sm:grid-cols-2'>
          <div>
            <div className='text-muted-foreground text-xs'>
              {t('Reference image price per image')}
            </div>
            <div className='mt-1 space-y-0.5 font-mono text-sm'>
              {ratio < 1 && (
                <div className='text-muted-foreground text-xs'>
                  <span>{t('Official original price')}: </span>
                  <s>
                    {formatCurrencyFromUSD(
                      referencePricing.unit_price * retailMultiplier
                    )}
                  </s>
                </div>
              )}
              <div className='font-semibold'>
                {ratio < 1 && (
                  <span className='mr-1 font-sans text-xs font-normal text-muted-foreground'>
                    {t('Discounted price')}:
                  </span>
                )}
                {formatCurrencyFromUSD(
                  referencePricing.unit_price * ratio * retailMultiplier
                )}{' '}
                / {t('Image')}
              </div>
            </div>
          </div>
          <div>
            <div className='text-muted-foreground text-xs'>
              {t('Free reference images per request')}
            </div>
            <div className='mt-1 font-mono text-sm font-semibold'>
              {referencePricing.free_count}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function DoubaoVideoPricingSection(props: {
  model: PricingModel
  groupRatio: Record<string, number>
  usableGroup: PricingUsableGroups
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice: boolean
  selectedPricingGroup?: string
  showGroupSelector?: boolean
}) {
  const { t } = useTranslation()
  const tiers = props.model.doubao_video_output_pricing ?? []
  const groups = useMemo(
    () => getVisibleModelGroups(props.model, props.usableGroup),
    [props.model, props.usableGroup]
  )
  const [selectedGroup, setSelectedGroup] = useState('')
  const defaultGroup = useMemo(
    () =>
      [...groups].sort(
        (a, b) => (props.groupRatio[a] ?? 1) - (props.groupRatio[b] ?? 1)
      )[0] ?? '',
    [groups, props.groupRatio]
  )
  const requestedGroup = props.selectedPricingGroup ?? selectedGroup
  const activeGroup = groups.includes(requestedGroup)
    ? requestedGroup
    : defaultGroup
  const activeGroupRatio = activeGroup
    ? (props.groupRatio[activeGroup] ?? 1)
    : 1
  const groupDescription = props.usableGroup[activeGroup]?.desc?.trim()
  const hasSmartGroupAccess =
    props.usableGroup[activeGroup]?.smart_group_assigned
  const hiddenResolution = getHiddenResolution(props, activeGroup, 'doubao_video')
  const visibleTiers = hiddenResolution
    ? tiers.filter((tier) => tier.resolution !== hiddenResolution)
    : tiers
  const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'
  const savingsPercent = Math.round((1 - activeGroupRatio) * 10000) / 100
  const baseTier =
    tiers.find((tier) => tier.without_video_ratio === 1) ?? tiers[0]

  if (!baseTier) return null

  const baseResolutions = tiers
    .filter(
      (tier) =>
        tier.without_video_ratio === baseTier.without_video_ratio &&
        tier.with_video_ratio === baseTier.with_video_ratio
    )
    .map((tier) => tier.resolution)
    .join(' / ')

  const formatOutputPrice = (resolutionRatio: number, groupRatio: number) =>
    formatDoubaoOutputPrice(
      props.model,
      props.tokenUnit,
      groupRatio,
      resolutionRatio,
      props.showRechargePrice,
      props.priceRate,
      props.usdExchangeRate
    )

  return (
    <section className='space-y-3'>
      <div className='bg-muted/15 rounded-lg border px-3 py-2.5'>
        <div className='flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1'>
          <span className='text-xs font-medium'>
            {t('Official original price')}
          </span>
          <span className='text-muted-foreground text-[11px]'>
            {baseResolutions} · {t('Output price')} / {tokenUnitLabel}{' '}
            {t('tokens')}
          </span>
        </div>
        <div className='mt-1.5 flex flex-wrap gap-x-6 gap-y-1 text-xs'>
          <span className='text-muted-foreground'>
            {t('Without reference video')}{' '}
            <span className='text-foreground font-mono font-semibold tabular-nums'>
              {formatOutputPrice(baseTier.without_video_ratio, 1)}
            </span>
          </span>
          <span className='text-muted-foreground'>
            {t('With reference video')}{' '}
            <span className='text-foreground font-mono font-semibold tabular-nums'>
              {formatOutputPrice(baseTier.with_video_ratio, 1)}
            </span>
          </span>
        </div>
        <p className='text-muted-foreground mt-1 text-[11px]'>
          {t(
            'Base pricing before the group multiplier. Prices below include the selected group multiplier.'
          )}
        </p>
      </div>
      {props.showGroupSelector !== false && (
        <div className='flex flex-wrap items-center gap-x-3 gap-y-2'>
          <div className='min-w-0 flex-1'>
            <div className='flex flex-wrap items-center gap-2'>
              <span className='text-muted-foreground text-xs'>
                {t('Pricing group')}
              </span>
              <select
                aria-label={t('Pricing group')}
                aria-describedby={
                  groupDescription || !hasSmartGroupAccess
                    ? 'doubao-pricing-group-description'
                    : undefined
                }
                value={activeGroup}
                disabled={groups.length === 0}
                onChange={(event) => setSelectedGroup(event.target.value)}
                className='bg-background border-input h-8 max-w-full min-w-0 rounded-md border px-2 text-xs sm:max-w-[320px]'
              >
                {groups.length === 0 && (
                  <option value=''>{t('Base Price')}</option>
                )}
                {groups.map((group) => (
                  <option key={group} value={group}>
                    {group}
                    {props.usableGroup[group]?.desc
                      ? ` — ${props.usableGroup[group].desc}`
                      : ''}
                  </option>
                ))}
              </select>
              <span className='text-muted-foreground font-mono text-xs'>
                {activeGroupRatio}x
              </span>
              {hasSmartGroupAccess && <SmartGroupAssignmentBadge />}
            </div>
            {(groupDescription || !hasSmartGroupAccess) && (
              <p
                id='doubao-pricing-group-description'
                className='text-muted-foreground mt-1 text-xs leading-relaxed'
              >
                {groupDescription || t('No group description')}
              </p>
            )}
          </div>
          {savingsPercent > 0 && (
            <span className='shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'>
              {t('Save {{percent}}%', { percent: savingsPercent })}
            </span>
          )}
        </div>
      )}
      <div className='overflow-x-auto rounded-lg border'>
        <table className='w-full min-w-[420px] text-sm'>
          <thead className='bg-muted/30'>
            <tr>
              <th className='text-muted-foreground px-3 py-2 text-left text-[10px] font-medium tracking-wider uppercase'>
                {t('Resolution')}
              </th>
              <th className='text-muted-foreground px-3 py-2 text-right text-[10px] font-medium tracking-wider uppercase'>
                {t('Without reference video')}
              </th>
              <th className='text-muted-foreground px-3 py-2 text-right text-[10px] font-medium tracking-wider uppercase'>
                {t('With reference video')}
              </th>
            </tr>
          </thead>
          <tbody className='divide-y'>
            {visibleTiers.map((tier) => (
              <tr key={tier.resolution}>
                <td className='px-3 py-2.5 font-medium'>{tier.resolution}</td>
                <td className='px-3 py-2 text-right font-mono tabular-nums'>
                  {tier.without_video_configured ? (
                    <>
                      {activeGroupRatio !== 1 && (
                        <div className='text-muted-foreground text-[11px]'>
                          <span className='sr-only'>
                            {t('Official original price')}{' '}
                          </span>
                          <s>{formatOutputPrice(tier.without_video_ratio, 1)}</s>
                        </div>
                      )}
                      <span className='font-semibold'>
                        {formatOutputPrice(
                          tier.without_video_ratio,
                          activeGroupRatio
                        )}
                      </span>
                    </>
                  ) : (
                    <span className='text-muted-foreground'>—</span>
                  )}
                </td>
                <td className='px-3 py-2 text-right font-mono tabular-nums'>
                  {tier.with_video_configured ? (
                    <>
                      {activeGroupRatio !== 1 && (
                        <div className='text-muted-foreground text-[11px]'>
                          <span className='sr-only'>
                            {t('Official original price')}{' '}
                          </span>
                          <s>{formatOutputPrice(tier.with_video_ratio, 1)}</s>
                        </div>
                      )}
                      <span className='font-semibold'>
                        {formatOutputPrice(tier.with_video_ratio, activeGroupRatio)}
                      </span>
                    </>
                  ) : (
                    <span className='text-muted-foreground'>—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className='text-muted-foreground text-[11px]'>
        {t('Prices shown per')} {tokenUnitLabel} {t('tokens')}
      </p>
    </section>
  )
}

function HappyWanPricingSection(props: {
  model: PricingModel
  groupRatio: Record<string, number>
  usableGroup: Record<
    string,
    { desc: string; ratio: number; smart_group_assigned?: boolean }
  >
  usdExchangeRate: number
  priceRate: number
  showRechargePrice: boolean
  selectedPricingGroup?: string
  showGroupSelector?: boolean
}) {
  const { t } = useTranslation()
  const groups = useMemo(
    () => getVisibleModelGroups(props.model, props.usableGroup),
    [props.model, props.usableGroup]
  )
  const [selectedGroup, setSelectedGroup] = useState('')
  const fallbackGroup =
    [...groups].sort(
      (a, b) => (props.groupRatio[a] ?? 1) - (props.groupRatio[b] ?? 1)
    )[0] ?? ''
  const requestedGroup = props.selectedPricingGroup ?? selectedGroup
  const group = groups.includes(requestedGroup) ? requestedGroup : fallbackGroup
  const ratio = group ? (props.groupRatio[group] ?? 1) : 1
  const prices = props.model.happywan_pricing?.resolutions ?? {}
  const hiddenResolution = getHiddenResolution(props, group, 'happywan')
  const format = (cnyPerSecond: number) => {
    const retailMultiplier = props.showRechargePrice ? props.priceRate : 1
    const usd =
      (cnyPerSecond * ratio * retailMultiplier) /
      Math.max(props.usdExchangeRate, 0.000001)
    return `${formatCurrencyFromUSD(usd, { digitsLarge: 4, digitsSmall: 6, abbreviate: false })} / ${t('second')}`
  }

  return (
    <section className='space-y-3'>
      {props.showGroupSelector !== false && (
        <div className='flex flex-wrap items-center gap-2'>
          <span className='text-sm font-medium'>{t('Pricing group')}</span>
          {groups.map((name) => (
            <Button
              key={name}
              size='sm'
              variant={group === name ? 'default' : 'outline'}
              onClick={() => setSelectedGroup(name)}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
      <p className='text-muted-foreground text-xs'>
        {t(
          'HappyWan input and output video prices are billed by actual seconds. The configured source price is CNY per second; selected group multiplier is included.'
        )}
      </p>
      <div className='overflow-x-auto rounded-lg border'>
        <table className='w-full text-sm'>
          <thead>
            <tr className='bg-muted/40 text-left'>
              <th className='p-2'>{t('Resolution')}</th>
              <th className='p-2'>{t('Reference video input / second')}</th>
              <th className='p-2'>{t('Generated video / second')}</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(prices)
              .filter(([resolution]) => resolution !== hiddenResolution)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([resolution, price]) => (
                <tr key={resolution} className='border-t'>
                  <td className='p-2'>{resolution}</td>
                  <td className='p-2 font-mono'>{format(price.input_price)}</td>
                  <td className='p-2 font-mono'>
                    {format(price.output_price)}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function SeedAudioPricingSection(props: {
  model: PricingModel
  groupRatio: Record<string, number>
  usableGroup: Record<
    string,
    { desc: string; ratio: number; smart_group_assigned?: boolean }
  >
  usdExchangeRate: number
  priceRate: number
  showRechargePrice: boolean
}) {
  const { t } = useTranslation()
  const groups = useMemo(() => {
    const visible = getVisibleModelGroups(props.model, props.usableGroup)
    const typedGroups = visible.filter(
      (name) => (props.model.group_channel_types?.[name] ?? []).length > 0
    )
    return typedGroups.length > 0
      ? visible.filter((name) =>
          (props.model.group_channel_types?.[name] ?? []).includes(61)
        )
      : visible
  }, [props.model, props.usableGroup])
  const [selectedGroup, setSelectedGroup] = useState('')
  const fallbackGroup =
    [...groups].sort(
      (a, b) => (props.groupRatio[a] ?? 1) - (props.groupRatio[b] ?? 1)
    )[0] ?? ''
  const group = groups.includes(selectedGroup) ? selectedGroup : fallbackGroup
  const ratio = group ? (props.groupRatio[group] ?? 1) : 1
  const prices = props.model.seedaudio_pricing
  const multiplier =
    ((props.showRechargePrice ? props.priceRate : 1) * ratio) /
    Math.max(props.usdExchangeRate, 0.000001)
  const rows = [
    [t('Audio generation'), prices?.audio_generation],
    [t('Audio separation'), prices?.audio_separation],
    [t('Reference video audio'), prices?.video_reference],
    [t('Video dubbing'), prices?.video_dubbing],
  ] as const
  return (
    <section className='space-y-3'>
      <label className='flex max-w-sm items-center gap-3 text-sm'>
        <span className='shrink-0 font-medium'>{t('Pricing group')}</span>
        <select
          value={group}
          onChange={(event) => setSelectedGroup(event.target.value)}
          className='bg-background border-input h-9 min-w-0 flex-1 rounded-md border px-2'
        >
          {groups.map((name) => (
            <option key={name} value={name}>
              {props.usableGroup[name]?.desc || name}
            </option>
          ))}
        </select>
        <span className='text-muted-foreground text-xs'>{ratio}x</span>
      </label>
      {group && props.usableGroup[group]?.desc && (
        <p className='text-muted-foreground text-xs'>
          {props.usableGroup[group].desc}
        </p>
      )}
      <p className='text-muted-foreground text-xs'>
        {t(
          'SeedAudio charges by returned usage.duration_ms. Prices below include the selected group multiplier.'
        )}
      </p>
      <div className='overflow-x-auto rounded-md border'>
        <table className='w-full text-sm'>
          <thead>
            <tr className='bg-muted/40 text-left'>
              <th className='p-2'>{t('Task type')}</th>
              <th className='p-2'>{t('Price per minute')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, price]) => (
              <tr key={name} className='border-t'>
                <td className='p-2'>{name}</td>
                <td className='p-2 font-mono'>
                  {formatCurrencyFromUSD((price ?? 0) * multiplier, {
                    digitsLarge: 4,
                    digitsSmall: 6,
                    abbreviate: false,
                  })}{' '}
                  / {t('minute')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function VideoProtocolPricingSection(props: {
  model: PricingModel
  groupRatio: Record<string, number>
  usableGroup: PricingUsableGroups
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice: boolean
}) {
  const { t } = useTranslation()
  const groups = useMemo(
    () => getVisibleModelGroups(props.model, props.usableGroup),
    [props.model, props.usableGroup]
  )
  const [selectedGroup, setSelectedGroup] = useState('')
  const fallbackGroup =
    [...groups].sort(
      (a, b) => (props.groupRatio[a] ?? 1) - (props.groupRatio[b] ?? 1)
    )[0] ?? ''
  const activeGroup = groups.includes(selectedGroup)
    ? selectedGroup
    : fallbackGroup
  const activeTypes = props.model.group_channel_types?.[activeGroup] ?? []
  const isHappyWanGroup = activeTypes.includes(60)
  const isDoubaoGroup = activeTypes.includes(45) || activeTypes.includes(54)
  const hasDoubaoPrices =
    (props.model.doubao_video_output_pricing?.length ?? 0) > 0
  const showHappyWan =
    isHappyWanGroup ||
    (!activeTypes.length &&
      Boolean(props.model.happywan_pricing) &&
      !hasDoubaoPrices)
  const showDoubao =
    isDoubaoGroup ||
    (!activeTypes.length && !props.model.happywan_pricing && hasDoubaoPrices)
  const groupDescription = props.usableGroup[activeGroup]?.desc

  return (
    <section className='space-y-4'>
      <div className='flex flex-wrap items-center gap-3'>
        <label className='text-sm font-medium' htmlFor='video-pricing-group'>
          {t('Pricing group')}
        </label>
        <select
          id='video-pricing-group'
          aria-label={t('Pricing group')}
          value={activeGroup}
          disabled={groups.length === 0}
          onChange={(event) => setSelectedGroup(event.target.value)}
          className='bg-background border-input h-9 max-w-full min-w-0 rounded-md border px-2 text-sm'
        >
          {groups.map((group) => (
            <option key={group} value={group}>
              {group}
            </option>
          ))}
        </select>
        {activeGroup && (
          <span className='text-muted-foreground text-xs'>
            {props.groupRatio[activeGroup] ?? 1}x
          </span>
        )}
      </div>
      {groupDescription && (
        <p className='text-muted-foreground -mt-3 text-xs'>
          {groupDescription}
        </p>
      )}
      <div className='bg-muted/20 rounded-md border px-3 py-2 text-xs'>
        <div className='font-medium'>
          {showHappyWan
            ? t('HappyWan compatible API · second-based billing')
            : t('Doubao video API · token-based billing')}
        </div>
        <div className='text-muted-foreground mt-1 font-mono break-all'>
          {showHappyWan
            ? 'POST /api/v1/services/aigc/video-generation/video-synthesis · GET /api/v1/tasks/{task_id}'
            : 'POST /api/v3/contents/generations/tasks · GET /api/v3/contents/generations/tasks/{task_id}'}
        </div>
      </div>
      {showHappyWan && props.model.happywan_pricing && (
        <HappyWanPricingSection
          model={props.model}
          groupRatio={props.groupRatio}
          usableGroup={props.usableGroup}
          usdExchangeRate={props.usdExchangeRate}
          priceRate={props.priceRate}
          showRechargePrice={props.showRechargePrice}
          selectedPricingGroup={activeGroup}
          showGroupSelector={false}
        />
      )}
      {!showHappyWan && showDoubao && hasDoubaoPrices && (
        <DoubaoVideoPricingSection
          model={props.model}
          groupRatio={props.groupRatio}
          usableGroup={props.usableGroup}
          priceRate={props.priceRate}
          usdExchangeRate={props.usdExchangeRate}
          tokenUnit={props.tokenUnit}
          showRechargePrice={props.showRechargePrice}
          selectedPricingGroup={activeGroup}
          showGroupSelector={false}
        />
      )}
      {!(showHappyWan && props.model.happywan_pricing) &&
        !(showDoubao && hasDoubaoPrices) && (
          <p className='text-muted-foreground text-sm'>
            {t('Pricing is not configured for this group.')}
          </p>
        )}
    </section>
  )
}

// ----------------------------------------------------------------------------
// Auto group chain (used inside group pricing section)
// ----------------------------------------------------------------------------

function AutoGroupChain(props: { model: PricingModel; autoGroups: string[] }) {
  const { t } = useTranslation()
  const modelEnableGroups = Array.isArray(props.model.enable_groups)
    ? props.model.enable_groups
    : []
  const autoChain = props.autoGroups.filter((g) =>
    modelEnableGroups.includes(g)
  )

  if (autoChain.length === 0) return null

  return (
    <div className='text-muted-foreground mb-3 flex flex-wrap items-center gap-1 text-xs'>
      <span className='font-medium'>{t('Auto Group Chain')}</span>
      <span className='text-muted-foreground/40'>→</span>
      {autoChain.map((g, idx) => (
        <span key={g} className='flex items-center gap-1'>
          <GroupBadge group={g} size='sm' />
          {idx < autoChain.length - 1 && (
            <span className='text-muted-foreground/40'>→</span>
          )}
        </span>
      ))}
    </div>
  )
}

type DynamicPriceOptions = Parameters<typeof getDynamicPriceEntries>[1]
type DynamicPricingTier = ReturnType<typeof getDynamicPricingTiers>[number]
type DynamicFormattedPricesByTier = Map<DynamicPricingTier, Map<string, string>>

function getDynamicPriceFields(
  tiers: DynamicPricingTier[],
  options: DynamicPriceOptions
) {
  return [
    ...new Map(
      tiers
        .flatMap((tier) => getDynamicPriceEntries(tier, options))
        .map((entry) => [entry.field, entry])
    ).values(),
  ]
}

function getDynamicFormattedPricesByTier(
  tiers: DynamicPricingTier[],
  options: DynamicPriceOptions
): DynamicFormattedPricesByTier {
  return new Map(
    tiers.map((tier) => [
      tier,
      new Map(
        getDynamicPriceEntries(tier, options).map((entry) => [
          entry.field,
          entry.formatted,
        ])
      ),
    ])
  )
}

// ----------------------------------------------------------------------------
// Group pricing table
// ----------------------------------------------------------------------------

function GroupPricingSection(props: {
  model: PricingModel
  groupRatio: Record<string, number>
  usableGroup: Record<string, { desc: string; ratio: number }>
  autoGroups: string[]
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice?: boolean
}) {
  const { t } = useTranslation()
  const showRechargePrice = props.showRechargePrice ?? false

  const availableGroups = useMemo(
    () => getAvailableGroups(props.model, props.usableGroup || {}),
    [props.model, props.usableGroup]
  )

  const isTokenBased = isTokenBasedModel(props.model)
  const tokenUnitLabel = props.tokenUnit === 'K' ? '1K' : '1M'

  const extraPriceTypes = useMemo(() => {
    const types: { label: string; type: PriceType }[] = []
    if (props.model.cache_ratio != null) {
      types.push({ label: t('Cache'), type: 'cache' })
    }
    if (props.model.create_cache_ratio != null) {
      types.push({ label: t('Cache Write'), type: 'create_cache' })
    }
    if (props.model.image_ratio != null) {
      types.push({ label: t('Image'), type: 'image' })
    }
    if (props.model.audio_ratio != null) {
      types.push({ label: t('Audio In'), type: 'audio_input' })
    }
    if (
      props.model.audio_ratio != null &&
      props.model.audio_completion_ratio != null
    ) {
      types.push({ label: t('Audio Out'), type: 'audio_output' })
    }
    return types
  }, [props.model, t])

  if (availableGroups.length === 0) {
    return (
      <section>
        <SectionTitle>{t('Pricing by Group')}</SectionTitle>
        <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
        <p className='text-muted-foreground text-sm'>
          {t(
            'This model is not available in any group, or no group pricing information is configured.'
          )}
        </p>
      </section>
    )
  }

  const thClass =
    'text-muted-foreground py-2 text-[10px] font-medium tracking-wider uppercase'

  if (isDynamicPricingModel(props.model)) {
    const dynamicTiers = getDynamicPricingTiers(props.model)

    if (dynamicTiers.length === 0) {
      return (
        <section>
          <SectionTitle>{t('Pricing by Group')}</SectionTitle>
          <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
          <div className='rounded-lg border border-amber-200/70 bg-amber-50/70 p-3 dark:border-amber-500/20 dark:bg-amber-500/10'>
            <div className='text-sm font-medium text-amber-800 dark:text-amber-200'>
              {t('Special billing expression')}
            </div>
            <p className='text-muted-foreground mt-1 text-xs'>
              {t(
                'Group prices cannot be expanded because this expression is not a standard tiered pricing expression.'
              )}
            </p>
            <div className='mt-3'>
              <div className='text-muted-foreground mb-1 text-[10px] font-medium tracking-wider uppercase'>
                {t('Raw expression')}
              </div>
              <code className='text-muted-foreground bg-background/80 block max-h-28 overflow-auto rounded-md border px-2 py-1.5 font-mono text-xs break-all'>
                {props.model.billing_expr}
              </code>
            </div>
          </div>
        </section>
      )
    }

    const priceFields = getDynamicPriceFields(dynamicTiers, {
      tokenUnit: props.tokenUnit,
      showRechargePrice,
      priceRate: props.priceRate,
      usdExchangeRate: props.usdExchangeRate,
      groupRatioMultiplier: 1,
    })
    const formattedPricesByGroup = new Map(
      availableGroups.map((group) => {
        const ratio = props.groupRatio[group] || 1
        return [
          group,
          getDynamicFormattedPricesByTier(dynamicTiers, {
            tokenUnit: props.tokenUnit,
            showRechargePrice,
            priceRate: props.priceRate,
            usdExchangeRate: props.usdExchangeRate,
            groupRatioMultiplier: ratio,
          }),
        ] as const
      })
    )

    return (
      <section>
        <SectionTitle>{t('Pricing by Group')}</SectionTitle>
        <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
        <div className='space-y-3'>
          {availableGroups.map((group) => {
            const ratio = props.groupRatio[group] || 1
            const formattedPricesByTier =
              formattedPricesByGroup.get(group) ??
              new Map<DynamicPricingTier, Map<string, string>>()

            return (
              <div key={group} className='overflow-hidden rounded-lg border'>
                <div className='bg-muted/20 flex items-center justify-between gap-3 border-b px-3 py-2'>
                  <GroupBadge group={group} size='sm' />
                  <span className='text-muted-foreground font-mono text-xs'>
                    {ratio}x
                  </span>
                </div>
                <StaticDataTable
                  className='rounded-none border-0'
                  tableClassName='text-sm'
                  headerRowClassName='hover:bg-transparent'
                  data={dynamicTiers}
                  getRowKey={(tier, tierIndex) =>
                    `${group}-${tier.label || tierIndex}`
                  }
                  columns={[
                    {
                      id: 'tier',
                      header: t('Tier'),
                      className: thClass,
                      cellClassName: 'text-muted-foreground py-2.5',
                      cell: (tier) => tier.label || t('Default'),
                    },
                    ...priceFields.map((fieldEntry) => ({
                      id: fieldEntry.field,
                      header: t(fieldEntry.shortLabel),
                      className: `${thClass} text-right`,
                      cellClassName: 'py-2.5 text-right font-mono',
                      cell: (tier: (typeof dynamicTiers)[number]) =>
                        formattedPricesByTier
                          .get(tier)
                          ?.get(fieldEntry.field) ?? '-',
                    })),
                  ]}
                />
              </div>
            )
          })}
          <p className='text-muted-foreground/40 mt-1.5 text-[10px]'>
            {t('Prices shown per')} {tokenUnitLabel} tokens
          </p>
        </div>
      </section>
    )
  }

  const renderGroupPrice = (group: string, type: PriceType) =>
    formatGroupPrice(
      props.model,
      group,
      type,
      props.tokenUnit,
      showRechargePrice,
      props.priceRate,
      props.usdExchangeRate,
      props.groupRatio
    )
  const renderFixedGroupPrice = (group: string) =>
    formatFixedPrice(
      props.model,
      group,
      showRechargePrice,
      props.priceRate,
      props.usdExchangeRate,
      props.groupRatio
    )

  return (
    <section>
      <SectionTitle>{t('Pricing by Group')}</SectionTitle>
      <AutoGroupChain model={props.model} autoGroups={props.autoGroups} />
      <StaticDataTable
        className='-mx-4 rounded-none border-0 sm:mx-0'
        tableClassName='text-sm'
        headerRowClassName='hover:bg-transparent'
        data={availableGroups}
        getRowKey={(group) => group}
        columns={[
          {
            id: 'group',
            header: t('Group'),
            className: thClass,
            cellClassName: 'py-2.5',
            cell: (group) => <GroupBadge group={group} size='sm' />,
          },
          {
            id: 'ratio',
            header: t('Ratio'),
            className: thClass,
            cellClassName: 'text-muted-foreground py-2.5 font-mono',
            cell: (group) => `${props.groupRatio[group] || 1}x`,
          },
          ...(isTokenBased
            ? [
                {
                  id: 'input',
                  header: t('Input'),
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right font-mono',
                  cell: (group: string) => renderGroupPrice(group, 'input'),
                },
                {
                  id: 'output',
                  header: t('Output'),
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right font-mono',
                  cell: (group: string) => renderGroupPrice(group, 'output'),
                },
                ...extraPriceTypes.map((ep) => ({
                  id: ep.type,
                  header: ep.label,
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right font-mono',
                  cell: (group: string) => renderGroupPrice(group, ep.type),
                })),
              ]
            : [
                {
                  id: 'price',
                  header: t('Price'),
                  className: `${thClass} text-right`,
                  cellClassName: 'py-2.5 text-right font-mono',
                  cell: renderFixedGroupPrice,
                },
              ]),
        ]}
      />
      <div className='-mx-4 sm:mx-0'>
        {isTokenBased && (
          <p className='text-muted-foreground/40 mt-1.5 px-4 text-[10px] sm:px-0'>
            {t('Prices shown per')} {tokenUnitLabel} tokens
          </p>
        )}
      </div>
    </section>
  )
}

const TAB_VALUES = ['overview', 'performance', 'api'] as const
type TabValue = (typeof TAB_VALUES)[number]

const TAB_META: Record<
  TabValue,
  { icon: React.ComponentType<{ className?: string }>; labelKey: string }
> = {
  overview: { icon: Info, labelKey: 'Overview' },
  performance: { icon: HeartPulse, labelKey: 'Performance' },
  api: { icon: Code2, labelKey: 'API' },
}

export interface ModelDetailsContentProps {
  model: PricingModel
  groupRatio: Record<string, number>
  usableGroup: PricingUsableGroups
  endpointMap: Record<string, { path?: string; method?: string }>
  autoGroups: string[]
  priceRate: number
  usdExchangeRate: number
  tokenUnit: TokenUnit
  showRechargePrice?: boolean
}

export function ModelDetailsContent(props: ModelDetailsContentProps) {
  const { t } = useTranslation()
  const isAdmin = useIsAdmin()
  const showRechargePrice = props.showRechargePrice ?? false

  const isDynamic =
    props.model.billing_mode === 'tiered_expr' &&
    Boolean(props.model.billing_expr)
  const hasImageResolutionPricing = Boolean(
    props.model.image_resolution_pricing &&
    Object.keys(props.model.image_resolution_pricing).length > 0
  )
  const renderLegacyPricing = (model: PricingModel) => {
    if (hasImageResolutionPricing) {
      return <ImageResolutionPricingSection {...props} model={model} />
    }
    if (model.seedaudio_pricing) {
      return (
        <SeedAudioPricingSection
          model={model}
          groupRatio={props.groupRatio}
          usableGroup={props.usableGroup}
          usdExchangeRate={props.usdExchangeRate}
          priceRate={props.priceRate}
          showRechargePrice={showRechargePrice}
        />
      )
    }
    if (
      model.happywan_pricing ||
      (model.doubao_video_output_pricing?.length ?? 0) > 0
    ) {
      return (
        <VideoProtocolPricingSection
          model={model}
          groupRatio={props.groupRatio}
          usableGroup={props.usableGroup}
          priceRate={props.priceRate}
          usdExchangeRate={props.usdExchangeRate}
          tokenUnit={props.tokenUnit}
          showRechargePrice={showRechargePrice}
        />
      )
    }
    return (
      <PriceSection
        model={model}
        priceRate={props.priceRate}
        usdExchangeRate={props.usdExchangeRate}
        tokenUnit={props.tokenUnit}
        showRechargePrice={showRechargePrice}
      />
    )
  }
  const hasOpenAIVideoPricing =
    Object.keys(props.model.openai_video_resolution_pricing ?? {}).length > 0
  const renderBasePricing = () => {
    if (hasOpenAIVideoPricing) {
      return (
        <OpenAIVideoPricingSection
          {...props}
          renderLegacy={renderLegacyPricing}
        />
      )
    }
    return renderLegacyPricing(props.model)
  }

  return (
    <div className='@container/details space-y-4'>
      <ModelHeader model={props.model} />

      <Tabs defaultValue='overview' className='gap-4'>
        <TabsList className='bg-muted/60 grid w-full grid-cols-3 gap-1 rounded-lg p-1 group-data-horizontal/tabs:h-auto'>
          {TAB_VALUES.map((value) => {
            const Icon = TAB_META[value].icon
            return (
              <TabsTrigger
                key={value}
                value={value}
                className='h-8 min-w-0 gap-1.5 rounded-md px-3 text-xs sm:text-sm'
              >
                <Icon className='size-3.5' />
                <span className='truncate'>{t(TAB_META[value].labelKey)}</span>
              </TabsTrigger>
            )
          })}
        </TabsList>

        <TabsContent value='overview' className='space-y-6 outline-none'>
          <OverviewSummaryGrid model={props.model} />

          <section className='bg-card/60 space-y-5 rounded-xl border p-4 shadow-sm'>
            <SectionTitle>{t('Pricing')}</SectionTitle>
            {renderBasePricing()}
            {!hasOpenAIVideoPricing &&
              !hasImageResolutionPricing &&
              isDynamic && (
                <DynamicPricingBreakdown
                  billingExpr={props.model.billing_expr}
                />
              )}
            {!hasOpenAIVideoPricing &&
              !hasImageResolutionPricing &&
              !props.model.seedaudio_pricing &&
              !props.model.happywan_pricing &&
              (props.model.doubao_video_output_pricing?.length ?? 0) === 0 && (
                <GroupPricingSection
                  model={props.model}
                  groupRatio={props.groupRatio}
                  usableGroup={props.usableGroup}
                  autoGroups={props.autoGroups}
                  priceRate={props.priceRate}
                  usdExchangeRate={props.usdExchangeRate}
                  tokenUnit={props.tokenUnit}
                  showRechargePrice={showRechargePrice}
                />
              )}
          </section>

          <ModelBackendDetailsSection
            model={props.model}
            showAdminGroups={isAdmin}
          />
        </TabsContent>

        <TabsContent value='performance' className='outline-none'>
          <ModelDetailsPerformance
            model={props.model}
            usableGroup={props.usableGroup}
          />
        </TabsContent>

        <TabsContent value='api' className='outline-none'>
          <ModelDetailsApi
            model={props.model}
            endpointMap={props.endpointMap}
            usableGroup={props.usableGroup}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ----------------------------------------------------------------------------
// Drawer & page wrappers
// ----------------------------------------------------------------------------

export interface ModelDetailsDrawerProps extends ModelDetailsContentProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ModelDetailsDrawer(props: ModelDetailsDrawerProps) {
  const { t } = useTranslation()
  const { open, onOpenChange, ...contentProps } = props

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side='right'
        className={sideDrawerContentClassName(
          'sm:max-w-2xl lg:max-w-3xl xl:max-w-4xl 2xl:max-w-5xl'
        )}
      >
        <SheetHeader className='sr-only'>
          <SheetTitle>{props.model.model_name}</SheetTitle>
          <SheetDescription>{t('Model details')}</SheetDescription>
        </SheetHeader>
        <div className='flex-1 overflow-y-auto px-4 pt-11 pb-5 sm:px-6 sm:pt-12 sm:pb-6'>
          <ModelDetailsContent {...contentProps} />
        </div>
      </SheetContent>
    </Sheet>
  )
}

export function ModelDetails() {
  const { t } = useTranslation()
  const { modelId } = useParams({ from: '/pricing/$modelId/' })
  const search = useSearch({ from: '/pricing/$modelId/' })
  const navigate = useNavigate()

  const {
    models,
    groupRatio,
    usableGroup,
    endpointMap,
    autoGroups,
    isLoading,
    priceRate,
    usdExchangeRate,
  } = usePricingData()

  const tokenUnit: TokenUnit =
    search.tokenUnit === 'K' ? 'K' : DEFAULT_TOKEN_UNIT

  const model = useMemo(() => {
    if (!models || !modelId) return null
    return models.find((m) => m.model_name === modelId) || null
  }, [models, modelId])

  const handleBack = () => {
    navigate({ to: '/pricing', search })
  }

  if (isLoading) {
    return (
      <PublicLayout>
        <div className='mx-auto max-w-5xl px-4 sm:px-6'>
          <Skeleton className='mb-4 h-5 w-16' />
          <div className='space-y-2'>
            <Skeleton className='h-7 w-64' />
            <Skeleton className='h-4 w-40' />
            <Skeleton className='h-4 w-full max-w-md' />
          </div>
          <div className='mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4'>
            {['context', 'output', 'release', 'knowledge'].map((key) => (
              <Skeleton key={key} className='h-16 w-full' />
            ))}
          </div>
          <div className='mt-6 space-y-3'>
            {['pricing', 'groups', 'capabilities', 'provider'].map((key) => (
              <Skeleton key={key} className='h-24 w-full' />
            ))}
          </div>
        </div>
      </PublicLayout>
    )
  }

  if (!model) {
    return (
      <PublicLayout>
        <div className='mx-auto max-w-2xl px-4 text-center sm:px-6'>
          <h2 className='mb-1 text-base font-semibold'>
            {t('Model not found')}
          </h2>
          <p className='text-muted-foreground mb-4 text-sm'>
            {t("The model you're looking for doesn't exist.")}
          </p>
          <Button onClick={handleBack} variant='outline' size='sm'>
            {t('Back to Models')}
          </Button>
        </div>
      </PublicLayout>
    )
  }

  return (
    <PublicLayout>
      <div className='mx-auto max-w-5xl px-4 sm:px-6'>
        <Button
          variant='ghost'
          size='sm'
          onClick={handleBack}
          className='text-muted-foreground hover:text-foreground mb-4 h-auto gap-1 px-0 py-1 text-xs'
        >
          <ArrowLeft className='size-3.5' />
          {t('Back')}
        </Button>

        <ModelDetailsContent
          model={model}
          groupRatio={groupRatio || {}}
          usableGroup={usableGroup || {}}
          autoGroups={autoGroups || []}
          priceRate={priceRate ?? 1}
          usdExchangeRate={usdExchangeRate ?? 1}
          tokenUnit={tokenUnit}
          showRechargePrice={false}
          endpointMap={
            (endpointMap as Record<
              string,
              { path?: string; method?: string }
            >) || {}
          }
        />
      </div>
    </PublicLayout>
  )
}
