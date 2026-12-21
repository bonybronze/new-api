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
