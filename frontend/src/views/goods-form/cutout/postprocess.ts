import type {
  CutoutGeometry,
  CutoutIssue,
  CutoutModelManifest,
  CutoutShape,
  CutoutWorkerOutcome,
} from './types'

interface Point { x: number; y: number }

const clamp01 = (value: number) => Math.max(0, Math.min(1, value))

export const bilinear = (field: Float32Array, size: number, x: number, y: number): number => {
  const cx = Math.max(0, Math.min(size - 1, x))
  const cy = Math.max(0, Math.min(size - 1, y))
  const x0 = Math.floor(cx)
  const y0 = Math.floor(cy)
  const x1 = Math.min(size - 1, x0 + 1)
  const y1 = Math.min(size - 1, y0 + 1)
  const wx = cx - x0
  const wy = cy - y0
  const a = field[y0 * size + x0] ?? 0
  const b = field[y0 * size + x1] ?? 0
  const c = field[y1 * size + x0] ?? 0
  const d = field[y1 * size + x1] ?? 0
  return (a + (b - a) * wx) + ((c + (d - c) * wx) - (a + (b - a) * wx)) * wy
}

/** Returns the largest 8-connected foreground component, its holes filled. */
export const largestForegroundComponent = (
  probability: Float32Array,
  size: number,
): { mask: Uint8Array; areas: number[]; secondRatio: number; touchesFrame: boolean } => {
  const total = size * size
  const binary = new Uint8Array(total)
  for (let i = 0; i < total; i++) binary[i] = (probability[i] ?? 0) >= 0.5 ? 1 : 0
  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)
  const areas: number[] = []
  const keep = new Uint8Array(total)
  let bestArea = 0
  let best: number[] = []
  for (let start = 0; start < total; start++) {
    if (!binary[start] || visited[start]) continue
    let head = 0
    let tail = 0
    queue[tail++] = start
    visited[start] = 1
    const component: number[] = []
    while (head < tail) {
      const at = queue[head++]!
      component.push(at)
      const x = at % size
      const y = (at / size) | 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue
          const next = ny * size + nx
          if (binary[next] && !visited[next]) {
            visited[next] = 1
            queue[tail++] = next
          }
        }
      }
    }
    areas.push(component.length)
    if (component.length > bestArea) {
      bestArea = component.length
      best = component
    }
  }
  if (!best.length) {
    return { mask: keep, areas, secondRatio: 0, touchesFrame: false }
  }
  for (const at of best) keep[at] = 1
  // Flood the exterior through non-component cells; anything left over is a hole.
  const exterior = new Uint8Array(total)
  let head = 0
  let tail = 0
  const enqueue = (at: number) => {
    if (!keep[at] && !exterior[at]) {
      exterior[at] = 1
      queue[tail++] = at
    }
  }
  for (let i = 0; i < size; i++) {
    enqueue(i)
    enqueue((size - 1) * size + i)
    enqueue(i * size)
    enqueue(i * size + size - 1)
  }
  while (head < tail) {
    const at = queue[head++]!
    const x = at % size
    const y = (at / size) | 0
    if (x > 0) enqueue(at - 1)
    if (x + 1 < size) enqueue(at + 1)
    if (y > 0) enqueue(at - size)
    if (y + 1 < size) enqueue(at + size)
  }
  for (let i = 0; i < total; i++) {
    if (!keep[i] && !exterior[i]) keep[i] = 1
  }
  areas.sort((a, b) => b - a)
  let borderHits = 0
  for (let i = 0; i < size; i++) {
    borderHits += keep[i]! + keep[(size - 1) * size + i]! + keep[i * size]! + keep[i * size + size - 1]!
  }
  // A perfectly framed badge can be tangent to the image edge by a few pixels.
  // Treat that as clipping only when a substantial run of the subject lies on
  // the frame, which is when the missing silhouette cannot be inferred safely.
  const touchesFrame = borderHits >= Math.max(4, Math.round(size * 0.015))
  return {
    mask: keep,
    areas,
    secondRatio: areas.length > 1 ? (areas[1] ?? 0) / Math.max(1, areas[0] ?? 0) : 0,
    touchesFrame,
  }
}

