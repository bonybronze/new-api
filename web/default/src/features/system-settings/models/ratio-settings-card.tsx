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
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import * as z from 'zod'

import { ConfirmDialog } from '@/components/confirm-dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useIsRoot } from '@/hooks/use-root'

import { deleteGroup, renameGroup, resetModelRatios } from '../api'
import { SettingsPageTitleStatusPortal } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useUpdateOption } from '../hooks/use-update-option'
import { GroupRatioForm } from './group-ratio-form'
import { ModelRatioForm } from './model-ratio-form'
import {
  AudioModelPricingTab,
  ImageModelPricingTab,
  OpenAIVideoPricingTab,
  VideoModelPricingTab,
} from './special-pricing-tabs'
import { ToolPriceSettings } from './tool-price-settings'
import { UpstreamRatioSync } from './upstream-ratio-sync'
import {
  formatJsonForTextarea,
  type JsonValidationError,
  normalizeJsonString,
  validateJsonString,
} from './utils'

type Translate = (key: string, options?: Record<string, unknown>) => string

function formatJsonValidationError(
  t: Translate,
  error?: JsonValidationError,
  fallback = 'Invalid JSON'
) {
  if (!error) return t(fallback)

  if (error.type === 'required') return t('Value is required')
  if (error.type === 'structure') {
    return t(
      fallback === 'Invalid JSON' ? 'JSON structure is invalid' : fallback
    )
  }

  let locationMessage = t('JSON is invalid. Please check the syntax.')
  if (error.line && error.column) {
    locationMessage = t(
      'JSON is invalid at line {{line}}, column {{column}}.',
      {
        line: error.line,
        column: error.column,
      }
    )
  } else if (error.position !== undefined) {
    locationMessage = t('JSON is invalid at position {{position}}.', {
      position: error.position,
    })
  }
  const parts = [locationMessage]

  if (error.missingCommaLine) {
    parts.push(
      t('Check line {{line}} for a missing comma.', {
        line: error.missingCommaLine,
      })
    )
  }

  return parts.join(' ')
}

function getJsonKeys(value: string): string[] {
  const parsed: unknown = JSON.parse(value)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid group settings JSON')
  }
  return Object.keys(parsed)
}

function transformGroupSetting(
  value: string,
  key: string,
  oldName: string,
  newName: string | null
): string {
  const parsed: unknown = JSON.parse(value)
  const replace = (name: string) => (name === oldName ? newName : name)

  if (key === 'AutoGroups') {
    if (!Array.isArray(parsed)) {
      throw new Error('Invalid automatic group settings')
    }
    return JSON.stringify(
      [...new Set(parsed.map((name) => replace(String(name))).filter(Boolean))],
      null,
      2
    )
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid group settings JSON')
  }

  const object = parsed as Record<string, unknown>
  if (key === 'GroupGroupRatio' || key === 'GroupSpecialUsableGroup') {
    const result: Record<string, Record<string, unknown>> = {}
    for (const [outerName, rawInner] of Object.entries(object)) {
      if (
        !rawInner ||
        typeof rawInner !== 'object' ||
        Array.isArray(rawInner)
      ) {
        result[outerName] = {}
        continue
      }
      const transformedOuter = replace(outerName)
      if (!transformedOuter) continue
      const inner: Record<string, unknown> = {}
      for (const [innerName, rawValue] of Object.entries(
        rawInner as Record<string, unknown>
      )) {
        const prefix =
          key === 'GroupSpecialUsableGroup' &&
          (innerName.startsWith('+:') || innerName.startsWith('-:'))
            ? innerName.slice(0, 2)
            : ''
        const innerGroupName = innerName.slice(prefix.length)
        const transformedInnerGroup = replace(innerGroupName)
        const transformedInner = transformedInnerGroup
          ? `${prefix}${transformedInnerGroup}`
          : null
        if (!transformedInner) continue
        inner[transformedInner] = rawValue
      }
      result[transformedOuter] = inner
    }
    return JSON.stringify(result, null, 2)
  }

  const result: Record<string, unknown> = {}
  for (const [name, rawValue] of Object.entries(object)) {
    const transformedName = replace(name)
    if (transformedName) result[transformedName] = rawValue
  }
  return JSON.stringify(result, null, 2)
}

