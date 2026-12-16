import { analyzeCutout } from './postprocess'
import type {
  AutoFrameOutcome,
  AutoFrameSuggestion,
  CutoutIssue,
  CutoutModelManifest,
  CutoutOutcome,
  FrameBox,
} from './types'

interface EdgePoint { x: number; y: number; nx: number; ny: number; weight: number }
interface CircleCandidate { cx: number; cy: number; r: number; votes: number; support: number; coverage: number }

const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value))
const clamp01 = (value: number) => clamp(value, 0, 1)

const grayscale = (rgba: Uint8ClampedArray, width: number, height: number): Float32Array => {
  const result = new Float32Array(width * height)
  for (let i = 0; i < result.length; i++) {
    const at = i * 4
    result[i] = ((rgba[at] ?? 0) * 0.299 + (rgba[at + 1] ?? 0) * 0.587 + (rgba[at + 2] ?? 0) * 0.114) / 255
  }
  return result
}

const blurGray = (source: Float32Array, width: number, height: number, sigma: number): Float32Array => {
  const radius = Math.max(1, Math.ceil(sigma * 3))
  const kernel = new Float32Array(radius * 2 + 1)
  let sum = 0
  for (let i = -radius; i <= radius; i++) {
    const value = Math.exp(-(i * i) / (2 * sigma * sigma))
    kernel[i + radius] = value
    sum += value
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] = (kernel[i] ?? 0) / sum
  const horizontal = new Float32Array(source.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let value = 0
      for (let k = -radius; k <= radius; k++) {
        const xx = clamp(x + k, 0, width - 1)
        value += (source[y * width + xx] ?? 0) * (kernel[k + radius] ?? 0)
      }
      horizontal[y * width + x] = value
    }
  }
  const output = new Float32Array(source.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let value = 0
      for (let k = -radius; k <= radius; k++) {
        const yy = clamp(y + k, 0, height - 1)
        value += (horizontal[yy * width + x] ?? 0) * (kernel[k + radius] ?? 0)
      }
      output[y * width + x] = value
    }
  }
  return output
}

const sobel = (gray: Float32Array, width: number, height: number) => {
  const gx = new Float32Array(gray.length)
  const gy = new Float32Array(gray.length)
  const magnitude = new Float32Array(gray.length)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const at = y * width + x
      const a = gray[at - width - 1] ?? 0, b = gray[at - width] ?? 0, c = gray[at - width + 1] ?? 0
      const d = gray[at - 1] ?? 0, f = gray[at + 1] ?? 0
      const g = gray[at + width - 1] ?? 0, h = gray[at + width] ?? 0, i = gray[at + width + 1] ?? 0
      const dx = c + 2 * f + i - a - 2 * d - g
      const dy = g + 2 * h + i - a - 2 * b - c
      gx[at] = dx
      gy[at] = dy
      magnitude[at] = Math.sqrt(dx * dx + dy * dy)
    }
  }
  return { gx, gy, magnitude }
}

const bilinearAt = (field: Float32Array, width: number, height: number, x: number, y: number): number => {
  if (x < 0 || y < 0 || x > width - 1 || y > height - 1) return 0
  const x0 = Math.floor(x), y0 = Math.floor(y)
  const x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1)
  const wx = x - x0, wy = y - y0
  const a = field[y0 * width + x0] ?? 0, b = field[y0 * width + x1] ?? 0
  const c = field[y1 * width + x0] ?? 0, d = field[y1 * width + x1] ?? 0
  return (a + (b - a) * wx) + ((c + (d - c) * wx) - (a + (b - a) * wx)) * wy
}

const circleSupport = (
  gx: Float32Array, gy: Float32Array, width: number, height: number,
  cx: number, cy: number, radius: number, angles = 220,
): { support: number; coverage: number } => {
  let total = 0
  let covered = 0
  for (let k = 0; k < angles; k++) {
    const angle = k * Math.PI * 2 / angles
    const cosine = Math.cos(angle), sine = Math.sin(angle)
    let strongest = 0
    for (const offset of [-1.2, 0, 1.2]) {
      const x = cx + (radius + offset) * cosine
      const y = cy + (radius + offset) * sine
      const gxv = bilinearAt(gx, width, height, x, y)
      const gyv = bilinearAt(gy, width, height, x, y)
      const radial = Math.abs(gxv * cosine + gyv * sine)
      if (radial > strongest) strongest = radial
    }
    total += Math.min(strongest, 0.25)
    if (strongest > 0.035) covered++
  }
  return { support: total / angles, coverage: covered / angles }
}

