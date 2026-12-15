export type CutoutShape = 'circle' | 'ellipse' | 'rectangle' | 'heart' | 'freeform'

export type CutoutIssue =
  | 'multiple-subjects'
  | 'small-subject'
  | 'subject-fills-frame'
  | 'clipped-subject'
  | 'weak-edges'
  | 'experimental-heart'

export interface CutoutGeometry {
  kind: 'ellipse' | 'rectangle' | 'guided'
  fitIou: number | null
  centerX?: number
  centerY?: number
  radiusX?: number
  radiusY?: number
  rotation?: number
  polygon?: Array<[number, number]>
}

export interface CutoutMetrics {
  areaFraction: number
  secondSubjectRatio: number
  modelCertainty: number
  subjectTouchesFrame: boolean
}

export interface CutoutOutcome {
  kind: 'ok'
  status: 'accepted' | 'review'
  shape: CutoutShape
  confidence: number
  issues: CutoutIssue[]
  geometry: CutoutGeometry
  metrics: CutoutMetrics
  width: number
  height: number
  rgba: Uint8ClampedArray
  modelVersion: string
  elapsedMs: number
}

export interface CutoutEmptyOutcome {
  kind: 'empty'
  reason: 'no-subject' | 'too-small'
  modelVersion: string
  elapsedMs: number
}

export type CutoutWorkerOutcome = CutoutOutcome | CutoutEmptyOutcome

export interface CutoutPublicResult {
  status: 'accepted' | 'review'
  file: File
  shape: CutoutShape
  issues: CutoutIssue[]
  modelVersion: string
  elapsedMs: number
}

export interface CutoutModelManifest {
  version: string
  modelUrl: string
  sha256: string
  modelInput: string
  modelOutput: string
  inputSize: number
  wasmPath: string
  acceptThreshold: number
  mean: [number, number, number]
  std: [number, number, number]
}
