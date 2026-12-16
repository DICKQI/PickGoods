import type { AutoFrameSuggestion } from './types'

export interface AutoFrameEditorPreset {
  aspectRatio: 'circle' | 'custom-ellipse' | 'free' | '1:1' | 'heart'
  enableRoundedRect: boolean
  roundedRadius: number
  heartWidthPercent: number
  heartHeightPercent: number
}

export const getAutoFrameEditorPreset = (suggestion: AutoFrameSuggestion): AutoFrameEditorPreset => {
  const common = { enableRoundedRect: false, roundedRadius: 20, heartWidthPercent: 100, heartHeightPercent: 100 }
  if (suggestion.shape === 'circle') return { ...common, aspectRatio: 'circle' }
  if (suggestion.shape === 'ellipse') return { ...common, aspectRatio: 'custom-ellipse' }
  if (suggestion.shape === 'heart') {
    return {
      ...common, aspectRatio: 'heart',
      heartWidthPercent: suggestion.heartWidthPercent ?? 100,
      heartHeightPercent: suggestion.heartHeightPercent ?? 100,
    }
  }
  return { ...common, aspectRatio: Math.abs(suggestion.aspectRatio - 1) <= 0.035 ? '1:1' : 'free' }
}
