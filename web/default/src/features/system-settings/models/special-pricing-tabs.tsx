/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
*/
import { Plus, Save, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useSystemConfigStore } from '@/stores/system-config-store'

import { useUpdateOption } from '../hooks/use-update-option'
import {
  HappyWanPricingFields,
  parseHappyWanPricing,
} from './happywan-pricing-fields'
import {
  SeedAudioPricingFields,
} from './seedaudio-pricing-fields'
import { parseSeedAudioPricing } from './seedaudio-pricing-utils'
import { usePricingSymbol } from './use-pricing-symbol'

type Props = {
  HappyWanPricing: string
  SeedAudioPricing: string
  ImageResolutionPricing: string
}
function SaveButton(props: {
  onClick: () => void
  pending: boolean
  disabled?: boolean
}) {
  const { t } = useTranslation()
  return (
    <div className='flex justify-end'>
      <Button
        type='button'
        size='sm'
        onClick={props.onClick}
        disabled={props.pending || props.disabled}
      >
        <Save data-icon='inline-start' />
        {props.pending ? t('Saving...') : t('Save model prices')}
      </Button>
    </div>
  )
}

export function VideoModelPricingTab({ HappyWanPricing: happyWanRaw }: Props) {
  const { t } = useTranslation()
  const update = useUpdateOption()
  const [raw, setRaw] = useState(happyWanRaw || '{}')
  useEffect(() => setRaw(happyWanRaw || '{}'), [happyWanRaw])
  const prices = parseHappyWanPricing(raw)
  const save = () => update.mutate({ key: 'HappyWanPricing', value: raw })
  return (
    <div className='space-y-5 rounded-lg border p-4'>
      <h3 className='text-sm font-semibold'>
        {t('HappyWan second-based prices')}
      </h3>
      {(['happywan', 'happywan-prime'] as const).map((modelName) => (
        <HappyWanPricingFields
          key={modelName}
          modelName={modelName}
          value={prices[modelName]}
          onChange={(value) => {
            const next = { ...prices, [modelName]: value }
            setRaw(JSON.stringify(next, null, 2))
          }}
        />
      ))}
      <SaveButton onClick={save} pending={update.isPending} />
    </div>
  )
}

export function AudioModelPricingTab({
  SeedAudioPricing: seedAudioRaw,
}: Props) {
  const { t } = useTranslation()
  const update = useUpdateOption()
  const [raw, setRaw] = useState(seedAudioRaw || '{}')
  useEffect(() => setRaw(seedAudioRaw || '{}'), [seedAudioRaw])
  const settings = parseSeedAudioPricing(raw)
  const save = () => update.mutate({ key: 'SeedAudioPricing', value: raw })
  return (
    <div className='space-y-5 rounded-lg border p-4'>
      <h3 className='text-sm font-semibold'>
        {t('SeedAudio per-minute prices (CNY)')}
      </h3>
      <SeedAudioPricingFields
        settings={settings}
        onChange={() => {}}
        onSettingsChange={(value) => setRaw(JSON.stringify(value, null, 2))}
      />
      <SaveButton onClick={save} pending={update.isPending} />
    </div>
  )
}

export function ImageModelPricingTab(props: Props) {
  return (
    <ResolutionPricingEditor
      value={props.ImageResolutionPricing}
      video={false}
    />
  )
}

export function OpenAIVideoPricingTab(props: { value: string }) {
  return <ResolutionPricingEditor value={props.value} video />
}

