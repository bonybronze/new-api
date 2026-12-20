import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { SectionPageLayout } from '@/components/layout'
import { Button } from '@/components/ui/button'
import { SmartGroupsEditor } from '@/features/system-settings/models/smart-groups-editor'
import { api } from '@/lib/api'
import { useAuthStore } from '@/stores/auth-store'

type SmartGroupSettingsResponse = {
  success: boolean
  data?: {
    smart_groups: string
    pricing_groups: string[]
  }
  message?: string
}

export function SmartGroupsPage() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState<string | null>(null)
  const [isInvalid, setIsInvalid] = useState(true)
  const [isUpdatingUsers, setIsUpdatingUsers] = useState(false)
  const isRoot = useAuthStore((state) => state.auth.user?.role === 100)
  const settings = useQuery({
    queryKey: ['smart-group-settings'],
    queryFn: async () =>
      (await api.get<SmartGroupSettingsResponse>('/api/group/smart/settings'))
        .data,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  useEffect(() => {
    const raw = settings.data?.data?.smart_groups
    if (raw !== undefined) {
      setDraft((current) => current ?? raw)
    }
  }, [settings.data?.data?.smart_groups])

  const save = useMutation({
    mutationFn: async (request: { value: string; expected: string }) =>
      (
        await api.put<SmartGroupSettingsResponse>(
          '/api/group/smart/settings',
          {
            value: request.value,
            expected_value: request.expected,
            allow_deletions: isRoot,
          },
          { skipBusinessError: true }
        )
      ).data,
    onSuccess: async (response, request) => {
      if (!response.success) {
        toast.error(t(response.message || 'Failed to update setting'))
        return
      }
      toast.success(t('Smart groups saved successfully'))
      queryClient.setQueryData<SmartGroupSettingsResponse>(
        ['smart-group-settings'],
        (current) =>
          current?.data
            ? {
                ...current,
                data: { ...current.data, smart_groups: request.value },
              }
            : current
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['system-options'] }),
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['user-groups'] }),
      ])
    },
    onError: (error: Error) => {
      toast.error(t(error.message || 'Failed to update setting'))
    },
  })

  const value = draft ?? settings.data?.data?.smart_groups ?? '{}'
  const groupNames = settings.data?.data?.pricing_groups ?? []

  let content
  if (settings.isLoading) {
    content = (
      <div className='text-muted-foreground flex min-h-40 items-center justify-center text-sm'>
        {t('Loading settings...')}
      </div>
    )
  } else if (settings.isError) {
    content = (
      <div className='text-destructive flex min-h-40 items-center justify-center text-sm'>
        {t('Failed to load smart group settings')}
      </div>
    )
  } else {
    content = (
      <SmartGroupsEditor
        value={value}
        savedValue={settings.data?.data?.smart_groups ?? '{}'}
        groupNames={groupNames}
        canDelete={isRoot}
        disabled={save.isPending}
        onBusyChange={setIsUpdatingUsers}
        onPersisted={(raw) => {
          queryClient.setQueryData<SmartGroupSettingsResponse>(
            ['smart-group-settings'],
            (current) =>
              current?.data
                ? { ...current, data: { ...current.data, smart_groups: raw } }
                : current
          )
          void queryClient.invalidateQueries({ queryKey: ['user-groups'] })
          void queryClient.invalidateQueries({ queryKey: ['group-categories'] })
          void queryClient.invalidateQueries({ queryKey: ['groups'] })
          void queryClient.invalidateQueries({ queryKey: ['system-options'] })
        }}
        onChange={setDraft}
        onInvalidChange={setIsInvalid}
      />
    )
  }

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>{t('Smart groups')}</SectionPageLayout.Title>
      {!settings.isLoading && !settings.isError && (
        <SectionPageLayout.Actions>
          <Button
            type='button'
            size='sm'
            onClick={() =>
              save.mutate({
                value,
                expected: settings.data?.data?.smart_groups ?? '{}',
              })
            }
            disabled={save.isPending || isUpdatingUsers || isInvalid}
          >
            {save.isPending ? t('Saving...') : t('Save smart groups')}
          </Button>
        </SectionPageLayout.Actions>
      )}
      <SectionPageLayout.Content>{content}</SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