function createJsonStringField(
  t: Translate,
  options?: Parameters<typeof validateJsonString>[1]
) {
  return z.string().superRefine((value, ctx) => {
    const result = validateJsonString(value, options)
    if (!result.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: formatJsonValidationError(t, result.error, result.message),
      })
    }
  })
}

const createModelSchema = (t: Translate) =>
  z.object({
    ModelPrice: createJsonStringField(t),
    ModelRatio: createJsonStringField(t),
    CacheRatio: createJsonStringField(t),
    CreateCacheRatio: createJsonStringField(t),
    CompletionRatio: createJsonStringField(t),
    ImageRatio: createJsonStringField(t),
    AudioRatio: createJsonStringField(t),
    AudioCompletionRatio: createJsonStringField(t),
    ExposeRatioEnabled: z.boolean(),
    BillingMode: createJsonStringField(t),
    BillingExpr: createJsonStringField(t),
    HappyWanPricing: createJsonStringField(t),
    SeedAudioPricing: createJsonStringField(t),
  })

const createGroupSchema = (t: Translate) =>
  z.object({
    GroupRatio: createJsonStringField(t),
    TopupGroupRatio: createJsonStringField(t),
    GroupDescriptions: createJsonStringField(t),
    UserUsableGroups: createJsonStringField(t),
    AuthorizationRequiredGroups: createJsonStringField(t),
    SeedanceFilterLowestResolutionGroups: createJsonStringField(t, {
      allowEmpty: false,
      predicate: (parsed) =>
        !!parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        Object.values(parsed).every((value) => typeof value === 'boolean'),
    }),
    GroupGroupRatio: createJsonStringField(t),
    AutoGroups: createJsonStringField(t, {
      predicate: (parsed) =>
        Array.isArray(parsed) &&
        parsed.every((item) => typeof item === 'string'),
      predicateMessage: 'Expected a JSON array of group identifiers',
    }),
    DefaultUseAutoGroup: z.boolean(),
    GroupSpecialUsableGroup: createJsonStringField(t),
  })

type ModelFormValues = z.infer<ReturnType<typeof createModelSchema>>
type GroupFormValues = z.infer<ReturnType<typeof createGroupSchema>>

type RatioTabId =
  | 'models'
  | 'video-prices'
  | 'openai-video-prices'
  | 'audio-prices'
  | 'image-prices'
  | 'groups'
  | 'tool-prices'
  | 'upstream-sync'

type RatioSettingsCardProps = {
  modelDefaults: ModelFormValues
  groupDefaults: GroupFormValues
  toolPricesDefault: string
  specialPricing?: {
    HappyWanPricing: string
    SeedAudioPricing: string
    ImageResolutionPricing: string
    OpenAIVideoResolutionPricing: string
  }
  titleKey?: string
  visibleTabs?: RatioTabId[]
}

