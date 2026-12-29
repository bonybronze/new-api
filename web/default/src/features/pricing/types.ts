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
// ----------------------------------------------------------------------------
// Pricing Types
// ----------------------------------------------------------------------------

export type PricingVendor = {
  id: number
  name: string
  icon?: string
  description?: string
  description_en?: string
}

export type ResolutionPricingTable =
  | 'doubao_video'
  | 'happywan'
  | 'openai_video'
  | 'image'

export type PricingModel = {
  id: number
  model_name: string
  description?: string
  description_en?: string
  icon?: string
  vendor_id?: number
  vendor_name?: string
  vendor_icon?: string
  vendor_description?: string
  recommended?: number
  is_video_model?: number
  quota_type: number
  model_ratio: number
  completion_ratio: number
  model_price?: number
  request_price_units?: number
  request_price_display_unit?: 'request' | 'second'
  performance_type?: 'auto' | 'standard' | 'image' | 'video' | 'audio'
  cache_ratio?: number | null
  create_cache_ratio?: number | null
  image_ratio?: number | null
  image_resolution_pricing?: Record<string, number>
  image_pricing_parameter?: 'resolution' | 'size'
  openai_video_resolution_pricing?: Record<string, number>
  reference_image_pricing?: {
    free_count: number
    unit_price: number
  }
  audio_ratio?: number | null
  audio_completion_ratio?: number | null
  enable_groups: string[]
  group_channel_types?: Record<string, number[]>
  tags?: string
  supported_endpoint_types?: string[]
  key?: string
  group_ratio?: Record<string, number>
  /** Billing mode (e.g. "tiered_expr") used to flag dynamic pricing */
  billing_mode?: string
  /** Raw expression describing dynamic / tiered billing */
  billing_expr?: string
  doubao_video_output_pricing?: DoubaoVideoOutputPricingTier[]
  lowest_resolutions?: Partial<Record<ResolutionPricingTable, string>>
  happywan_pricing?: {
    resolutions: Record<string, { input_price: number; output_price: number }>
  }
  seedaudio_pricing?: {
    audio_generation: number
    audio_separation: number
    video_reference: number
    video_dubbing: number
  }
  /** Pricing version returned by backend, useful for cache busting */
  pricing_version?: string
  /**
   * Optional model metadata fields reserved for backend-provided catalog data.
   * Keep them data-driven; do not synthesize display values on the client.
   */
  context_length?: number
  max_output_tokens?: number
  knowledge_cutoff?: string
  release_date?: string
  parameter_count?: string
  input_modalities?: Modality[]
  output_modalities?: Modality[]
  capabilities?: ModelCapability[]
}

export type DoubaoVideoOutputPricingTier = {
  resolution: string
  without_video_ratio: number
  with_video_ratio: number
  without_video_configured: boolean
  with_video_configured: boolean
}

/** Input/output modalities supported by a model. */
export type Modality = 'text' | 'image' | 'audio' | 'video' | 'file'

/** Functional capabilities a model exposes. */
export type ModelCapability =
  | 'function_calling'
  | 'streaming'
  | 'vision'
  | 'json_mode'
  | 'structured_output'
  | 'reasoning'
  | 'tools'
  | 'system_prompt'
  | 'web_search'
  | 'code_interpreter'
  | 'caching'
  | 'embeddings'

export type PricingUsableGroups = Record<
  string,
  {
    desc: string
    ratio: number
    authorization_required?: boolean
    authorized?: boolean
    smart_group_assigned?: boolean
    filter_lowest_resolution?: boolean
  }
>

export type PricingData = {
  success: boolean
  message?: string
  data: PricingModel[]
  vendors: PricingVendor[]
  group_ratio: Record<string, number>
  usable_group: PricingUsableGroups
  supported_endpoint: Record<string, string>
  auto_groups: string[]
}

export type TokenUnit = 'M' | 'K'
export type PriceType =
  | 'input'
  | 'output'
  | 'cache'
  | 'create_cache'
  | 'image'
  | 'audio_input'
  | 'audio_output'
export type QuotaType = 0 | 1 // 0: token-based, 1: per-request
