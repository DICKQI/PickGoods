import { analyzeCutout, rgbaToPngBlob } from './postprocess'
import type { CutoutPublicResult, CutoutWorkerOutcome } from './types'

export type CutoutStage = 'decoding' | 'loading-model' | 'analyzing' | 'finishing'
type StageListener = (stage: CutoutStage) => void

interface Pending {
  resolve: (outcome: CutoutWorkerOutcome) => void
  reject: (error: Error) => void
  id: number
}

export class CutoutError extends Error {
  readonly code: 'no-subject' | 'too-small' | 'worker' | 'decode'
  constructor(code: CutoutError['code'], message: string) {
    super(message)
    this.name = 'CutoutError'
    this.code = code
  }
}

const decodeImage = async (file: Blob) => {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return await createImageBitmap(file)
  }
}

export class AutoCutoutEngine {
  private worker: Worker | null = null
  private pending: Pending | null = null
  private nextId = 1
  private baseUrl: string

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl
  }

  private ensureWorker() {
    if (this.worker) return this.worker
    this.worker = new Worker(new URL('./cutout.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (event: MessageEvent<any>) => {
      const message = event.data
      const pending = this.pending
      if (!pending || pending.id !== message.id) return
      if (message.type === 'stage') {
        this.currentOnStage?.(message.stage)
      } else if (message.type === 'result') {
        this.pending = null
        pending.resolve(message.outcome as CutoutWorkerOutcome)
      } else if (message.type === 'error') {
        this.pending = null
        pending.reject(new CutoutError('worker', message.message || '自动抠图失败'))
      }
    }
    this.worker.onerror = () => {
      this.failPending(new CutoutError('worker', '自动抠图组件加载失败，请重试'))
      this.terminateWorker()
    }
    return this.worker
  }

  private currentOnStage: StageListener | null = null

  private failPending(error: Error) {
    if (this.pending) {
      const pending = this.pending
      this.pending = null
      pending.reject(error)
    }
  }

  private terminateWorker() {
    this.worker?.terminate()
    this.worker = null
  }

  async run(file: Blob, maxSide: number, onStage?: StageListener): Promise<CutoutPublicResult | null> {
    if (this.pending) throw new CutoutError('worker', '上一张图片仍在识别中')
    this.currentOnStage = onStage ?? null
    onStage?.('decoding')
    let bitmap: ImageBitmap
    try {
      bitmap = await decodeImage(file)
    } catch {
      throw new CutoutError('decode', '无法读取这张图片，请换一张再试')
    }
    if (this.pending) {
      bitmap.close()
      throw new CutoutError('worker', '上一张图片仍在识别中')
    }
    const worker = this.ensureWorker()
    const id = this.nextId++
    const rawPromise = new Promise<CutoutWorkerOutcome>((resolve, reject) => {
      this.pending = { id, resolve, reject }
    })
    worker.postMessage({ type: 'run', id, bitmap, maxSide, baseUrl: this.baseUrl }, [bitmap])
    let outcome: CutoutWorkerOutcome
    try {
      outcome = await rawPromise
    } finally {
      this.currentOnStage = null
    }
    if (outcome.kind === 'empty') {
      throw new CutoutError(outcome.reason, outcome.reason === 'too-small' ? '主体太小，无法可靠抠图' : '没有找到可以抠出的主体')
    }
    onStage?.('finishing')
    const blob = await rgbaToPngBlob(outcome.rgba, outcome.width, outcome.height)
    const safeStem = file instanceof File ? file.name.replace(/\.[^.]+$/, '') : 'image'
    const output = new File([blob], (safeStem || 'image') + '-cutout.png', { type: 'image/png' })
    return {
      status: outcome.status, file: output, shape: outcome.shape, issues: outcome.issues,
      modelVersion: outcome.modelVersion, elapsedMs: outcome.elapsedMs,
    }
  }

  cancel() {
    this.failPending(new CutoutError('worker', '已取消自动抠图'))
    this.terminateWorker()
  }

  dispose() {
    this.cancel()
  }
}

// Exposed for pure postprocessing tests without constructing a browser Worker.
export { analyzeCutout }
