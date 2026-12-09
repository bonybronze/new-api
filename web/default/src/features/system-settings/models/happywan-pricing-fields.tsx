import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'

export type HappyWanResolutionPrice = {
  input_price: number
  output_price: number
}

export type HappyWanPricing = {
  resolutions: Record<string, HappyWanResolutionPrice>
}

const resolutions = ['480P', '720P', '1080P'] as const

export function parseHappyWanPricing(
  raw: string
): Record<string, HappyWanPricing> {
  try {
    const parsed: unknown = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, HappyWanPricing>)
      : {}
  } catch {
    return {}
  }
}

export function HappyWanPricingFields(props: {
  modelName: string
  value?: HappyWanPricing
  onChange: (value: HappyWanPricing) => void
}) {
  const { t } = useTranslation()
  const [draftValues, setDraftValues] = useState<Record<string, string>>({})
  if (props.modelName !== 'happywan' && props.modelName !== 'happywan-prime') {
    return null
  }

  const isPrime = props.modelName === 'happywan-prime'
  const resolutionsValue = props.value?.resolutions ?? {}
  const update = (
    resolution: string,
    side: 'input_price' | 'output_price',
    raw: string
  ) => {
    if (raw !== '' && !/^\d+(\.\d*)?$|^\.\d+$/.test(raw)) return
    const amount = raw === '' ? 0 : Number(raw)
    const previous = resolutionsValue[resolution] ?? {
      input_price: 0,
      output_price: 0,
    }
    const next = { ...previous, [side]: amount }
    if (!isPrime) next.input_price = next.output_price = amount
    props.onChange({ resolutions: { ...resolutionsValue, [resolution]: next } })
  }

  return (
    <div className='space-y-3'>
      <p className='text-muted-foreground text-sm'>
        {t(
          'HappyWan billing prices per second. These rates apply only to the new HappyWan channel.'
        )}
      </p>
      <div className='grid grid-cols-[80px_1fr_1fr] items-center gap-2 text-xs font-medium'>
        <span>{t('Resolution')}</span>
        <span>
          {isPrime
            ? t('Reference video input / second')
            : t('Input and output / second')}
        </span>
        <span>{isPrime ? t('Generated video / second') : t('Price')}</span>
      </div>
      {resolutions.map((resolution) => {
        const price = resolutionsValue[resolution] ?? {
          input_price: 0,
          output_price: 0,
        }
        const inputKey = `${props.modelName}:${resolution}:input_price`
        const outputKey = `${props.modelName}:${resolution}:output_price`
        const handlePriceChange = (
          key: string,
          side: 'input_price' | 'output_price',
          raw: string
        ) => {
          setDraftValues((current) => ({ ...current, [key]: raw }))
          update(resolution, side, raw)
        }
        const clearDraft = (key: string) => {
          setDraftValues((current) => {
            const next = { ...current }
            delete next[key]
            return next
          })
        }
        return (
          <div
            className='grid grid-cols-[80px_1fr_1fr] items-center gap-2'
            key={resolution}
          >
            <span className='text-sm'>{resolution}</span>
            <Input
              aria-label={`${resolution} ${t('input price per second')}`}
              inputMode='decimal'
              value={draftValues[inputKey] ?? (price.input_price || '')}
              placeholder='0.3'
              onChange={(event) =>
                handlePriceChange(inputKey, 'input_price', event.target.value)
              }
              onBlur={() => clearDraft(inputKey)}
            />
            <Input
              aria-label={`${resolution} ${t('output price per second')}`}
              inputMode='decimal'
              value={draftValues[outputKey] ?? (price.output_price || '')}
              placeholder='0.3'
              onChange={(event) =>
                handlePriceChange(outputKey, 'output_price', event.target.value)
              }
              onBlur={() => clearDraft(outputKey)}
              disabled={!isPrime}
            />
          </div>
        )
      })}
      <p className='text-muted-foreground text-xs'>
        {t(
          'Task pre-consumption reserves 20 seconds of generated video. Successful tasks settle using returned input and output durations, then apply the request group multiplier.'
        )}
      </p>
    </div>
  )
}