const refineCircle = (
  gx: Float32Array, gy: Float32Array, width: number, height: number, seed: CircleCandidate, initialStep: number,
): CircleCandidate => {
  let cx = seed.cx, cy = seed.cy, radius = seed.r
  let best = circleSupport(gx, gy, width, height, cx, cy, radius, 180).support
  let step = Math.max(2, initialStep)
  for (let round = 0; round < 24 && step >= 0.12; round++) {
    let improved = false
    const trial: Array<[number, number, number]> = [
      [cx + step, cy, radius], [cx - step, cy, radius], [cx, cy + step, radius],
      [cx, cy - step, radius], [cx, cy, radius + step], [cx, cy, radius - step],
    ]
    for (const [tx, ty, tr] of trial) {
      if (tr <= 1) continue
      const score = circleSupport(gx, gy, width, height, tx, ty, tr, 180).support
      if (score > best + 1e-6) {
        cx = tx; cy = ty; radius = tr; best = score; improved = true
      }
    }
    if (!improved) step *= 0.5
  }
  const final = circleSupport(gx, gy, width, height, cx, cy, radius, 280)
  return { cx, cy, r: radius, votes: seed.votes, support: final.support, coverage: final.coverage }
}

/** Gradient-direction Hough search for the strongest circular rim. */
export const detectCircleCandidates = (rgba: Uint8ClampedArray, width: number, height: number): CircleCandidate[] => {
  if (width < 32 || height < 32) return []
  const gray = blurGray(grayscale(rgba, width, height), width, height, 1.55)
  const { gx, gy, magnitude } = sobel(gray, width, height)
  const sorted = Float32Array.from(magnitude).sort()
  const threshold = Math.max(0.022, sorted[Math.floor(sorted.length * 0.82)] ?? 0.05)
  const edges: EdgePoint[] = []
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const at = y * width + x
      const strength = magnitude[at] ?? 0
      if (strength < threshold) continue
      const dx = gx[at] ?? 0, dy = gy[at] ?? 0
      const nx = dx / strength, ny = dy / strength
      const ahead = Math.abs(bilinearAt(gx, width, height, x + nx, y + ny)) + Math.abs(bilinearAt(gy, width, height, x + nx, y + ny))
      const behind = Math.abs(bilinearAt(gx, width, height, x - nx, y - ny)) + Math.abs(bilinearAt(gy, width, height, x - nx, y - ny))
      const centerStrength = Math.abs(dx) + Math.abs(dy)
      if (centerStrength < ahead || centerStrength < behind) continue
      edges.push({ x, y, nx, ny, weight: 1 })
    }
  }
  if (edges.length < 40) return []
  // Keep weaker rim edges too: character artwork inside the badge often has
  // stronger local gradients than the physically meaningful outer silhouette.
  if (edges.length > 80000) {
    const stride = edges.length / 80000
    const sampled: EdgePoint[] = []
    for (let i = 0; i < 80000; i++) sampled.push(edges[Math.floor(i * stride)]!)
    edges.splice(0, edges.length, ...sampled)
  }

  const minDim = Math.min(width, height)
  const rMin = Math.max(12, minDim * 0.14)
  const rMax = minDim * 0.495
  const rStep = Math.max(2, minDim / 210)
  const cell = Math.max(1, Math.round(Math.max(width, height) / 320))
  const gw = Math.ceil(width / cell), gh = Math.ceil(height / cell)
  const seeds: CircleCandidate[] = []
  for (let radius = rMin; radius <= rMax; radius += rStep) {
    const accumulator = new Float32Array(gw * gh)
    for (const edge of edges) {
      for (const sign of [-1, 1]) {
        const cx = edge.x + sign * radius * edge.nx
        const cy = edge.y + sign * radius * edge.ny
        if (cx < 0 || cy < 0 || cx >= width || cy >= height) continue
        const index = Math.floor(cy / cell) * gw + Math.floor(cx / cell)
        accumulator[index] = (accumulator[index] ?? 0) + edge.weight
      }
    }
    let bestIndex = -1, bestVotes = 0
    for (let i = 0; i < accumulator.length; i++) {
      const votes = accumulator[i] ?? 0
      if (votes > bestVotes) { bestVotes = votes; bestIndex = i }
    }
    if (bestIndex >= 0 && bestVotes > 0) {
      seeds.push({
        cx: ((bestIndex % gw) + 0.5) * cell, cy: (Math.floor(bestIndex / gw) + 0.5) * cell,
        r: radius, votes: bestVotes, support: 0, coverage: 0,
      })
    }
  }
  seeds.sort((a, b) => b.votes - a.votes)
  const selected: CircleCandidate[] = []
  for (const seed of seeds) {
    if (selected.some(candidate => Math.hypot(candidate.cx - seed.cx, candidate.cy - seed.cy) < seed.r * 0.07 && Math.abs(candidate.r - seed.r) < seed.r * 0.07)) continue
    selected.push(seed)
    if (selected.length >= 8) break
  }
  const refined = selected.map(seed => refineCircle(gx, gy, width, height, seed, rStep))
  refined.sort((a, b) => b.support - a.support)
  const unique: CircleCandidate[] = []
  for (const candidate of refined) {
    if (unique.some(other => Math.hypot(other.cx - candidate.cx, other.cy - candidate.cy) < 2.5 && Math.abs(other.r - candidate.r) < 2.5)) continue
    unique.push(candidate)
  }
  return unique
}

