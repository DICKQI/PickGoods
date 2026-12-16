import { describe, expect, it } from 'vitest'
import { detectBadgeFrame, detectCircleCandidates } from '@/views/goods-form/cutout/frameDetection'
import { getAutoFrameEditorPreset } from '@/views/goods-form/cutout/frameEditorPreset'
import type { AutoFrameSuggestion, CutoutModelManifest } from '@/views/goods-form/cutout/types'

const manifest = { version: 'frame-test', acceptThreshold: 0.86, circleEdgeThreshold: 0.075 } as CutoutModelManifest

const photoWithCircle = (size = 256) => {
  const pixels = new Uint8ClampedArray(size * size * 4)
  let seed = 1234567
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000 }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4
      const grain = random() * 25
      // A crinkled, noisy bright background must not become part of the circle.
      const background = 155 + grain + Math.sin(x / 13) * 16 + Math.cos(y / 9) * 14
      const dx = x + 0.5 - 127, dy = y + 0.5 - 132, radius = 82
      const distance = Math.sqrt(dx * dx + dy * dy)
      const rim = Math.max(0, Math.min(1, radius - distance + 0.5))
      const art = 62 + 40 * Math.sin(x / 21) + 28 * Math.cos(y / 17) + (distance < 31 ? 90 : 0)
      pixels[at] = Math.round(background * (1 - rim) + art * rim)
      pixels[at + 1] = Math.round(background * (1 - rim) + (art + 18) * rim)
      pixels[at + 2] = Math.round(background * (1 - rim) + (art + 42) * rim)
      pixels[at + 3] = 255
    }
  }
  return pixels
}

const frame = (overrides: Partial<AutoFrameSuggestion> = {}): AutoFrameSuggestion => ({
  kind: 'frame', status: 'accepted', shape: 'circle', confidence: 0.95, issues: [],
  box: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 }, aspectRatio: 1,
  detector: 'edge-circle', modelVersion: 'frame-test', elapsedMs: 1, ...overrides,
})

const ovalPhotoWithInnerMotif = (size = 256) => {
  const pixels = new Uint8ClampedArray(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (y * size + x) * 4
      const dx = x + 0.5 - 128, dy = y + 0.5 - 128
      const q = Math.sqrt((dx / 69) ** 2 + (dy / 100) ** 2)
      const inside = Math.max(0, Math.min(1, (1 - q) * 20 + 0.5))
      const background = 158 + 9 * Math.sin(x / 11) + 7 * Math.cos(y / 13)
      // A crisp circular print inside the physical oval must not become the crop.
      const inner = dx * dx + dy * dy < 44 * 44 ? 38 : 0
      const art = 112 + 28 * Math.sin(x / 17) + 22 * Math.cos(y / 15) + inner
      pixels[at] = Math.round(background * (1 - inside) + art * inside)
      pixels[at + 1] = Math.round(background * (1 - inside) + (art + 16) * inside)
      pixels[at + 2] = Math.round(background * (1 - inside) + (art + 34) * inside)
      pixels[at + 3] = 255
    }
  }
  return pixels
}

const ovalFieldWithReflectionSpill = (size = 64) => {
  const field = new Float32Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inside = ((x + 0.5 - 32) / 15) ** 2 + ((y + 0.5 - 32) / 23) ** 2 <= 1
      const spill = y >= 50 && y < 58 && x >= 28 && x < 36
      if (inside || spill) field[y * size + x] = 1
    }
  }
  return field
}

describe('automatic frame suggestion', () => {
  it('finds the large outer circle on a noisy photo and returns a normalized crop box', () => {
    const size = 256
    const pixels = photoWithCircle(size)
    const probability = new Float32Array(size * size)
    const candidates = detectCircleCandidates(pixels, size, size)
    expect(candidates.length).toBeGreaterThan(0)
    expect(candidates[0]!.r).toBeGreaterThan(72)

    const result = detectBadgeFrame(pixels, size, size, probability, size, manifest, 18)
    expect(result.kind).toBe('frame')
    if (result.kind !== 'frame') return
    expect(result.detector).toBe('edge-circle')
    expect(result.shape).toBe('circle')
    expect(result.status).toBe('accepted')
    expect(result.box.width).toBeCloseTo(164 / size, 2)
    expect(result.box.height).toBeCloseTo(164 / size, 2)
    expect(Math.abs(result.box.x * size + result.box.width * size / 2 - 127)).toBeLessThan(3.5)
    expect(Math.abs(result.box.y * size + result.box.height * size / 2 - 132)).toBeLessThan(3.5)
  })

  it('returns empty for a blank field rather than inventing a badge edge', () => {
    const size = 128
    const pixels = new Uint8ClampedArray(size * size * 4).fill(180)
    const result = detectBadgeFrame(pixels, size, size, new Float32Array(size * size), size, manifest, 1)
    expect(result).toMatchObject({ kind: 'empty', reason: 'no-subject' })
  })

  it('keeps an elongated oval hypothesis instead of letting a circular inner motif take over', () => {
    const pixels = ovalPhotoWithInnerMotif()
    const field = ovalFieldWithReflectionSpill()
    const candidates = detectCircleCandidates(pixels, 256, 256)
    expect(candidates.length).toBeGreaterThan(0)
    const result = detectBadgeFrame(pixels, 256, 256, field, 64, manifest, 9)
    expect(result.kind).toBe('frame')
    if (result.kind !== 'frame') return
    expect(result.detector).toBe('model-geometry')
    expect(result.shape).toBe('ellipse')
    expect(result.aspectRatio).toBeLessThan(0.8)
    // A loose geometric fit helps locate the rim but must not advertise itself as certain.
    expect(result.status).toBe('review')
    expect(result.issues).toContain('weak-edges')
    expect(getAutoFrameEditorPreset(result).aspectRatio).toBe('custom-ellipse')
  })

  it('maps shapes to existing editor modes and heart dimensions', () => {
    expect(getAutoFrameEditorPreset(frame()).aspectRatio).toBe('circle')
    expect(getAutoFrameEditorPreset(frame({ shape: 'ellipse', aspectRatio: 0.7 })).aspectRatio).toBe('custom-ellipse')
    expect(getAutoFrameEditorPreset(frame({ shape: 'rectangle', aspectRatio: 1.01 })).aspectRatio).toBe('1:1')
    expect(getAutoFrameEditorPreset(frame({ shape: 'rectangle', aspectRatio: 1.4 })).aspectRatio).toBe('free')
    expect(getAutoFrameEditorPreset(frame({
      shape: 'heart', heartWidthPercent: 73, heartHeightPercent: 91,
    }))).toMatchObject({ aspectRatio: 'heart', heartWidthPercent: 73, heartHeightPercent: 91 })
  })
})
