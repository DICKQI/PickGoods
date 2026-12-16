/// <reference lib="webworker" />
import * as ort from 'onnxruntime-web/wasm'
import { detectBadgeFrame } from './frameDetection'
import type { CutoutModelManifest } from './types'

interface RunRequest {
  type: 'run'
  id: number
  bitmap: ImageBitmap
  maxSide: number
  baseUrl: string
}
type WorkerRequest = RunRequest
let sessionPromise: Promise<{ session: ort.InferenceSession; manifest: CutoutModelManifest }> | null = null

const post = (message: unknown, transfer?: Transferable[]) => self.postMessage(message, transfer ?? [])
const sha256 = async (buffer: ArrayBuffer) => {
  const digest = await crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, '0')).join('')
}

const loadSession = (id: number, baseUrl: string) => {
  if (sessionPromise) return sessionPromise
  sessionPromise = (async () => {
    post({ type: 'stage', id, stage: 'loading-model' })
    const absoluteBase = new URL(baseUrl, self.location.href).href
    const base = absoluteBase.endsWith('/') ? absoluteBase : absoluteBase + '/'
    const manifestResponse = await fetch(base + 'models/cutout/manifest.json', { cache: 'no-store' })
    if (!manifestResponse.ok) throw new Error('抠图模型清单加载失败')
    const manifest = await manifestResponse.json() as CutoutModelManifest
    const modelUrl = new URL(manifest.modelUrl.replace(/^\//, ''), base).href
    const response = await fetch(modelUrl)
    if (!response.ok) throw new Error('抠图模型文件加载失败')
    const bytes = await response.arrayBuffer()
    if (manifest.sha256 && await sha256(bytes) !== manifest.sha256) throw new Error('抠图模型校验失败，请重试')
    ort.env.wasm.wasmPaths = new URL(manifest.wasmPath.replace(/^\//, ''), base).href.replace(/\/?$/, '/')
    ort.env.wasm.numThreads = 1
    ort.env.wasm.simd = true
    ort.env.logLevel = 'error'
    const session = await ort.InferenceSession.create(new Uint8Array(bytes), {
      executionProviders: ['wasm'], graphOptimizationLevel: 'all',
    })
    return { session, manifest }
  })().catch((error) => { sessionPromise = null; throw error })
  return sessionPromise
}

const resizeToModel = async (bitmap: ImageBitmap, size: number) => {
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('当前设备无法读取图片像素')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, size, size)
  return context.getImageData(0, 0, size, size).data
}

const resizePreservingAspect = async (bitmap: ImageBitmap, maxSide: number) => {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('当前设备无法读取图片像素')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, width, height)
  return { pixels: context.getImageData(0, 0, width, height).data, width, height }
}

const run = async (request: RunRequest) => {
  const started = performance.now()
  const { bitmap, id, maxSide, baseUrl } = request
  try {
    const { session, manifest } = await loadSession(id, baseUrl)
    post({ type: 'stage', id, stage: 'analyzing' })
    const n = manifest.inputSize
    const modelPixels = await resizeToModel(bitmap, n)
    const plane = n * n
    const input = new Float32Array(3 * plane)
    for (let i = 0; i < plane; i++) {
      const si = i * 4
      input[i] = ((modelPixels[si]! / 255) - manifest.mean[0]) / manifest.std[0]
      input[plane + i] = ((modelPixels[si + 1]! / 255) - manifest.mean[1]) / manifest.std[1]
      input[2 * plane + i] = ((modelPixels[si + 2]! / 255) - manifest.mean[2]) / manifest.std[2]
    }
    const feeds: Record<string, ort.Tensor> = { [manifest.modelInput]: new ort.Tensor('float32', input, [1, 3, n, n]) }
    const encoded = await session.run(feeds)
    const output = encoded[manifest.modelOutput]
    if (!output || typeof output.data === 'undefined') throw new Error('抠图模型没有返回蒙版')
    const raw = new Float32Array(plane)
    for (let i = 0; i < plane; i++) raw[i] = Number(output.data[i] ?? 0)

    const source = await resizePreservingAspect(bitmap, Math.min(maxSide, 768))
    const outcome = detectBadgeFrame(source.pixels, source.width, source.height, raw, n, manifest, Math.round(performance.now() - started))
    post({ type: 'result', id, outcome })
  } catch (error) {
    post({ type: 'error', id, message: error instanceof Error ? error.message : '自动抠图失败' })
  } finally {
    bitmap.close()
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  if (event.data?.type === 'run') void run(event.data)
}
