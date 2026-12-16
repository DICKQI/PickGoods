import type { AutoFrameOutcome, AutoFrameSuggestion } from './types'

export type CutoutStage = 'decoding' | 'loading-model' | 'analyzing' | 'finishing'
type StageListener = (stage: CutoutStage) => void

interface Pending {
  resolve: (outcome: AutoFrameOutcome) => void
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
  private currentOnStage: StageListener | null = null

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
        pending.resolve(message.outcome as AutoFrameOutcome)
      } else if (message.type === 'error') {
        this.pending = null
        pending.reject(new CutoutError('worker', message.message || '自动圈选失败'))
      }
    }
    this.worker.onerror = () => {
      this.failPending(new CutoutError('worker', '自动圈选组件加载失败，请重试'))
      this.terminateWorker()
    }
    return this.worker
  }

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

  async run(file: Blob, maxSide: number, onStage?: StageListener): Promise<AutoFrameSuggestion> {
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
    const rawPromise = new Promise<AutoFrameOutcome>((resolve, reject) => {
      this.pending = { id, resolve, reject }
    })
    worker.postMessage({ type: 'run', id, bitmap, maxSide, baseUrl: this.baseUrl }, [bitmap])
    let outcome: AutoFrameOutcome
    try {
      outcome = await rawPromise
    } finally {
      this.currentOnStage = null
    }
    if (outcome.kind === 'empty') {
      throw new CutoutError(outcome.reason, outcome.reason === 'too-small' ? '主体太小，无法可靠圈选' : '没有找到可以自动圈出的谷子主体')
    }
    return outcome
  }

  cancel() {
    this.failPending(new CutoutError('worker', '已取消自动圈选'))
    this.terminateWorker()
  }

  dispose() {
    this.cancel()
  }
}