const interiorColorAt = (
  source: Uint8ClampedArray,
  alpha: Uint8ClampedArray,
  width: number,
  height: number,
  x: number,
  y: number,
): [number, number, number] | null => {
  for (let radius = 1; radius <= 5; radius++) {
    let r = 0
    let g = 0
    let b = 0
    let weight = 0
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== radius) continue
        const nx = x + dx
        const ny = y + dy
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const ni = ny * width + nx
        if (alpha[ni]! < 248) continue
        const w = 1 / Math.max(1, dx * dx + dy * dy)
        const si = ni * 4
        r += source[si]! * w
        g += source[si + 1]! * w
        b += source[si + 2]! * w
        weight += w
      }
    }
    if (weight > 0) return [r / weight, g / weight, b / weight]
  }
  return null
}

const applyAlphaAndCleanEdges = (
  source: Uint8ClampedArray,
  alpha: Float32Array,
  width: number,
  height: number,
): Uint8ClampedArray => {
  const total = width * height
  const alphaByte = new Uint8ClampedArray(total)
  for (let i = 0; i < total; i++) alphaByte[i] = Math.round(clamp01(alpha[i] ?? 0) * 255)
  const output = new Uint8ClampedArray(total * 4)
  for (let i = 0; i < total; i++) {
    const a = alphaByte[i]!
    const si = i * 4
    const oi = si
    if (a === 0) {
      output[oi] = output[oi + 1] = output[oi + 2] = 0
      output[oi + 3] = 0
      continue
    }
    const x = i % width
    const y = (i / width) | 0
    if (a < 248) {
      const color = interiorColorAt(source, alphaByte, width, height, x, y)
      if (color) {
        output[oi] = Math.round(color[0])
        output[oi + 1] = Math.round(color[1])
        output[oi + 2] = Math.round(color[2])
        output[oi + 3] = a
        continue
      }
    }
    output[oi] = source[si] ?? 0
    output[oi + 1] = source[si + 1] ?? 0
    output[oi + 2] = source[si + 2] ?? 0
    output[oi + 3] = a
  }
  return output
}

export const fitEllipse = (mask: Uint8Array, size: number, width: number, height: number) => {
  const sx = width / size
  const sy = height / size
  let count = 0
  let sumX = 0
  let sumY = 0
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    count++
    sumX += (i % size + 0.5) * sx
    sumY += (((i / size) | 0) + 0.5) * sy
  }
  if (count < 24) return null
  const centerX = sumX / count
  const centerY = sumY / count
  let xx = 0
  let yy = 0
  let xy = 0
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const dx = (i % size + 0.5) * sx - centerX
    const dy = (((i / size) | 0) + 0.5) * sy - centerY
    xx += dx * dx
    yy += dy * dy
    xy += dx * dy
  }
  xx /= count
  yy /= count
  xy /= count
  const trace = xx + yy
  const delta = Math.sqrt(Math.max(0, (xx - yy) ** 2 + 4 * xy * xy))
  const major = (trace + delta) / 2
  const minor = (trace - delta) / 2
  if (minor <= 1e-5) return null
  const rotation = 0.5 * Math.atan2(2 * xy, xx - yy)
  const rx = 2 * Math.sqrt(major)
  const ry = 2 * Math.sqrt(minor)
  return { centerX, centerY, rx, ry, rotation, cosine: Math.cos(rotation), sine: Math.sin(rotation) }
}

const ellipseAlpha = (width: number, height: number, fit: NonNullable<ReturnType<typeof fitEllipse>>): Float32Array => {
  const alpha = new Float32Array(width * height)
  const { centerX, centerY, rx, ry, cosine: c, sine: s } = fit
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - centerX
      const dy = y + 0.5 - centerY
      const u = dx * c + dy * s
      const v = -dx * s + dy * c
      const q = Math.sqrt((u / rx) ** 2 + (v / ry) ** 2)
      const gx = u / (rx * rx * Math.max(q, 1e-6))
      const gy = v / (ry * ry * Math.max(q, 1e-6))
      const gradient = Math.sqrt(gx * gx + gy * gy)
      const signedDistance = (q - 1) / Math.max(gradient, 1e-6)
      alpha[y * width + x] = clamp01(0.5 - signedDistance)
    }
  }
  return alpha
}

const ellipseIntersection = (
  mask: Uint8Array, size: number, width: number, height: number,
  fit: NonNullable<ReturnType<typeof fitEllipse>>,
): number => {
  const sx = width / size
  const sy = height / size
  let intersection = 0
  let union = 0
  for (let i = 0; i < mask.length; i++) {
    const x = ((i % size) + 0.5) * sx
    const y = (((i / size) | 0) + 0.5) * sy
    const dx = x - fit.centerX
    const dy = y - fit.centerY
    const u = dx * fit.cosine + dy * fit.sine
    const v = -dx * fit.sine + dy * fit.cosine
    const inside = (u / fit.rx) ** 2 + (v / fit.ry) ** 2 <= 1
    const actual = Boolean(mask[i])
    if (inside && actual) intersection++
    if (inside || actual) union++
  }
  return union ? intersection / union : 0
}

