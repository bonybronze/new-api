/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published by
the Free Software Foundation, either version 3 of the License, or
(at your option) any later version.
*/
import { Save } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import { useUpdateOption } from '../hooks/use-update-option'
import {
  HappyWanPricingFields,
  parseHappyWanPricing,
} from './happywan-pricing-fields'
import {
  parseSeedAudioPricing,
  SeedAudioPricingFields,
} from './seedaudio-pricing-fields'

type Props = {
  HappyWanPricing: string
  SeedAudioPricing: string
  ImageResolutionPricing: string
}
const tiers = ['1K', '2K', '3K', '4K', '8K'] as const

function SaveButton(props: { onClick: () => void; pending: boolean }) {
  const { t } = useTranslation()
  return (
    <div className='flex justify-end'>
      <Button
        type='button'
        size='sm'
        onClick={props.onClick}
        disabled={props.pending}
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

export function ImageModelPricingTab({
  ImageResolutionPricing: imageRaw,
}: Props) {
  const { t } = useTranslation()
  const update = useUpdateOption()
  const [raw, setRaw] = useState(imageRaw || '{}')
  const [newModel, setNewModel] = useState('')
  useEffect(() => setRaw(imageRaw || '{}'), [imageRaw])
  let models: Record<string, Record<string, number>> = {}
  try {
    const parsed: unknown = JSON.parse(raw || '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      models = parsed as typeof models
    }
  } catch {
    /* keep the editable value; the server validates on save */
  }
  const setModelPrices = (name: string, prices: Record<string, number>) =>
    setRaw(JSON.stringify({ ...models, [name]: prices }, null, 2))
  const save = () =>
    update.mutate({ key: 'ImageResolutionPricing', value: raw })
  return (
    <div className='space-y-5 rounded-lg border p-4'>
      <div>
        <h3 className='text-sm font-semibold'>
          {t('Image model resolution prices')}
        </h3>
        <p className='text-muted-foreground mt-1 text-sm'>
          {t(
            'Configure a per-image price for each resolution tier. These models require resolution; size is rejected.'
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
            setModelPrices(name, {})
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
                setRaw(JSON.stringify(next, null, 2))
              }}
            >
              {t('Delete')}
            </Button>
          </div>
          <div className='grid gap-3 sm:grid-cols-2 lg:grid-cols-5'>
            {tiers.map((tier) => (
              <label key={tier} className='space-y-1 text-sm'>
                <span>
                  {tier} {t('USD per image')}
                </span>
                <Input
                  inputMode='decimal'
                  value={prices[tier] ?? ''}
                  placeholder='0.04'
                  onChange={(e) => {
                    const value = e.target.value
                    if (value !== '' && !/^\d+(\.\d*)?$|^\.\d+$/.test(value)) {
                      return
                    }
                    const next = { ...prices }
                    if (value === '') {
                      delete next[tier]
                    } else {
                      next[tier] = Number(value)
                    }
                    setModelPrices(modelName, next)
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      ))}
      <SaveButton onClick={save} pending={update.isPending} />
    </div>
  )
}