export function RatioSettingsCard({
  modelDefaults,
  groupDefaults,
  toolPricesDefault,
  specialPricing = {
    HappyWanPricing: '{}',
    SeedAudioPricing: '{}',
    ImageResolutionPricing: '{}',
    OpenAIVideoResolutionPricing: '{}',
  },
  titleKey = 'Pricing Ratios',
  visibleTabs = ['models', 'groups', 'tool-prices', 'upstream-sync'],
}: RatioSettingsCardProps) {
  const { t } = useTranslation()
  const isRoot = useIsRoot()
  const updateOption = useUpdateOption()
  const queryClient = useQueryClient()
  const [confirmOpen, setConfirmOpen] = useState(false)

  const resetMutation = useMutation({
    mutationFn: resetModelRatios,
    onSuccess: (data) => {
      if (data.success) {
        toast.success(t('Model prices reset successfully'))
        queryClient.invalidateQueries({ queryKey: ['system-options'] })
        setConfirmOpen(false)
      } else {
        toast.error(data.message || t('Failed to reset model ratios'))
      }
    },
    onError: (error: Error) => {
      toast.error(error.message || t('Failed to reset model ratios'))
    },
  })

  const modelNormalizedDefaults = useRef({
    ModelPrice: normalizeJsonString(modelDefaults.ModelPrice),
    ModelRatio: normalizeJsonString(modelDefaults.ModelRatio),
    CacheRatio: normalizeJsonString(modelDefaults.CacheRatio),
    CreateCacheRatio: normalizeJsonString(modelDefaults.CreateCacheRatio),
    CompletionRatio: normalizeJsonString(modelDefaults.CompletionRatio),
    ImageRatio: normalizeJsonString(modelDefaults.ImageRatio),
    AudioRatio: normalizeJsonString(modelDefaults.AudioRatio),
    AudioCompletionRatio: normalizeJsonString(
      modelDefaults.AudioCompletionRatio
    ),
    ExposeRatioEnabled: modelDefaults.ExposeRatioEnabled,
    BillingMode: normalizeJsonString(modelDefaults.BillingMode),
    BillingExpr: normalizeJsonString(modelDefaults.BillingExpr),
    HappyWanPricing: normalizeJsonString(modelDefaults.HappyWanPricing),
    SeedAudioPricing: normalizeJsonString(modelDefaults.SeedAudioPricing),
  })
  const [savedModelValues, setSavedModelValues] = useState(
    modelNormalizedDefaults.current
  )

  const groupNormalizedDefaults = useRef({
    GroupRatio: normalizeJsonString(groupDefaults.GroupRatio),
    TopupGroupRatio: normalizeJsonString(groupDefaults.TopupGroupRatio),
    GroupDescriptions: normalizeJsonString(groupDefaults.GroupDescriptions),
    UserUsableGroups: normalizeJsonString(groupDefaults.UserUsableGroups),
    AuthorizationRequiredGroups: normalizeJsonString(
      groupDefaults.AuthorizationRequiredGroups
    ),
    SeedanceFilterLowestResolutionGroups: normalizeJsonString(
      groupDefaults.SeedanceFilterLowestResolutionGroups
    ),
    GroupGroupRatio: normalizeJsonString(groupDefaults.GroupGroupRatio),
    AutoGroups: normalizeJsonString(groupDefaults.AutoGroups),
    DefaultUseAutoGroup: groupDefaults.DefaultUseAutoGroup,
    GroupSpecialUsableGroup: normalizeJsonString(
      groupDefaults.GroupSpecialUsableGroup
    ),
  })
  const modelSchema = useMemo(() => createModelSchema(t), [t])
  const groupSchema = useMemo(() => createGroupSchema(t), [t])

  const modelForm = useForm<ModelFormValues>({
    resolver: zodResolver(modelSchema),
    mode: 'onChange',
    defaultValues: {
      ...modelDefaults,
      ModelPrice: formatJsonForTextarea(modelDefaults.ModelPrice),
      ModelRatio: formatJsonForTextarea(modelDefaults.ModelRatio),
      CacheRatio: formatJsonForTextarea(modelDefaults.CacheRatio),
      CreateCacheRatio: formatJsonForTextarea(modelDefaults.CreateCacheRatio),
      CompletionRatio: formatJsonForTextarea(modelDefaults.CompletionRatio),
      ImageRatio: formatJsonForTextarea(modelDefaults.ImageRatio),
      AudioRatio: formatJsonForTextarea(modelDefaults.AudioRatio),
      AudioCompletionRatio: formatJsonForTextarea(
        modelDefaults.AudioCompletionRatio
      ),
      BillingMode: formatJsonForTextarea(modelDefaults.BillingMode),
      BillingExpr: formatJsonForTextarea(modelDefaults.BillingExpr),
      HappyWanPricing: formatJsonForTextarea(modelDefaults.HappyWanPricing),
      SeedAudioPricing: formatJsonForTextarea(modelDefaults.SeedAudioPricing),
    },
  })

  const groupForm = useForm<GroupFormValues>({
    resolver: zodResolver(groupSchema),
    mode: 'onChange',
    defaultValues: {
      ...groupDefaults,
      GroupRatio: formatJsonForTextarea(groupDefaults.GroupRatio),
      TopupGroupRatio: formatJsonForTextarea(groupDefaults.TopupGroupRatio),
      GroupDescriptions: formatJsonForTextarea(groupDefaults.GroupDescriptions),
      UserUsableGroups: formatJsonForTextarea(groupDefaults.UserUsableGroups),
      AuthorizationRequiredGroups: formatJsonForTextarea(
        groupDefaults.AuthorizationRequiredGroups
      ),
      SeedanceFilterLowestResolutionGroups: formatJsonForTextarea(
        groupDefaults.SeedanceFilterLowestResolutionGroups
      ),
      GroupGroupRatio: formatJsonForTextarea(groupDefaults.GroupGroupRatio),
      AutoGroups: formatJsonForTextarea(groupDefaults.AutoGroups),
      GroupSpecialUsableGroup: formatJsonForTextarea(
        groupDefaults.GroupSpecialUsableGroup
      ),
    },
  })

  useEffect(() => {
    modelNormalizedDefaults.current = {
      ModelPrice: normalizeJsonString(modelDefaults.ModelPrice),
      ModelRatio: normalizeJsonString(modelDefaults.ModelRatio),
      CacheRatio: normalizeJsonString(modelDefaults.CacheRatio),
      CreateCacheRatio: normalizeJsonString(modelDefaults.CreateCacheRatio),
      CompletionRatio: normalizeJsonString(modelDefaults.CompletionRatio),
      ImageRatio: normalizeJsonString(modelDefaults.ImageRatio),
      AudioRatio: normalizeJsonString(modelDefaults.AudioRatio),
      AudioCompletionRatio: normalizeJsonString(
        modelDefaults.AudioCompletionRatio
      ),
      ExposeRatioEnabled: modelDefaults.ExposeRatioEnabled,
      BillingMode: normalizeJsonString(modelDefaults.BillingMode),
      BillingExpr: normalizeJsonString(modelDefaults.BillingExpr),
      HappyWanPricing: normalizeJsonString(modelDefaults.HappyWanPricing),
      SeedAudioPricing: normalizeJsonString(modelDefaults.SeedAudioPricing),
    }
    setSavedModelValues(modelNormalizedDefaults.current)

    modelForm.reset({
      ...modelDefaults,
      ModelPrice: formatJsonForTextarea(modelDefaults.ModelPrice),
      ModelRatio: formatJsonForTextarea(modelDefaults.ModelRatio),
      CacheRatio: formatJsonForTextarea(modelDefaults.CacheRatio),
      CreateCacheRatio: formatJsonForTextarea(modelDefaults.CreateCacheRatio),
      CompletionRatio: formatJsonForTextarea(modelDefaults.CompletionRatio),
      ImageRatio: formatJsonForTextarea(modelDefaults.ImageRatio),
      AudioRatio: formatJsonForTextarea(modelDefaults.AudioRatio),
      AudioCompletionRatio: formatJsonForTextarea(
        modelDefaults.AudioCompletionRatio
      ),
      BillingMode: formatJsonForTextarea(modelDefaults.BillingMode),
      BillingExpr: formatJsonForTextarea(modelDefaults.BillingExpr),
      HappyWanPricing: formatJsonForTextarea(modelDefaults.HappyWanPricing),
      SeedAudioPricing: formatJsonForTextarea(modelDefaults.SeedAudioPricing),
    })
  }, [modelDefaults, modelForm])

  useEffect(() => {
    groupNormalizedDefaults.current = {
      GroupRatio: normalizeJsonString(groupDefaults.GroupRatio),
      TopupGroupRatio: normalizeJsonString(groupDefaults.TopupGroupRatio),
      GroupDescriptions: normalizeJsonString(groupDefaults.GroupDescriptions),
      UserUsableGroups: normalizeJsonString(groupDefaults.UserUsableGroups),
      AuthorizationRequiredGroups: normalizeJsonString(
        groupDefaults.AuthorizationRequiredGroups
      ),
      SeedanceFilterLowestResolutionGroups: normalizeJsonString(
        groupDefaults.SeedanceFilterLowestResolutionGroups
      ),
      GroupGroupRatio: normalizeJsonString(groupDefaults.GroupGroupRatio),
      AutoGroups: normalizeJsonString(groupDefaults.AutoGroups),
      DefaultUseAutoGroup: groupDefaults.DefaultUseAutoGroup,
      GroupSpecialUsableGroup: normalizeJsonString(
        groupDefaults.GroupSpecialUsableGroup
      ),
    }

    groupForm.reset({
      ...groupDefaults,
      GroupRatio: formatJsonForTextarea(groupDefaults.GroupRatio),
      TopupGroupRatio: formatJsonForTextarea(groupDefaults.TopupGroupRatio),
      GroupDescriptions: formatJsonForTextarea(groupDefaults.GroupDescriptions),
      UserUsableGroups: formatJsonForTextarea(groupDefaults.UserUsableGroups),
      AuthorizationRequiredGroups: formatJsonForTextarea(
        groupDefaults.AuthorizationRequiredGroups
      ),
      SeedanceFilterLowestResolutionGroups: formatJsonForTextarea(
        groupDefaults.SeedanceFilterLowestResolutionGroups
      ),
      GroupGroupRatio: formatJsonForTextarea(groupDefaults.GroupGroupRatio),
      AutoGroups: formatJsonForTextarea(groupDefaults.AutoGroups),
      GroupSpecialUsableGroup: formatJsonForTextarea(
        groupDefaults.GroupSpecialUsableGroup
      ),
    })
  }, [groupDefaults, groupForm])

  const saveModelRatios = useCallback(
    async (values: ModelFormValues) => {
      const normalized = {
        ModelPrice: normalizeJsonString(values.ModelPrice),
        ModelRatio: normalizeJsonString(values.ModelRatio),
        CacheRatio: normalizeJsonString(values.CacheRatio),
        CreateCacheRatio: normalizeJsonString(values.CreateCacheRatio),
        CompletionRatio: normalizeJsonString(values.CompletionRatio),
        ImageRatio: normalizeJsonString(values.ImageRatio),
        AudioRatio: normalizeJsonString(values.AudioRatio),
        AudioCompletionRatio: normalizeJsonString(values.AudioCompletionRatio),
        ExposeRatioEnabled: values.ExposeRatioEnabled,
        BillingMode: normalizeJsonString(values.BillingMode),
        BillingExpr: normalizeJsonString(values.BillingExpr),
        HappyWanPricing: normalizeJsonString(values.HappyWanPricing),
        SeedAudioPricing: normalizeJsonString(values.SeedAudioPricing),
      }

      const apiKeyMap: Record<string, string> = {
        BillingMode: 'billing_setting.billing_mode',
        BillingExpr: 'billing_setting.billing_expr',
      }

      const updates = (
        Object.keys(normalized) as Array<keyof ModelFormValues>
      ).filter(
        (key) => normalized[key] !== modelNormalizedDefaults.current[key]
      )

      if (updates.length === 0) {
        toast.info(t('No model price changes to save'))
        return
      }

      for (const key of updates) {
        const apiKey = apiKeyMap[key as string] || (key as string)
        await updateOption.mutateAsync({ key: apiKey, value: normalized[key] })
      }

      modelNormalizedDefaults.current = normalized
      setSavedModelValues(normalized)
    },
    [t, updateOption]
  )

  const saveGroupRatios = useCallback(
    async (values: GroupFormValues) => {
      let normalized = {
        GroupRatio: normalizeJsonString(values.GroupRatio),
        TopupGroupRatio: normalizeJsonString(values.TopupGroupRatio),
        GroupDescriptions: normalizeJsonString(values.GroupDescriptions),
        UserUsableGroups: normalizeJsonString(values.UserUsableGroups),
        AuthorizationRequiredGroups: normalizeJsonString(
          values.AuthorizationRequiredGroups
        ),
        SeedanceFilterLowestResolutionGroups: normalizeJsonString(
          values.SeedanceFilterLowestResolutionGroups
        ),
        GroupGroupRatio: normalizeJsonString(values.GroupGroupRatio),
        AutoGroups: normalizeJsonString(values.AutoGroups),
        DefaultUseAutoGroup: values.DefaultUseAutoGroup,
        GroupSpecialUsableGroup: normalizeJsonString(
          values.GroupSpecialUsableGroup
        ),
      }

      const currentNames = new Set(
        getJsonKeys(groupNormalizedDefaults.current.GroupRatio)
      )
      const nextNames = new Set(getJsonKeys(normalized.GroupRatio))
      const removedNames = [...currentNames].filter(
        (name) => !nextNames.has(name)
      )
      const addedNames = [...nextNames].filter(
        (name) => !currentNames.has(name)
      )
      if (
        removedNames.length > 1 ||
        (removedNames.length === 1 && addedNames.length > 1)
      ) {
        toast.error(t('Rename or delete one group at a time'))
        return
      }

      if (removedNames.length > 0 && !isRoot) {
        toast.error(t('Only root administrators can rename or delete groups'))
        return
      }

      if (removedNames.length === 1 && addedNames.length === 1) {
        const response = await renameGroup(removedNames[0], addedNames[0])
        if (!response.success) {
          toast.error(response.message || t('Group rename failed'))
          return
        }
        normalized = {
          ...normalized,
          TopupGroupRatio: transformGroupSetting(
            normalized.TopupGroupRatio,
            'TopupGroupRatio',
            removedNames[0],
            addedNames[0]
          ),
          GroupDescriptions: transformGroupSetting(
            normalized.GroupDescriptions,
            'GroupDescriptions',
            removedNames[0],
            addedNames[0] ?? null
          ),
          UserUsableGroups: transformGroupSetting(
            normalized.UserUsableGroups,
            'UserUsableGroups',
            removedNames[0],
            addedNames[0]
          ),
          AuthorizationRequiredGroups: transformGroupSetting(
            normalized.AuthorizationRequiredGroups,
            'AuthorizationRequiredGroups',
            removedNames[0],
            addedNames[0]
          ),
          SeedanceFilterLowestResolutionGroups: transformGroupSetting(
            normalized.SeedanceFilterLowestResolutionGroups,
            'SeedanceFilterLowestResolutionGroups',
            removedNames[0],
            addedNames[0]
          ),
          GroupGroupRatio: transformGroupSetting(
            normalized.GroupGroupRatio,
            'GroupGroupRatio',
            removedNames[0],
            addedNames[0]
          ),
          AutoGroups: transformGroupSetting(
            normalized.AutoGroups,
            'AutoGroups',
            removedNames[0],
            addedNames[0]
          ),
          GroupSpecialUsableGroup: transformGroupSetting(
            normalized.GroupSpecialUsableGroup,
            'GroupSpecialUsableGroup',
            removedNames[0],
            addedNames[0]
          ),
        }
      } else if (removedNames.length === 1) {
        const response = await deleteGroup(removedNames[0])
        if (!response.success) {
          toast.error(response.message || t('Group deletion failed'))
          return
        }
        normalized = {
          ...normalized,
          TopupGroupRatio: transformGroupSetting(
            normalized.TopupGroupRatio,
            'TopupGroupRatio',
            removedNames[0],
            null
          ),
          GroupDescriptions: transformGroupSetting(
            normalized.GroupDescriptions,
            'GroupDescriptions',
            removedNames[0],
            addedNames[0] ?? null
          ),
          UserUsableGroups: transformGroupSetting(
            normalized.UserUsableGroups,
            'UserUsableGroups',
            removedNames[0],
            null
          ),
          AuthorizationRequiredGroups: transformGroupSetting(
            normalized.AuthorizationRequiredGroups,
            'AuthorizationRequiredGroups',
            removedNames[0],
            null
          ),
          SeedanceFilterLowestResolutionGroups: transformGroupSetting(
            normalized.SeedanceFilterLowestResolutionGroups,
            'SeedanceFilterLowestResolutionGroups',
            removedNames[0],
            null
          ),
          GroupGroupRatio: transformGroupSetting(
            normalized.GroupGroupRatio,
            'GroupGroupRatio',
            removedNames[0],
            null
          ),
          AutoGroups: transformGroupSetting(
            normalized.AutoGroups,
            'AutoGroups',
            removedNames[0],
            null
          ),
          GroupSpecialUsableGroup: transformGroupSetting(
            normalized.GroupSpecialUsableGroup,
            'GroupSpecialUsableGroup',
            removedNames[0],
            null
          ),
        }
      }

      // Map form field names to API keys (most are 1:1, except GroupSpecialUsableGroup)
      const apiKeyMap: Record<string, string> = {
        GroupSpecialUsableGroup:
          'group_ratio_setting.group_special_usable_group',
      }

      const updates = (
        Object.keys(normalized) as Array<keyof typeof normalized>
      ).filter(
        (key) => normalized[key] !== groupNormalizedDefaults.current[key]
      )

      for (const key of updates) {
        const apiKey = apiKeyMap[key] || key
        const response = await updateOption.mutateAsync({
          key: apiKey,
          value: normalized[key],
        })
        if (!response.success) return
      }
      groupNormalizedDefaults.current = normalized
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['system-options'] }),
        queryClient.invalidateQueries({ queryKey: ['groups'] }),
        queryClient.invalidateQueries({ queryKey: ['user-groups'] }),
        queryClient.invalidateQueries({ queryKey: ['pricing'] }),
        queryClient.invalidateQueries({ queryKey: ['smart-group-settings'] }),
        queryClient.invalidateQueries({ queryKey: ['group-categories'] }),
      ])
      toast.success(t('Group settings saved successfully'))
    },
    [isRoot, queryClient, t, updateOption]
  )

  const handleResetRatios = useCallback(() => {
    setConfirmOpen(true)
  }, [])

  const { mutate: resetMutate } = resetMutation
  const handleConfirmReset = useCallback(() => {
    resetMutate()
  }, [resetMutate])

  const tabLabels: Record<RatioTabId, string> = {
    models: 'Model prices',
    'video-prices': 'Video model prices',
    'openai-video-prices': 'OpenAI video model prices',
    'audio-prices': 'Audio model prices',
    'image-prices': 'Image model prices',
    groups: 'Group ratios',
    'tool-prices': 'Tool prices',
    'upstream-sync': 'Upstream price sync',
  }
  const defaultTab = visibleTabs[0] ?? 'models'

  const renderTabContent = (tab: RatioTabId) => {
    if (tab === 'models') {
      return (
        <ModelRatioForm
          form={modelForm}
          savedValues={savedModelValues}
          onSave={saveModelRatios}
          onReset={handleResetRatios}
          isSaving={updateOption.isPending}
          isResetting={resetMutation.isPending}
        />
      )
    }
    if (tab === 'groups') {
      return (
        <GroupRatioForm
          form={groupForm}
          onSave={saveGroupRatios}
          isSaving={updateOption.isPending}
        />
      )
    }
    if (tab === 'tool-prices') {
      return <ToolPriceSettings defaultValue={toolPricesDefault} />
    }
    if (tab === 'openai-video-prices') {
      return (
        <OpenAIVideoPricingTab
          value={specialPricing.OpenAIVideoResolutionPricing}
        />
      )
    }
    if (tab === 'video-prices') {
      return <VideoModelPricingTab {...specialPricing} />
    }
    if (tab === 'audio-prices') {
      return <AudioModelPricingTab {...specialPricing} />
    }
    if (tab === 'image-prices') {
      return <ImageModelPricingTab {...specialPricing} />
    }
    return (
      <UpstreamRatioSync
        modelRatios={{
          ModelPrice: modelDefaults.ModelPrice,
          ModelRatio: modelDefaults.ModelRatio,
          CompletionRatio: modelDefaults.CompletionRatio,
          CacheRatio: modelDefaults.CacheRatio,
          CreateCacheRatio: modelDefaults.CreateCacheRatio,
          ImageRatio: modelDefaults.ImageRatio,
          AudioRatio: modelDefaults.AudioRatio,
          AudioCompletionRatio: modelDefaults.AudioCompletionRatio,
          'billing_setting.billing_mode': modelDefaults.BillingMode,
          'billing_setting.billing_expr': modelDefaults.BillingExpr,
        }}
      />
    )
  }

  const renderTabSwitcher = () => (
    <div className='max-w-full overflow-x-auto'>
      <TabsList className='w-max min-w-fit'>
        {visibleTabs.map((tab) => (
          <TabsTrigger key={tab} value={tab}>
            {t(tabLabels[tab])}
          </TabsTrigger>
        ))}
      </TabsList>
    </div>
  )

  return (
    <>
      {visibleTabs.length === 1 ? (
        <SettingsSection title={t(titleKey)}>
          {renderTabContent(defaultTab)}
        </SettingsSection>
      ) : (
        <Tabs defaultValue={defaultTab} className='space-y-6'>
          <SettingsPageTitleStatusPortal>
            {renderTabSwitcher()}
          </SettingsPageTitleStatusPortal>

          <SettingsSection title={t(titleKey)}>
            {visibleTabs.map((tab) => (
              <TabsContent key={tab} value={tab}>
                {renderTabContent(tab)}
              </TabsContent>
            ))}
          </SettingsSection>
        </Tabs>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('Reset all model prices?')}
        desc={t(
          'This will clear custom pricing ratios and revert to upstream defaults.'
        )}
        destructive
        isLoading={resetMutation.isPending}
        handleConfirm={handleConfirmReset}
        confirmText={t('Reset')}
      />
    </>
  )
}