const convexHull = (input: Point[]): Point[] => {
  if (input.length <= 2) return input
  const points = [...input].sort((a, b) => a.x - b.x || a.y - b.y)
  const cross = (o: Point, a: Point, b: Point) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const lower: Point[] = []
  for (const p of points) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: Point[] = []
  for (let i = points.length - 1; i >= 0; i--) {
    const p = points[i]!
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop()
    upper.push(p)
  }
  lower.pop()
  upper.pop()
  return lower.concat(upper)
}

const boundaryPoints = (mask: Uint8Array, size: number): Point[] => {
  const result: Point[] = []
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = y * size + x
      if (!mask[at]) continue
      if (x === 0 || y === 0 || x === size - 1 || y === size - 1
        || !mask[at - 1] || !mask[at + 1] || !mask[at - size] || !mask[at + size]) {
        result.push({ x: x + 0.5, y: y + 0.5 })
      }
    }
  }
  return result
}

export const findMinimumAreaRectangle = (mask: Uint8Array, size: number, width: number, height: number) => {
  const hull = convexHull(boundaryPoints(mask, size))
  if (hull.length < 3) return null
  let best: { area: number; ux: number; uy: number; minU: number; maxU: number; minV: number; maxV: number } | null = null
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!
    const b = hull[(i + 1) % hull.length]!
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    if (len < 1e-6) continue
    const ux = (b.x - a.x) / len
    const uy = (b.y - a.y) / len
    const vx = -uy
    const vy = ux
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity
    for (const p of hull) {
      const u = p.x * ux + p.y * uy
      const v = p.x * vx + p.y * vy
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
    const area = (maxU - minU) * (maxV - minV)
    if (!best || area < best.area) best = { area, ux, uy, minU, maxU, minV, maxV }
  }
  if (!best) return null
  const vx = -best.uy
  const vy = best.ux
  // Hull points are pixel centres; expand the fitted support by half a pixel so
  // the analytic polygon covers the same pixels as the predicted component.
  const lowU = best.minU - 0.5, highU = best.maxU + 0.5, lowV = best.minV - 0.5, highV = best.maxV + 0.5
  const toPoint = (u: number, v: number): [number, number] => [
    (u * best!.ux + v * vx) * width / size,
    (u * best!.uy + v * vy) * height / size,
  ]
  const polygon: Array<[number, number]> = [
    toPoint(lowU, lowV), toPoint(highU, lowV),
    toPoint(highU, highV), toPoint(lowU, highV),
  ]
  let intersection = 0
  let union = 0
  const sx = width / size
  const sy = height / size
  const corners = polygon
  const insidePolygon = (px: number, py: number) => {
    let inside = false
    for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
      const xi = corners[i]![0], yi = corners[i]![1]
      const xj = corners[j]![0], yj = corners[j]![1]
      if (((yi > py) !== (yj > py)) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside
    }
    return inside
  }
  for (let i = 0; i < mask.length; i++) {
    const inside = insidePolygon(((i % size) + 0.5) * sx, (((i / size) | 0) + 0.5) * sy)
    const actual = Boolean(mask[i])
    if (inside && actual) intersection++
    if (inside || actual) union++
  }
  const fitIou = union ? intersection / union : 0
  // Rounded corners must not be turned into sharp square corners by a fit.
  // Probe just inside each fitted corner along its inward diagonal. A sharp
  // rectangle covers that probe; a badge with meaningfully rounded corners
  // does not, even though its whole-mask IoU is almost identical.
  const probeSteps = [1, 2, 3]
  const rectangleCenter = polygon.reduce((sum, point) => [sum[0] + point[0] / 4, sum[1] + point[1] / 4], [0, 0])
  let cornerSupport = 1
  for (const corner of polygon) {
    const dx = rectangleCenter[0]! - corner[0]
    const dy = rectangleCenter[1]! - corner[1]
    const length = Math.hypot(dx, dy) || 1
    let hit = 0
    for (const step of probeSteps) {
      const px = Math.max(0, Math.min(size - 1, Math.round((corner[0] + dx / length * step) / sx - 0.5)))
      const py = Math.max(0, Math.min(size - 1, Math.round((corner[1] + dy / length * step) / sy - 0.5)))
      if (mask[py * size + px]) hit = 1
    }
    cornerSupport = Math.min(cornerSupport, hit)
  }
  return { polygon, fitIou, cornerSupport }
}

