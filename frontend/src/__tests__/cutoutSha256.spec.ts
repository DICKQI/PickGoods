import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { sha256Hex, sha256HexAsync } from '@/views/goods-form/cutout/sha256'

const nodeSha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')

describe('insecure-context SHA-256 fallback', () => {
  it.each([0, 1, 3, 55, 56, 57, 63, 64, 65, 127, 128, 1000, 65537])('matches Node for %i bytes', (length) => {
    const data = Uint8Array.from({ length }, (_, index) => (index * 131 + 17) & 0xff)
    expect(sha256Hex(data)).toBe(nodeSha256(data))
  })

  it('still verifies the deployed ONNX hash without crypto.subtle', async () => {
    const manifestPath = resolve(process.cwd(), 'public/models/cutout/manifest.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { modelUrl: string; sha256: string; version: string }
    const modelPath = resolve(process.cwd(), 'public', manifest.modelUrl)
    const model = readFileSync(modelPath)
    expect(manifest.version).toBe('badge-cutout-v3')
    expect(sha256Hex(model)).toBe(manifest.sha256)
    expect(nodeSha256(model)).toBe(manifest.sha256)
    vi.stubGlobal('crypto', {})
    try {
      const bytes = model.buffer.slice(model.byteOffset, model.byteOffset + model.byteLength) as ArrayBuffer
      await expect(sha256HexAsync(bytes)).resolves.toBe(manifest.sha256)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('matches the Web Crypto result when subtle is available', async () => {
    const data = new TextEncoder().encode('PickGoods 自动抠图')
    const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
    await expect(sha256HexAsync(buffer)).resolves.toBe(nodeSha256(data))
  })
})