function ResolutionPricingEditor(props: { value: string; video: boolean }) {
  const imageRaw = props.value
  const currency = useSystemConfigStore((state) => state.config.currency)
  let exchangeRate = 1
  if (props.video && currency.quotaDisplayType === 'CNY') {
    exchangeRate = currency.usdExchangeRate || 1
  }
  if (props.video && currency.quotaDisplayType === 'CUSTOM') {
    exchangeRate = currency.customCurrencyExchangeRate || 1
  }
  const { t } = useTranslation()
  const update = useUpdateOption()
  const currencySymbol = usePricingSymbol()
  const [newModel, setNewModel] = useState('')
  const [models, setModels] = useState<Record<string, Record<string, string>>>(
    {}
  )
  const [parameters, setParameters] = useState<Record<string, 'resolution' | 'size'>>({})
  const [newTiers, setNewTiers] = useState<Record<string, string>>({})
  useEffect(() => {
    try {
      const parsed: unknown = JSON.parse(imageRaw || '{}')
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        setModels(
          Object.fromEntries(
            Object.entries(
            parsed as Record<string, Record<string, number> | { parameter?: string; prices?: Record<string, number> }>
          ).map(([name, entry]) => {
              const structured = 'prices' in entry && entry.prices
              const prices = structured ? entry.prices : entry
              return [name,
              Object.fromEntries(
                Object.entries(prices || {}).map(([tier, price]) => [
                  props.video ? tier.toLowerCase() : tier,
                  props.video
                    ? String(Number((price * exchangeRate).toFixed(10)))
                    : String(price),
                ])
              )] as const
            })
          )
        )
        setParameters(
          Object.fromEntries(
            Object.entries(parsed as Record<string, { parameter?: string }>).map(([name, entry]) => [
              name,
              entry && typeof entry === 'object' && entry.parameter === 'size' ? 'size' : 'resolution',
            ])
          ) as Record<string, 'resolution' | 'size'>
        )
      }
    } catch {
    setModels({})
    setParameters({})
    }
  }, [imageRaw, exchangeRate, props.video])
  const updateModel = (name: string, prices: Record<string, string>) =>
    setModels((current) => ({ ...current, [name]: prices }))
  const hasIncompletePrices = Object.values(models).some(
    (prices) =>
      Object.keys(prices).length === 0 ||
      Object.values(prices).some(
        (value) =>
          value.trim() === '' ||
          !Number.isFinite(Number(value)) ||
          Number(value) < 0
      )
  )
  const save = () => {
    const numericModels = Object.fromEntries(
      Object.entries(models).map(([name, prices]) => [
        name,
        props.video ? Object.fromEntries(
          Object.entries(prices)
            .filter(([, value]) => value.trim() !== '')
            .map(([tier, value]) => [tier, Number(value) / exchangeRate])
        ) : { parameter: parameters[name] ?? 'resolution', prices: Object.fromEntries(
          Object.entries(prices)
            .filter(([, value]) => value.trim() !== '')
            .map(([tier, value]) => [tier, Number(value) / exchangeRate])
        ) },
      ])
    )
    update.mutate({
      key: props.video
        ? 'OpenAIVideoResolutionPricing'
        : 'ImageResolutionPricing',
      value: JSON.stringify(numericModels, null, 2),
    })
  }
  return (
    <div className='space-y-5 rounded-lg border p-4'>
      <div>
        <h3 className='text-sm font-semibold'>
          {props.video
            ? t('OpenAI video model prices')
            : t('Image model tier prices')}
        </h3>
        <p className='text-muted-foreground mt-1 text-sm'>
          {props.video
            ? t(
                'Set a price per output second for each resolution. Applies only to POST /v1/videos and overrides ordinary model prices. Resolution and duration (or seconds) are required.'
              )
            : t(
                'Choose resolution or size as the pricing parameter, then set a price per image for each tier. Ratio is passed through and does not affect pricing.'
              )}
        </p>
      </div>
      <div className='flex max-w-xl gap-2'>
        <Input
          value={newModel}
          placeholder={t('Model name')}
          onChange={(e) => setNewModel(e.target.value)}
        />
        <Button
          type='button'
          variant='outline'
          onClick={() => {
            const name = newModel.trim()
            if (!name || models[name]) {
              return
            }
            updateModel(name, {})
            if (!props.video) setParameters((current) => ({ ...current, [name]: 'resolution' }))
            setNewModel('')
          }}
        >
          {t('Add model')}
        </Button>
      </div>
      {Object.entries(models).map(([modelName, prices]) => (
        <div key={modelName} className='space-y-3 border-t pt-4'>
          <div className='flex items-center justify-between'>
            <span className='text-sm font-medium break-all'>{modelName}</span>
            <Button
              type='button'
              size='sm'
              variant='ghost'
              className='text-destructive'
              onClick={() => {
                const next = { ...models }
                delete next[modelName]
                setModels(next)
                if (!props.video) setParameters((current) => { const nextParameters = { ...current }; delete nextParameters[modelName]; return nextParameters })
                setNewTiers((current) => {
                  const nextTiers = { ...current }
                  delete nextTiers[modelName]
                  return nextTiers
                })
              }}
            >
              <Trash2 className='mr-1 size-4' />
              {t('Delete')}
            </Button>
          </div>
          {!props.video && (
            <label className='flex items-center gap-2 text-sm'>
              <span>{t('Pricing parameter')}</span>
              <select
                className='bg-background border-input rounded-md border px-2 py-1'
                value={parameters[modelName] ?? 'resolution'}
                onChange={(event) => setParameters((current) => ({ ...current, [modelName]: event.target.value as 'resolution' | 'size' }))}
              >
                <option value='resolution'>resolution</option>
                <option value='size'>size</option>
              </select>
            </label>
          )}
          <div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-4'>
            {Object.entries(prices).map(([tier, price]) => (
              <label key={tier} className='space-y-1 text-sm'>
                <span className='flex items-center justify-between gap-2'>
                  <span>
                    {tier} · {currencySymbol}/
                    {props.video ? t('second') : t('Image')}
                  </span>
                  <button
                    type='button'
                    className='text-muted-foreground hover:text-destructive'
                    aria-label={t('Remove pricing tier {{resolution}}', {
                      resolution: tier,
                    })}
                    onClick={() => {
                      const next = { ...prices }
                      delete next[tier]
                      updateModel(modelName, next)
                    }}
                  >
                    <Trash2 className='size-3.5' />
                  </button>
                </span>
                <Input
                  inputMode='decimal'
                  step='0.001'
                  value={price}
                  placeholder='0.000'
                  onChange={(e) => {
                    const value = e.target.value
                    if (
                      value !== '' &&
                      !(
                        /^\d*(\.\d{0,3})?$/
                      ).test(value)
                    ) {
                      return
                    }
                    const next = { ...prices }
                    if (value === '' && !props.video) {
                      delete next[tier]
                    } else {
                      next[tier] = value
                    }
                    updateModel(modelName, next)
                  }}
                />
              </label>
            ))}
          </div>
          <div className='flex max-w-xl gap-2'>
            <Input
              value={newTiers[modelName] ?? ''}
              placeholder={
                props.video
                  ? t('Resolution, e.g. 480p or 1080p')
                  : t('Pricing tier, e.g. 1K, 1.5K or 2K')
              }
              onChange={(event) =>
                setNewTiers((current) => ({
                  ...current,
                  [modelName]: event.target.value,
                }))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  const tier = props.video
                    ? (newTiers[modelName] ?? '').trim().toLowerCase()
                    : (newTiers[modelName] ?? '').trim().toUpperCase()
                  if (
                    !/^[A-Z0-9][A-Z0-9._-]{0,31}$/i.test(tier) ||
                    prices[tier] !== undefined
                  ) {
                    return
                  }
                  updateModel(modelName, { ...prices, [tier]: '' })
                  setNewTiers((current) => ({ ...current, [modelName]: '' }))
                }
              }}
            />
            <Button
              type='button'
              variant='outline'
              onClick={() => {
                const tier = props.video
                  ? (newTiers[modelName] ?? '').trim().toLowerCase()
                  : (newTiers[modelName] ?? '').trim().toUpperCase()
                if (
                  !/^[A-Z0-9][A-Z0-9._-]{0,31}$/i.test(tier) ||
                  prices[tier] !== undefined
                ) {
                  return
                }
                updateModel(modelName, { ...prices, [tier]: '' })
                setNewTiers((current) => ({ ...current, [modelName]: '' }))
              }}
            >
              <Plus data-icon='inline-start' />
              {t('Add resolution')}
            </Button>
          </div>
        </div>
      ))}
      {hasIncompletePrices && (
        <p className='text-destructive text-sm'>
          {t('Enter a price for every resolution before saving.')}
        </p>
      )}
      <SaveButton
        onClick={save}
        pending={update.isPending}
        disabled={hasIncompletePrices}
      />
    </div>
  )
}