const polygonSignedDistance = (px: number, py: number, polygon: Array<[number, number]>): number => {
  let inside = false
  let minimum = Infinity
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!
    const [xj, yj] = polygon[j]!
    const ex = xj - xi
    const ey = yj - yi
    const t = Math.max(0, Math.min(1, ((px - xi) * ex + (py - yi) * ey) / Math.max(1e-9, ex * ex + ey * ey)))
    minimum = Math.min(minimum, Math.hypot(px - (xi + t * ex), py - (yi + t * ey)))
    if (((yi > py) !== (yj > py)) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside ? -minimum : minimum
}

const polygonAlpha = (width: number, height: number, polygon: Array<[number, number]>): Float32Array => {
  const alpha = new Float32Array(width * height)
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const [x, y] of polygon) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
  const x0 = Math.max(0, Math.floor(minX) - 2)
  const x1 = Math.min(width - 1, Math.ceil(maxX) + 2)
  const y0 = Math.max(0, Math.floor(minY) - 2)
  const y1 = Math.min(height - 1, Math.ceil(maxY) + 2)
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      alpha[y * width + x] = clamp01(0.5 - polygonSignedDistance(x + 0.5, y + 0.5, polygon))
    }
  }
  return alpha
}

const boxBlur = (source: Float32Array, width: number, height: number, radius: number): Float32Array => {
  const integral = new Float64Array((width + 1) * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += source[y * width + x]!
      integral[(y + 1) * (width + 1) + (x + 1)] = integral[y * (width + 1) + (x + 1)]! + row
    }
  }
  const output = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius)
    const y1 = Math.min(height, y + radius + 1)
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius)
      const x1 = Math.min(width, x + radius + 1)
      const sum = integral[y1 * (width + 1) + x1]! - integral[y0 * (width + 1) + x1]!
        - integral[y1 * (width + 1) + x0]! + integral[y0 * (width + 1) + x0]!
      output[y * width + x] = sum / ((x1 - x0) * (y1 - y0))
    }
  }
  return output
}

const guidedFullResolutionAlpha = (
  probability: Float32Array, modelSize: number, source: Uint8ClampedArray, width: number, height: number,
): Float32Array => {
  const total = width * height
  const guide = new Float32Array(total)
  const p = new Float32Array(total)
  for (let y = 0; y < height; y++) {
    const my = (y + 0.5) * modelSize / height - 0.5
    for (let x = 0; x < width; x++) {
      const mx = (x + 0.5) * modelSize / width - 0.5
      const at = y * width + x
      p[at] = bilinear(probability, modelSize, mx, my)
      const si = at * 4
      guide[at] = ((source[si] ?? 0) * 0.2126 + (source[si + 1] ?? 0) * 0.7152 + (source[si + 2] ?? 0) * 0.0722) / 255
    }
  }
  const radius = Math.max(2, Math.round(Math.min(width, height) / 420))
  const meanI = boxBlur(guide, width, height, radius)
  const meanP = boxBlur(p, width, height, radius)
  const ii = new Float32Array(total)
  const ip = new Float32Array(total)
  for (let i = 0; i < total; i++) { ii[i] = guide[i]! * guide[i]!; ip[i] = guide[i]! * p[i]! }
  const meanII = boxBlur(ii, width, height, radius)
  const meanIP = boxBlur(ip, width, height, radius)
  const a = new Float32Array(total)
  const b = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    const variance = Math.max(0, meanII[i]! - meanI[i]! * meanI[i]!)
    const covariance = meanIP[i]! - meanI[i]! * meanP[i]!
    a[i] = covariance / (variance + 0.0015)
    b[i] = meanP[i]! - a[i]! * meanI[i]!
  }
  const meanA = boxBlur(a, width, height, radius)
  const meanB = boxBlur(b, width, height, radius)
  const alpha = new Float32Array(total)
  for (let i = 0; i < total; i++) {
    const filtered = meanA[i]! * guide[i]! + meanB[i]!
    alpha[i] = clamp01((filtered - 0.5) * 6 + 0.5)
  }
  return alpha
}

