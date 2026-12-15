import { describe, expect, it, vi } from 'vitest'
import { analyzeCutout, rgbaToPngBlob } from '@/views/goods-form/cutout/postprocess'
import type { CutoutOutcome, CutoutWorkerOutcome } from '@/views/goods-form/cutout/types'

const SIZE = 64
const manifest = { version: 'test-v1', acceptThreshold: 0.86 }

const sourcePixels = (width: number, height: number) => {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      pixels[at] = 30 + x % 180
      pixels[at + 1] = 40 + y % 170
      pixels[at + 2] = 70
      pixels[at + 3] = 255
    }
  }
  return pixels
}

const ellipseField = (radius: number, cx = 32, cy = 32) => {
  const field = new Float32Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= radius ** 2) field[y * SIZE + x] = 1
    }
  }
  return field
}

const rectangleField = (x0 = 12, x1 = 52, y0 = 16, y1 = 48) => {
  const field = new Float32Array(SIZE * SIZE)
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) field[y * SIZE + x] = 1
  return field
}

const heartField = () => {
  const field = new Float32Array(SIZE * SIZE)
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = (x + 0.5 - 32) / 19
      const v = -(y + 0.5 - 34) / 18
      const implicit = (u * u + v * v - 1) ** 3 - u * u * v ** 3
      if (implicit <= 0) field[y * SIZE + x] = 1
    }
  }
  return field
}

const run = (field: Float32Array, width = 128, height = 128): CutoutWorkerOutcome => {
  return analyzeCutout(sourcePixels(width, height), width, height, field, SIZE, manifest, 12)
}

describe('cutout postprocessing', () => {
  it('fits a clean circle into an anti-aliased ellipse instead of enlarging a soft mask', () => {
    const result = run(ellipseField(20)) as CutoutOutcome
    expect(result.kind).toBe('ok')
    expect(result.geometry.kind).toBe('ellipse')
    expect(result.shape).toBe('circle')
    expect(result.status).toBe('accepted')
    expect(result.confidence).toBeGreaterThan(0.97)
    expect(result.rgba[0]).toBe(0)
    const center = (64 * 128 + 64) * 4
    expect(result.rgba[center + 3]).toBe(255)
    // The analytic boundary has a one-pixel anti-aliasing ramp, not a 3–4 px blur.
    const row = Array.from({ length: 18 }, (_, i) => result.rgba[(64 * 128 + 100 + i) * 4 + 3]!)
    expect(row.some((value) => value > 20 && value < 235)).toBe(true)
    expect(row.filter((value) => value > 20 && value < 235).length).toBeLessThanOrEqual(2)
  })

  it('snaps a sharp rectangle and rejects rounded corners so artwork is not added', () => {
    const sharp = run(rectangleField()) as CutoutOutcome
    expect(sharp.kind).toBe('ok')
    expect(sharp.geometry.kind).toBe('rectangle')
    expect(sharp.shape).toBe('rectangle')
    expect(sharp.status).toBe('accepted')
    expect(sharp.rgba[(36 * 128 + 36) * 4 + 3]).toBe(255)

    // Rounded 8 px corners at the 64 px grid: the bounding rectangle must not win.
    const rounded = new Float32Array(SIZE * SIZE)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const w = x >= 8 && x < 56 && y >= 8 && y < 52
        if (!w) continue
        const dx = Math.max(16 - (x + 0.5), 0, x + 0.5 - 48)
        const dy = Math.max(16 - (y + 0.5), 0, y + 0.5 - 44)
        if (dx * dx + dy * dy <= 8 * 8) rounded[y * SIZE + x] = 1
      }
    }
    const result = run(rounded) as CutoutOutcome
    expect(result.kind).toBe('ok')
    expect(result.geometry.kind).toBe('guided')
    expect(result.shape).toBe('rectangle')
  })

  it('keeps a heart contour from learned evidence and does not force it into an ellipse', () => {
    const result = run(heartField()) as CutoutOutcome
    expect(result.kind).toBe('ok')
    expect(result.geometry.kind).toBe('guided')
    expect(['heart', 'freeform']).toContain(result.shape)
    expect(result.metrics.areaFraction).toBeGreaterThan(0.1)
  })

  it('returns no result for an empty field and marks equal multiple subjects for review', () => {
    expect(run(new Float32Array(SIZE * SIZE))).toMatchObject({ kind: 'empty', reason: 'no-subject' })

    const two = new Float32Array(SIZE * SIZE)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const a = (x - 16) ** 2 + (y - 28) ** 2 <= 10 ** 2
        const b = (x - 47) ** 2 + (y - 34) ** 2 <= 10 ** 2
        if (a || b) two[y * SIZE + x] = 1
      }
    }
    const result = run(two) as CutoutOutcome
    expect(result.kind).toBe('ok')
    expect(result.status).toBe('review')
    expect(result.issues).toContain('multiple-subjects')
  })

  it('never marks a subject clipped by the frame as accepted', () => {
    const clipped = new Float32Array(SIZE * SIZE)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if ((x - 64) ** 2 + (y - 32) ** 2 <= 24 ** 2) clipped[y * SIZE + x] = 1
      }
    }
    const result = run(clipped) as CutoutOutcome
    expect(result.kind).toBe('ok')
    expect(result.issues).toContain('clipped-subject')
    expect(result.status).toBe('review')
  })

  it('encodes transparent pixels through a drawing canvas', async () => {
    const putImageData = vi.fn()
    const toBlob = vi.fn((callback: (blob: Blob | null) => void) => callback(new Blob(['png'], { type: 'image/png' })))
    vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(toBlob)
    const blob = await rgbaToPngBlob(new Uint8ClampedArray([10, 20, 30, 0, 60, 70, 80, 255]), 2, 1)
    expect(blob.type).toBe('image/png')
    expect(putImageData).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
})
