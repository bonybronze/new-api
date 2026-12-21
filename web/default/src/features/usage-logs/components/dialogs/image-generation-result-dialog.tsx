import { useQuery } from '@tanstack/react-query'
import { Check, Copy, ExternalLink, Image as ImageIcon, Music2 } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from '@/hooks/use-user-display-translation'

import { Dialog } from '@/components/dialog'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { formatTimestampToDate } from '@/lib/user-display-format'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'

type ImageGenerationResult = {
  id: number
  result_type?: 'image' | 'audio' | string
  request_id?: string
  endpoint?: string
  model_name?: string
  channel_id?: number
  status: string
  http_status?: number
  result_count?: number
  response_summary?: string
  upstream_response?: string
  error_code?: string
  error_message?: string
  base64_filtered?: boolean
  filtered_fields?: string
  created_at?: number
}

function parseJson(value: string | undefined): Record<string, unknown> | null {
  if (!value) return null
  try {
    const parsed = JSON.parse(value)
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

function getMediaItems(value: string | undefined): Array<Record<string, unknown>> {
  const payload = parseJson(value)
  if (Array.isArray(payload?.data)) {
    return payload.data.filter(
        (item): item is Record<string, unknown> =>
          !!item && typeof item === 'object'
      )
  }
  if (payload && (typeof payload.url === 'string' || typeof payload.audio_url === 'string')) {
    return [payload]
  }
  return []
}

function getMediaURL(item: Record<string, unknown>): string {
  if (typeof item.url === 'string') return item.url
  if (typeof item.audio_url === 'string') return item.audio_url
  return ''
}

export function ImageGenerationResultDialog({
  resultId,
  resultType,
  open,
  onOpenChange,
}: {
  resultId: number | undefined
  resultType?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const { copiedText, copyToClipboard } = useCopyToClipboard({ notify: false })
  const query = useQuery({
    queryKey: ['image-generation-result', resultId],
    enabled: open && !!resultId,
    queryFn: async () => {
      const response = await api.get<{ success: boolean; data: ImageGenerationResult }>(
        `/api/log/image-generation-results/${resultId}`
      )
      return response.data.data
    },
  })
  const result = query.data
  const isAudio = (result?.result_type ?? resultType) === 'audio'
  const items = useMemo(
    () => getMediaItems(result?.response_summary),
    [result?.response_summary]
  )
  const filteredFields = useMemo(() => {
    if (!result?.filtered_fields) return []
    try {
      const parsed = JSON.parse(result.filtered_fields)
      return Array.isArray(parsed) ? parsed.map(String) : []
    } catch {
      return []
    }
  }, [result?.filtered_fields])

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        <span className='flex items-center gap-2'>
          {isAudio ? <Music2 className='size-4' /> : <ImageIcon className='size-4' />}
          {isAudio ? t('Audio generation result') : t('Image generation result')}
          {result && (
            <StatusBadge
              label={result.status === 'success' ? t('Success') : t('Failed')}
              variant={result.status === 'success' ? 'success' : 'red'}
              size='sm'
              copyable={false}
            />
          )}
        </span>
      }
      description={t(isAudio ? 'View the sanitized response for this synchronous audio request' : 'View the sanitized response for this synchronous image request')}
      contentClassName='sm:max-w-3xl'
    >
      {query.isLoading && <p className='text-muted-foreground p-4 text-sm'>{t('Loading...')}</p>}
      {query.isError && <p className='text-destructive p-4 text-sm'>{t('Failed to load image generation result')}</p>}
      {result && (
        <div className='space-y-4'>
          <div className='grid gap-2 rounded-md border p-3 text-sm sm:grid-cols-2'>
            <div><span className='text-muted-foreground'>{t('Endpoint')}: </span><code>{result.endpoint || '-'}</code></div>
            <div><span className='text-muted-foreground'>{t('HTTP Status')}: </span>{result.http_status || '-'}</div>
            <div><span className='text-muted-foreground'>{t('Model')}: </span>{result.model_name || '-'}</div>
            <div><span className='text-muted-foreground'>{t('Result count')}: </span>{result.result_count ?? 0}</div>
            <div><span className='text-muted-foreground'>{t('Created at')}: </span>{result.created_at ? formatTimestampToDate(result.created_at) : '-'}</div>
            <div className='flex items-center gap-1'><span className='text-muted-foreground'>{t('Request ID')}: </span><code className='truncate'>{result.request_id || '-'}</code>{result.request_id && <Button variant='ghost' size='icon' className='size-6' onClick={() => copyToClipboard(result.request_id || '')}>{copiedText === result.request_id ? <Check className='size-3' /> : <Copy className='size-3' />}</Button>}</div>
          </div>

          {result.error_message && (
            <section className='space-y-2 rounded-md border border-red-200 bg-red-50/60 p-3 dark:border-red-900 dark:bg-red-950/20'>
              <h3 className='font-medium text-red-700 dark:text-red-300'>{t('Error details')}</h3>
              {result.error_code && <p className='font-mono text-xs'>{result.error_code}</p>}
              <p className='break-words text-sm'>{result.error_message}</p>
            </section>
          )}

          {items.length > 0 && (
            <section className='space-y-2'>
              <h3 className='font-medium'>{t(isAudio ? 'Generated audio' : 'Generated images')}</h3>
              <div className='space-y-2'>
                {items.map((item, index) => {
                  const url = getMediaURL(item)
                  const revisedPrompt = typeof item.revised_prompt === 'string' ? item.revised_prompt : ''
                  return (
                    <div key={url || revisedPrompt || `image-${index}`} className='rounded-md border p-3 text-sm'>
                      <div className='flex items-center justify-between gap-2'>
                        <span className='text-muted-foreground'>{t(isAudio ? 'Audio' : 'Image')} #{index + 1}</span>
                        {url && <Button variant='outline' size='sm' render={<a href={url} target='_blank' rel='noreferrer' />}><ExternalLink className='mr-1 size-3' />{t(isAudio ? 'Open audio' : 'Open image')}</Button>}
                      </div>
                      {url && <code className='mt-2 block break-all text-xs'>{url}</code>}
                      {revisedPrompt && <p className='text-muted-foreground mt-2 break-words text-xs'>{revisedPrompt}</p>}
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          {result.base64_filtered && (
            <section className='rounded-md border border-amber-200 bg-amber-50/60 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/20'>
              <p>{t(isAudio ? 'Base64 media data was filtered and was not saved to the database.' : 'Base64 image data was filtered and was not saved to the database.')}</p>
              {filteredFields.length > 0 && <code className='mt-1 block break-all text-xs'>{filteredFields.join(', ')}</code>}
            </section>
          )}

          {result.response_summary && (
            <section className='space-y-2'>
              <h3 className='font-medium'>{t('Sanitized response')}</h3>
              <pre className='bg-muted/30 max-h-64 overflow-auto rounded-md border p-3 text-xs whitespace-pre-wrap'>{result.response_summary}</pre>
            </section>
          )}
          {result.upstream_response && result.upstream_response !== result.response_summary && (
            <details className='rounded-md border p-3'>
              <summary className='cursor-pointer text-sm font-medium'>{t('Sanitized upstream response')}</summary>
              <pre className='bg-muted/30 mt-2 max-h-64 overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap'>{result.upstream_response}</pre>
            </details>
          )}
        </div>
      )}
    </Dialog>
  )
}