const maskCertainty = (probability: Float32Array, mask: Uint8Array, size: number): number => {
  // Certainty is measured near the subject only. A model that is unsure at the
  // contour gets a lower score even when all confident background is included.
  let sum = 0
  let count = 0
  const pad = Math.max(4, Math.round(size * 0.035))
  for (let y = pad; y < size - pad; y++) {
    for (let x = pad; x < size - pad; x++) {
      const at = y * size + x
      // Limit to a coarse dilated neighbourhood of the retained component.
      let near = false
      if (mask[at]) near = true
      else if (mask[at - 1] || mask[at + 1] || mask[at - size] || mask[at + size]) near = true
      if (mask[at - 2] || mask[at + 2] || mask[at - 2 * size] || mask[at + 2 * size]) near = true
      if (!near) continue
      sum += Math.abs((probability[at] ?? 0) * 2 - 1)
      count++
    }
  }
  return count ? sum / count : 0
}

const looksLikeHeart = (mask: Uint8Array, size: number): boolean => {
  let minX = size, maxX = 0, minY = size, maxY = 0
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const x = i % size
    const y = (i / size) | 0
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const w = maxX - minX + 1
  const h = maxY - minY + 1
  if (w < 12 || h < 12) return false
  const topAt = (ratioX: number) => {
    const x = Math.max(0, Math.min(size - 1, Math.round(minX + w * ratioX)))
    for (let y = minY; y <= maxY; y++) if (mask[y * size + x]) return y
    return maxY
  }
  const left = topAt(0.25)
  const center = topAt(0.5)
  const right = topAt(0.75)
  const notch = center - Math.max(left, right)
  return notch > h * 0.025 && left < minY + h * 0.25 && right < minY + h * 0.25
}