const boxFromModel = (outcome: CutoutOutcome, width: number, height: number): FrameBox => {
  const geometry = outcome.geometry
  if ((outcome.shape === 'circle' || outcome.shape === 'ellipse') && geometry.centerX !== undefined) {
    const rx = geometry.radiusX ?? 1, ry = geometry.radiusY ?? 1
    const cosine = Math.cos(geometry.rotation ?? 0), sine = Math.sin(geometry.rotation ?? 0)
    const halfW = Math.sqrt((rx * cosine) ** 2 + (ry * sine) ** 2)
    const halfH = Math.sqrt((rx * sine) ** 2 + (ry * cosine) ** 2)
    if (outcome.shape === 'circle') {
      const side = (halfW + halfH)
      return boxFromPixels(geometry.centerX! - side / 2, geometry.centerY! - side / 2, side, side, width, height)
    }
    return boxFromPixels(geometry.centerX! - halfW, geometry.centerY! - halfH, halfW * 2, halfH * 2, width, height)
  }
  if (geometry.polygon?.length) {
    const xs = geometry.polygon.map(point => point[0]), ys = geometry.polygon.map(point => point[1])
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys)
    return boxFromPixels(left, top, right - left, bottom - top, width, height)
  }
  return geometry.bounds ?? { x: 0, y: 0, width: 1, height: 1 }
}

