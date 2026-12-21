import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'

export type SeedAudioPricing = {
  audio_generation: number
  audio_separation: number
  video_reference: number
  video_dubbing: number
}

export type SeedAudioPricingSettings = {
  pre_consume_seconds: number
  models: Record<string, SeedAudioPricing>
}

const emptyPrice: SeedAudioPricing = {
  audio_generation: 0,
  audio_separation: 0,
  video_reference: 0,
  video_dubbing: 0,
}

export function parseSeedAudioPricing(raw: string): SeedAudioPricingSettings {
  const defaultModels = {
    'doubao-seed-audio-1-5-261128': {
      audio_generation: 1,
      audio_separation: 0.35,
      video_reference: 6,
      video_dubbing: 4,
    },
  }
  try {
    const value = JSON.parse(raw || '{}') as Partial<SeedAudioPricingSettings>
    return {
      pre_consume_seconds: value.pre_consume_seconds || 60,
      models: value.models ?? defaultModels,
    }
  } catch {
    return { pre_consume_seconds: 60, models: defaultModels }
  }
}

export function SeedAudioPricingFields(props: {
  modelName?: string
  value?: SeedAudioPricing
  settings?: SeedAudioPricingSettings
  onChange: (value: SeedAudioPricing) => void
  onSettingsChange?: (value: SeedAudioPricingSettings) => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<Record<string, string>>({})
  if (props.modelName && !props.modelName.toLowerCase().includes('seed-audio')) return null
  const value = props.value || emptyPrice
  const fields: { key: keyof SeedAudioPricing; label: string }[] = [
    { key: 'audio_generation', label: 'Audio generation (CNY/min)' },
    { key: 'audio_separation', label: 'Audio separation (CNY/min)' },
    { key: 'video_reference', label: 'Reference video audio (CNY/min)' },
    { key: 'video_dubbing', label: 'Video dubbing (CNY/min)' },
  ]
  if (!props.modelName && props.settings && props.onSettingsChange) {
    const settings = props.settings
    return <div className='space-y-3'>
      <p className='text-muted-foreground text-sm'>{t('SeedAudio uses these CNY-per-minute prices. Successful usage is billed from usage.duration_ms and multiplied by the request group ratio; generic model pricing mode and model ratio do not apply. Set a positive price for every task type you use.')}</p>
      <SeedAudioSettingsEditor settings={settings} onChange={props.onSettingsChange} />
    </div>
  }
  return (
    <div className='space-y-3'>
      <p className='text-muted-foreground text-sm'>{t('SeedAudio uses these CNY-per-minute prices. Successful usage is billed from usage.duration_ms and multiplied by the request group ratio; generic model pricing mode and model ratio do not apply. Set a positive price for every task type you use.')}</p>
      {props.modelName && <p className='text-muted-foreground text-xs'>{t('SeedAudio pre-consumption is configured globally under System Settings > Billing > Model Pricing. The default is 60 seconds.')}</p>}
      {props.settings && props.onSettingsChange && (
        <label className='grid max-w-xs grid-cols-2 items-center gap-2 text-sm'>
          <span>{t('Pre-consume seconds')}</span>
          <Input type='number' min='1' step='1' value={props.settings.pre_consume_seconds} onChange={(e) => props.onSettingsChange?.({ ...props.settings!, pre_consume_seconds: Number(e.target.value) || 1 })} />
        </label>
      )}
      <div className='grid gap-2 sm:grid-cols-2'>
        {fields.map(({ key, label }) => {
          const id = `${props.modelName || 'global'}:${key}`
          return <label key={key} className='space-y-1 text-sm'>
            <span>{t(label)}</span>
            <Input inputMode='decimal' step='0.001' value={draft[id] ?? (value[key] || '')} placeholder='0.000' onChange={(e) => {
              const raw = e.target.value
              if (raw !== '' && !/^\d*(\.\d{0,3})?$/.test(raw)) return
              setDraft((current) => ({ ...current, [id]: raw }))
              props.onChange({ ...value, [key]: Number(raw) || 0 })
            }} onBlur={() => setDraft((current) => { const next = { ...current }; delete next[id]; return next })} />
          </label>
        })}
      </div>
    </div>
  )
}

function SeedAudioSettingsEditor(props: { settings: SeedAudioPricingSettings; onChange: (value: SeedAudioPricingSettings) => void }) {
  const { t } = useTranslation()
  const [newModel, setNewModel] = useState('')
  const models = Object.entries(props.settings.models)
  return <div className='space-y-4'>
    <p className='text-muted-foreground text-sm'>{t('A request reserves this many seconds at the selected task rate; successful usage is settled from usage.duration_ms, with any difference refunded or charged.')}</p>
    <label className='grid max-w-xs grid-cols-2 items-center gap-2 text-sm'>
      <span>{t('Pre-consume seconds')}</span>
      <Input type='number' min='1' step='1' value={props.settings.pre_consume_seconds} onChange={(e) => props.onChange({ ...props.settings, pre_consume_seconds: Number(e.target.value) || 1 })} />
    </label>
    <div className='flex max-w-md gap-2'>
      <Input value={newModel} placeholder='doubao-seed-audio-1-5-261128' onChange={(e) => setNewModel(e.target.value)} />
      <button type='button' className='rounded border px-3 text-sm' onClick={() => {
        const name = newModel.trim()
        if (!name || props.settings.models[name]) return
        props.onChange({ ...props.settings, models: { ...props.settings.models, [name]: emptyPrice } })
        setNewModel('')
      }}>{t('Add model')}</button>
    </div>
    {models.map(([modelName, value]) => <div key={modelName} className='space-y-2 border-t pt-3'>
      <div className='flex items-center justify-between text-sm font-medium'>
        <span className='break-all'>{modelName}</span>
        <button type='button' className='text-destructive text-xs' onClick={() => { const next = { ...props.settings.models }; delete next[modelName]; props.onChange({ ...props.settings, models: next }) }}>{t('Delete')}</button>
      </div>
      <SeedAudioPricingFields modelName={modelName} value={value} onChange={(price) => props.onChange({ ...props.settings, models: { ...props.settings.models, [modelName]: price } })} />
    </div>)}
  </div>
}
