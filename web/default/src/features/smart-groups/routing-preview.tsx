import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'

type Decision = {
  group: string
  steps: {
    parameter: string
    match: 'value' | 'default' | 'present' | 'absent'
    value?: string
  }[]
}

function PreviewDecision(props: { title: string; decision: Decision }) {
  const { t } = useTranslation()
  const labels = {
    default: t('Other values or missing'),
    present: t('Has a value'),
    absent: t('Has no value'),
  }
  return (
    <div className='min-w-0 space-y-1 rounded-md border p-3 text-sm'>
      <p className='font-medium'>{props.title}</p>
      <ol className='text-muted-foreground list-decimal space-y-1 ps-5 text-xs'>
        {props.decision.steps.map((step, index) => (
          // The same parameter may be evaluated at multiple steps in one trace.
          // oxlint-disable-next-line react/no-array-index-key
          <li key={`${index}-${step.parameter}`} className='break-words'>
            <code>{step.parameter}</code>
            {' → '}
            {step.match === 'value'
              ? t('Matched {{value}}', { value: step.value })
              : labels[step.match]}
          </li>
        ))}
      </ol>
      <p className='break-words'>
        {t('Final pricing group')} <strong>{props.decision.group}</strong>
      </p>
    </div>
  )
}

export function RoutingPreview(props: {
  name: string
  config: string
  savedName?: string
  disabled?: boolean
}) {
  const { t } = useTranslation()
  const [body, setBody] = useState('')
  const [protocol, setProtocol] = useState('json')
  const preview = useMutation({
    mutationFn: async (request: {
      body: string
      config: string
      protocol: string
      name: string
      savedName?: string
    }) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(request.body)
      } catch {
        throw new Error(t('Enter a valid JSON request body.'))
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error(t('Enter a valid JSON request body.'))
      }
      const config = JSON.parse(request.config) as Record<string, unknown>
      const response = await api.post<{
        success: boolean
        message?: string
        data: { draft: Decision; saved?: Decision }
      }>(
        '/api/group/smart/preview',
        {
          name: request.name,
          group: config[request.name],
          body: parsed,
          protocol: request.protocol,
          saved_name: request.savedName,
        },
        { skipBusinessError: true }
      )
      if (!response.data.success) {
        throw new Error(t(response.data.message || 'Unable to preview routing'))
      }
      return response.data.data
    },
  })
  const isCurrent =
    preview.variables?.config === props.config &&
    preview.variables.body === body &&
    preview.variables.protocol === protocol &&
    preview.variables.name === props.name &&
    preview.variables.savedName === props.savedName
  return (
    <details className='space-y-3 rounded-md border p-3'>
      <summary className='cursor-pointer text-sm font-medium'>
        {t('Preview request routing')}
      </summary>
      <p className='text-muted-foreground text-xs'>
        {t(
          'Paste a JSON request body to see the routing path and pricing group. The preview does not send a generation request.'
        )}
      </p>
      <label className='grid w-fit gap-1 text-xs'>
        <span>{t('Request format')}</span>
        <select
          className='border-input bg-background h-8 rounded-md border px-2 text-sm'
          value={protocol}
          onChange={(event) => setProtocol(event.target.value)}
        >
          <option value='json'>{t('Standard JSON')}</option>
          <option value='doubao'>{t('Doubao video tasks')}</option>
        </select>
      </label>
      <label className='grid gap-1 text-xs'>
        <span>{t('JSON request body')}</span>
        <Textarea
          className='min-h-28 font-mono'
          spellCheck={false}
          placeholder='{"model":"doubao-seedance-2-6-flash-261215","resolution":"720p"}'
          value={body}
          onChange={(event) => setBody(event.target.value)}
        />
      </label>
      <Button
        type='button'
        size='sm'
        variant='secondary'
        disabled={props.disabled || !body.trim() || preview.isPending}
        onClick={() =>
          preview.mutate({
            body,
            protocol,
            name: props.name,
            config: props.config,
            savedName: props.savedName,
          })
        }
      >
        {preview.isPending ? t('Testing routing...') : t('Test routing')}
      </Button>
      {props.disabled && (
        <p className='text-muted-foreground text-xs'>
          {t('Complete the routing settings to run a preview.')}
        </p>
      )}
      {isCurrent && preview.error && (
        <p className='text-destructive text-xs' role='alert'>
          {preview.error.message}
        </p>
      )}
      {isCurrent && preview.data && (
        <div className='grid gap-2 md:grid-cols-2' aria-live='polite'>
          {preview.data.saved && (
            <PreviewDecision
              title={t('Saved routing')}
              decision={preview.data.saved}
            />
          )}
          <PreviewDecision
            title={t('Draft routing')}
            decision={preview.data.draft}
          />
        </div>
      )}
    </details>
  )
}