export const analyzeCutout = (
  source: Uint8ClampedArray,
  width: number,
  height: number,
  rawProbability: Float32Array,
  inputSize: number,
  manifest: Pick<CutoutModelManifest, 'version' | 'acceptThreshold'>,
  elapsedMs = 0,
  includePixels = true,
): CutoutWorkerOutcome => {
  const size = inputSize
  if (rawProbability.length !== size * size || source.length !== width * height * 4) {
    throw new Error('抠图模型输出尺寸不匹配')
  }
  const components = largestForegroundComponent(rawProbability, size)
  const area = components.mask.reduce((sum, value) => sum + value, 0)
  const areaFraction = area / (size * size)
  if (area === 0 || areaFraction < 0.006) {
    return { kind: 'empty', reason: area === 0 ? 'no-subject' : 'too-small', modelVersion: manifest.version, elapsedMs }
  }
  let minMaskX = size, maxMaskX = -1, minMaskY = size, maxMaskY = -1
  for (let i = 0; i < components.mask.length; i++) {
    if (!components.mask[i]) continue
    const x = i % size
    const y = (i / size) | 0
    if (x < minMaskX) minMaskX = x
    if (x > maxMaskX) maxMaskX = x
    if (y < minMaskY) minMaskY = y
    if (y > maxMaskY) maxMaskY = y
  }
  const componentBounds = {
    x: minMaskX / size, y: minMaskY / size,
    width: (maxMaskX - minMaskX + 1) / size, height: (maxMaskY - minMaskY + 1) / size,
  }
  const probability = new Float32Array(size * size)
  for (let i = 0; i < probability.length; i++) probability[i] = components.mask[i] ? Math.max(rawProbability[i] ?? 0, 0.999) : 0
  // Keep soft boundary values from the model. Filled holes/deep interior remain 1.
  for (let i = 0; i < probability.length; i++) {
    if (components.mask[i] && (rawProbability[i] ?? 0) > 0.04) probability[i] = rawProbability[i]!
  }
  const ellipse = fitEllipse(components.mask, size, width, height)
  const ellipseIou = ellipse ? ellipseIntersection(components.mask, size, width, height, ellipse) : 0
  // Frame selection only needs a geometric hypothesis, not a pixel-perfect
  // alpha matte. A photographed oval on a stand can have a small connected
  // reflection outside the rim: it lowers mask IoU but the robust ellipse fit
  // still describes the badge itself. Keep the stricter alpha threshold for
  // legacy pixel export, and admit a lower geometric fit only for frame mode.
  const ellipseAxisRatio = ellipse ? Math.min(ellipse.rx, ellipse.ry) / Math.max(ellipse.rx, ellipse.ry) : 1
  const rectangle = ellipseIou >= 0.985 ? null : findMinimumAreaRectangle(components.mask, size, width, height)
  const rectangleExplainsRim = Boolean(rectangle && rectangle.fitIou >= 0.94 && rectangle.fitIou >= ellipseIou - 0.02)
  const looseElongatedFit = !includePixels && ellipseIou >= 0.9 && ellipseAxisRatio < 0.93 && !rectangleExplainsRim
  const ellipseFitAccepted = ellipseIou >= 0.985 || looseElongatedFit
  let geometry: CutoutGeometry = { kind: 'guided', fitIou: null, bounds: componentBounds }
  let alpha: Float32Array | null = null
  let shape: CutoutShape = 'freeform'
  if (ellipse && ellipseFitAccepted) {
    geometry = {
      kind: 'ellipse', fitIou: ellipseIou, centerX: ellipse.centerX, centerY: ellipse.centerY,
      radiusX: ellipse.rx, radiusY: ellipse.ry, rotation: ellipse.rotation,
      bounds: componentBounds,
    }
    const axisRatio = Math.min(ellipse.rx, ellipse.ry) / Math.max(ellipse.rx, ellipse.ry)
    shape = axisRatio >= 0.985 ? 'circle' : 'ellipse'
    if (includePixels) alpha = ellipseAlpha(width, height, ellipse)
  } else if (rectangle && rectangle.fitIou >= 0.988 && rectangle.cornerSupport >= 1) {
    geometry = { kind: 'rectangle', fitIou: rectangle.fitIou, polygon: rectangle.polygon, bounds: componentBounds }
    shape = 'rectangle'
    if (includePixels) alpha = polygonAlpha(width, height, rectangle.polygon)
  } else {
    if (includePixels) alpha = guidedFullResolutionAlpha(probability, size, source, width, height)
    if (rectangle && rectangle.fitIou >= 0.96) shape = 'rectangle'
    else if (ellipse && ellipseIou >= 0.94) shape = Math.min(ellipse.rx, ellipse.ry) / Math.max(ellipse.rx, ellipse.ry) >= 0.985 ? 'circle' : 'ellipse'
    else shape = looksLikeHeart(components.mask, size) ? 'heart' : 'freeform'
  }
  const certainty = maskCertainty(probability, components.mask, size)
  const snapped = geometry.kind !== 'guided'
  let confidence = snapped
    ? clamp01(0.94 + 0.06 * Math.max(0, Math.min(1, geometry.fitIou ?? 0)))
    : clamp01(0.2 + 0.78 * certainty)
  const issues: CutoutIssue[] = []
  // A validated ellipse/rectangle explains the visible rim even when the
  // original product render was tightly cropped at the frame. Only fallback
  // contours (heart/freeform) lack a safe extrapolation and need review.
  const clippedRisk = components.touchesFrame && !snapped
  if (components.secondRatio > 0.16) issues.push('multiple-subjects')
  if (areaFraction < 0.015) issues.push('small-subject')
  if (areaFraction > 0.94) issues.push('subject-fills-frame')
  if (clippedRisk) issues.push('clipped-subject')
  if (looseElongatedFit && ellipseIou < 0.97 && !issues.includes('weak-edges')) issues.push('weak-edges')
  if (!snapped && certainty < 0.72) issues.push('weak-edges')
  if (shape === 'heart') issues.push('experimental-heart')
  if (components.secondRatio > 0.16) confidence *= 0.68
  if (clippedRisk) confidence *= 0.82
  confidence = clamp01(confidence)
  const rgba = includePixels && alpha ? applyAlphaAndCleanEdges(source, alpha, width, height) : new Uint8ClampedArray(0)
  return {
    kind: 'ok', status: confidence >= manifest.acceptThreshold && issues.length === 0 ? 'accepted' : 'review',
    shape, confidence, issues, geometry, width, height, rgba, modelVersion: manifest.version, elapsedMs,
    metrics: {
      areaFraction, secondSubjectRatio: components.secondRatio, modelCertainty: certainty,
      subjectTouchesFrame: components.touchesFrame,
    },
  }
}

export const rgbaToPngBlob = async (rgba: Uint8ClampedArray, width: number, height: number): Promise<Blob> => {
  const pixels = new Uint8ClampedArray(rgba.length)
  pixels.set(rgba)
  const imageData = new ImageData(pixels, width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('当前浏览器无法创建透明画布')
  context.putImageData(imageData, 0, 0)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('透明 PNG 编码失败')
  return blob
}