const boxFromPixels = (x: number, y: number, boxWidth: number, boxHeight: number, width: number, height: number): FrameBox => {
  const left = clamp01(x / width), top = clamp01(y / height)
  const right = clamp01((x + boxWidth) / width), bottom = clamp01((y + boxHeight) / height)
  return { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
}

const modelSuggestion = (
  outcome: CutoutOutcome, width: number, height: number, manifest: CutoutModelManifest, elapsedMs: number,
): AutoFrameSuggestion | null => {
  if (!['circle', 'ellipse', 'rectangle', 'heart'].includes(outcome.shape)) return null
  const box = boxFromModel(outcome, width, height)
  if (box.width < 0.04 || box.height < 0.04) return null
  const result: AutoFrameSuggestion = {
    kind: 'frame', status: outcome.status, shape: outcome.shape, confidence: outcome.confidence, issues: [...outcome.issues],
    box, aspectRatio: (box.width * width) / Math.max(1e-6, box.height * height),
    detector: 'model-geometry', modelVersion: manifest.version, elapsedMs,
  }
  if (outcome.shape === 'heart') {
    // The existing heart tool requires a square crop box. Re-centre a square
    // around the detected bounds and express the actual asymmetry as the
    // existing width/height percentages inside that square.
    const centerX = (box.x + box.width / 2) * width, centerY = (box.y + box.height / 2) * height
    const pixelWidth = Math.max(8, box.width * width), pixelHeight = Math.max(8, box.height * height)
    const side = Math.min(Math.min(width, height), Math.max(pixelWidth, pixelHeight) * 1.025)
    result.box = boxFromPixels(centerX - side / 2, centerY - side / 2, side, side, width, height)
    result.aspectRatio = 1
    result.heartWidthPercent = clamp(pixelWidth / side * 100, 20, 100)
    result.heartHeightPercent = clamp(pixelHeight / side * 100, 20, 100)
  }
  return result
}

const circleSuggestion = (
  circle: CircleCandidate, width: number, height: number, manifest: CutoutModelManifest, elapsedMs: number,
): AutoFrameSuggestion => {
  const left = circle.cx - circle.r, top = circle.cy - circle.r
  const right = circle.cx + circle.r, bottom = circle.cy + circle.r
  const clipped = left < -2 || top < -2 || right > width + 2 || bottom > height + 2
  const threshold = manifest.circleEdgeThreshold ?? 0.075
  const confidence = clamp01((circle.support - 0.035) / 0.11)
  const issues: CutoutIssue[] = []
  if (clipped) issues.push('clipped-subject')
  if (circle.support < threshold && !issues.includes('weak-edges')) issues.push('weak-edges')
  const box = boxFromPixels(Math.max(0, left), Math.max(0, top), Math.min(width, right) - Math.max(0, left), Math.min(height, bottom) - Math.max(0, top), width, height)
  return {
    kind: 'frame', status: issues.length === 0 ? 'accepted' : 'review', shape: 'circle', confidence: clamp01(confidence),
    issues, box, aspectRatio: 1, detector: 'edge-circle', modelVersion: manifest.version, elapsedMs,
  }
}

export const detectBadgeFrame = (
  source: Uint8ClampedArray, width: number, height: number, probability: Float32Array, inputSize: number,
  manifest: CutoutModelManifest, elapsedMs = 0,
): AutoFrameOutcome => {
  const model = analyzeCutout(source, width, height, probability, inputSize, manifest, elapsedMs, false)
  const modelFrame = model.kind === 'ok' ? modelSuggestion(model, width, height, manifest, elapsedMs) : null
  const circles = detectCircleCandidates(source, width, height)
  const circleThreshold = manifest.circleEdgeThreshold ?? 0.075
  const bestSupport = circles[0]?.support ?? 0
  // Prefer the outer silhouette: inner artwork can form a crisp small circle,
  // but the badge rim is normally the largest circle with near-best support.
  const circle = [...circles]
    .filter(candidate => candidate.support >= circleThreshold * 0.72 && candidate.support >= bestSupport * 0.75 && candidate.coverage >= 0.55)
    .sort((a, b) => b.r - a.r)[0] ?? null
  // Do not discard an explicit elliptical model hypothesis merely because it
  // asks for review. A photographed oval often contains a crisp circular
  // printed motif or reflection; Hough then finds a smaller, rounder contour.
  // The ellipse explains the outer silhouette, so it is the stronger proposal.
  // A round subject still yields shape 'circle' from the model and is not
  // affected by this precedence rule.
  if (modelFrame?.shape === 'ellipse') return modelFrame
  const modelIsWeak = !modelFrame || modelFrame.shape === 'freeform' || (modelFrame.status === 'review' && modelFrame.shape !== 'heart')
  if (circle && modelIsWeak) {
    return circleSuggestion(circle, width, height, manifest, elapsedMs)
  }
  if (modelFrame) return modelFrame
  return { kind: 'empty', reason: model.kind === 'empty' && model.reason === 'too-small' ? 'too-small' : 'no-subject', modelVersion: manifest.version, elapsedMs }
}
