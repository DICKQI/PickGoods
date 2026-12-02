export const MIN_HEART_DIMENSION_PERCENT = 30
export const MAX_HEART_DIMENSION_PERCENT = 100
export const MIN_HEART_ROUNDNESS = 0
export const MAX_HEART_ROUNDNESS = 100
/**
 * 默认圆角。底部尖角与凹口分开控制：两者相邻边长度相差近 3 倍，
 * 共用一个滑块会出现「凹口早就圆到顶、底部几乎没变化」的情况。
 */
export const DEFAULT_HEART_TIP_ROUNDNESS = 60
export const DEFAULT_HEART_NOTCH_ROUNDNESS = 60
/**
 * 圆角按「自己那两条边的长度」等比裁剪：100% 时单边最多裁掉 45%。
 * 两个滑杆都能用满行程，不会提前饱和。
 */
const HEART_MAX_TRIM_FRACTION = 0.45
export const MIN_POLYGON_SIDES = 3
export const MAX_POLYGON_SIDES = 8
export const POLYGON_ROTATION_SNAP_THRESHOLD = 3
export const POLYGON_ROTATION_SNAP_ANGLES = [-180, -90, 0, 90, 180]

export interface ShapeBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface ShapePoint {
  x: number
  y: number
}

export interface PolygonPathCorner {
  start: ShapePoint
  control: ShapePoint
  end: ShapePoint
}

interface HeartPathPoint {
  x: number
  y: number
}

interface HeartPathCurve {
  control1: HeartPathPoint
  control2: HeartPathPoint
  end: HeartPathPoint
}

export interface HeartPathDefinition {
  start: HeartPathPoint
  curves: HeartPathCurve[]
}

export type HeartPathCommand =
  | { kind: 'cubic'; control1: ShapePoint; control2: ShapePoint; end: ShapePoint }
  | { kind: 'quadratic'; control: ShapePoint; end: ShapePoint }

export interface HeartPathGeometry {
  start: ShapePoint
  commands: HeartPathCommand[]
}

export interface HeartRoundnessOptions {
  tipRoundness?: number
  notchRoundness?: number
}

const HEART_PATH: HeartPathDefinition = {
  start: { x: 0.5, y: 1 },
  curves: [
    {
      control1: { x: 0.43, y: 0.88 },
      control2: { x: 0.08, y: 0.69 },
      end: { x: 0.04, y: 0.4 },
    },
    {
      control1: { x: 0, y: 0.18 },
      control2: { x: 0.14, y: 0.04 },
      end: { x: 0.31, y: 0.04 },
    },
    {
      control1: { x: 0.42, y: 0.04 },
      control2: { x: 0.48, y: 0.1 },
      end: { x: 0.5, y: 0.2 },
    },
    {
      control1: { x: 0.52, y: 0.1 },
      control2: { x: 0.58, y: 0.04 },
      end: { x: 0.69, y: 0.04 },
    },
    {
      control1: { x: 0.86, y: 0.04 },
      control2: { x: 1, y: 0.18 },
      end: { x: 0.96, y: 0.4 },
    },
    {
      control1: { x: 0.92, y: 0.69 },
      control2: { x: 0.57, y: 0.88 },
      end: { x: 0.5, y: 1 },
    },
  ],
}

const clampHeartPercent = (value: number) => {
  const safeValue = Number.isFinite(value) ? value : MAX_HEART_DIMENSION_PERCENT
  return Math.max(MIN_HEART_DIMENSION_PERCENT, Math.min(MAX_HEART_DIMENSION_PERCENT, safeValue))
}

export const normalizeHeartRoundness = (value: number, fallback: number) => {
  if (!Number.isFinite(value)) return fallback
  return Math.max(MIN_HEART_ROUNDNESS, Math.min(MAX_HEART_ROUNDNESS, value))
}

const formatPathNumber = (value: number) => Number(value.toFixed(6)).toString()

const clampUnit = (value: number) => Math.max(0, Math.min(1, value))

const mapPoint = (
  point: HeartPathPoint,
  bounds: ShapeBounds,
): HeartPathPoint => ({
  x: bounds.x + point.x * bounds.width,
  y: bounds.y + point.y * bounds.height,
})

export const getHeartBounds = (
  width: number,
  height: number,
  widthPercent = MAX_HEART_DIMENSION_PERCENT,
  heightPercent = MAX_HEART_DIMENSION_PERCENT,
): ShapeBounds => {
  const safeWidth = Math.max(1, Number.isFinite(width) ? width : 1)
  const safeHeight = Math.max(1, Number.isFinite(height) ? height : 1)
  const boundedWidth = safeWidth * (clampHeartPercent(widthPercent) / 100)
  const boundedHeight = safeHeight * (clampHeartPercent(heightPercent) / 100)

  return {
    x: (safeWidth - boundedWidth) / 2,
    y: (safeHeight - boundedHeight) / 2,
    width: boundedWidth,
    height: boundedHeight,
  }
}

export const normalizePolygonSides = (value: number) => {
  const rounded = Number.isFinite(value) ? Math.round(value) : MIN_POLYGON_SIDES
  return Math.max(MIN_POLYGON_SIDES, Math.min(MAX_POLYGON_SIDES, rounded))
}

export const normalizePolygonRotation = (value: number) => {
  if (!Number.isFinite(value)) return 0
  let normalized = value % 360
  if (normalized > 180) normalized -= 360
  if (normalized < -180) normalized += 360
  return normalized
}

export const snapPolygonRotation = (
  value: number,
  threshold = POLYGON_ROTATION_SNAP_THRESHOLD,
) => {
  const normalized = normalizePolygonRotation(value)
  const safeThreshold = Math.max(0, Number.isFinite(threshold) ? threshold : 0)

  for (const angle of POLYGON_ROTATION_SNAP_ANGLES) {
    if (Math.abs(normalized - angle) <= safeThreshold) return angle
  }
  return normalized
}

export const getPolygonPoints = (
  sides: number,
  rotation = 0,
): ShapePoint[] => {
  const sideCount = normalizePolygonSides(sides)
  const rotationRadians = (normalizePolygonRotation(rotation) * Math.PI) / 180
  const rawPoints = Array.from({ length: sideCount }, (_, index) => {
    const angle = -Math.PI / 2 + rotationRadians + (index * Math.PI * 2) / sideCount
    return {
      x: Math.cos(angle),
      y: Math.sin(angle),
    }
  })

  const xValues = rawPoints.map((point) => point.x)
  const yValues = rawPoints.map((point) => point.y)
  const minX = Math.min(...xValues)
  const maxX = Math.max(...xValues)
  const minY = Math.min(...yValues)
  const maxY = Math.max(...yValues)
  const width = Math.max(Number.EPSILON, maxX - minX)
  const height = Math.max(Number.EPSILON, maxY - minY)

  return rawPoints.map((point) => ({
    x: clampUnit((point.x - minX) / width),
    y: clampUnit((point.y - minY) / height),
  }))
}

export const getPolygonSvgPoints = (
  sides: number,
  rotation = 0,
) => getPolygonPoints(sides, rotation)
  .map((point) => (
    `${formatPathNumber(point.x * 100)}% ${formatPathNumber(point.y * 100)}%`
  ))
  .join(', ')

export const getPolygonPathDefinition = (
  sides: number,
  rotation = 0,
  cornerRadiusPercent = 0,
): PolygonPathCorner[] => {
  const points = getPolygonPoints(sides, rotation)
  const pointCount = points.length
  const radiusPercent = Math.max(0, Math.min(50, Number.isFinite(cornerRadiusPercent)
    ? cornerRadiusPercent
    : 0))

  return points.map((point, index) => {
    const previous = points[(index - 1 + pointCount) % pointCount]!
    const next = points[(index + 1) % pointCount]!
    const toPrevious = {
      x: previous.x - point.x,
      y: previous.y - point.y,
    }
    const toNext = {
      x: next.x - point.x,
      y: next.y - point.y,
    }
    const previousLength = Math.hypot(toPrevious.x, toPrevious.y)
    const nextLength = Math.hypot(toNext.x, toNext.y)
    const safePreviousLength = Math.max(Number.EPSILON, previousLength)
    const safeNextLength = Math.max(Number.EPSILON, nextLength)
    const cornerOffset = Math.min(previousLength, nextLength) * (radiusPercent / 100)

    return {
      start: {
        x: point.x + (toPrevious.x / safePreviousLength) * cornerOffset,
        y: point.y + (toPrevious.y / safePreviousLength) * cornerOffset,
      },
      control: { ...point },
      end: {
        x: point.x + (toNext.x / safeNextLength) * cornerOffset,
        y: point.y + (toNext.y / safeNextLength) * cornerOffset,
      },
    }
  })
}

export const getPolygonSvgPath = (
  sides: number,
  rotation = 0,
  cornerRadiusPercent = 0,
) => {
  const corners = getPolygonPathDefinition(sides, rotation, cornerRadiusPercent)
  const first = corners[0]
  if (!first) return ''

  const commands = [
    `M ${formatPathNumber(first.start.x)} ${formatPathNumber(first.start.y)}`,
  ]

  corners.forEach((corner, index) => {
    const nextCorner = corners[(index + 1) % corners.length]
    commands.push(
      `Q ${formatPathNumber(corner.control.x)} ${formatPathNumber(corner.control.y)} `
      + `${formatPathNumber(corner.end.x)} ${formatPathNumber(corner.end.y)}`,
    )
    if (nextCorner && index < corners.length - 1) {
      commands.push(
        `L ${formatPathNumber(nextCorner.start.x)} ${formatPathNumber(nextCorner.start.y)}`,
      )
    }
  })

  commands.push('Z')
  return commands.join(' ')
}

export const tracePolygonPath = (
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  sides: number,
  rotation = 0,
  cornerRadiusPercent = 0,
) => {
  const safeWidth = Math.max(1, Number.isFinite(width) ? width : 1)
  const safeHeight = Math.max(1, Number.isFinite(height) ? height : 1)
  const corners = getPolygonPathDefinition(sides, rotation, cornerRadiusPercent)
  const first = corners[0]
  if (!first) return

  context.beginPath()
  context.moveTo(first.start.x * safeWidth, first.start.y * safeHeight)
  corners.forEach((corner, index) => {
    const nextCorner = corners[(index + 1) % corners.length]
    context.quadraticCurveTo(
      corner.control.x * safeWidth,
      corner.control.y * safeHeight,
      corner.end.x * safeWidth,
      corner.end.y * safeHeight,
    )
    if (nextCorner && index < corners.length - 1) {
      context.lineTo(
        nextCorner.start.x * safeWidth,
        nextCorner.start.y * safeHeight,
      )
    }
  })
  context.closePath()
}

interface HeartCubicSegment {
  points: [ShapePoint, ShapePoint, ShapePoint, ShapePoint]
}

const getHeartCubicSegments = (): HeartCubicSegment[] => {
  const segments: HeartCubicSegment[] = []
  let previous: ShapePoint = { ...HEART_PATH.start }

  for (const curve of HEART_PATH.curves) {
    segments.push({
      points: [
        { ...previous },
        { ...curve.control1 },
        { ...curve.control2 },
        { ...curve.end },
      ],
    })
    previous = curve.end
  }

  return segments
}

const lerpPoint = (from: ShapePoint, to: ShapePoint, t: number): ShapePoint => ({
  x: from.x + (to.x - from.x) * t,
  y: from.y + (to.y - from.y) * t,
})

const evaluateCubic = (segment: HeartCubicSegment, t: number): ShapePoint => {
  const [p0, p1, p2, p3] = segment.points
  const first = lerpPoint(p0, p1, t)
  const second = lerpPoint(p1, p2, t)
  const third = lerpPoint(p2, p3, t)
  return lerpPoint(lerpPoint(first, second, t), lerpPoint(second, third, t), t)
}

const splitCubic = (segment: HeartCubicSegment, t: number) => {
  const [p0, p1, p2, p3] = segment.points
  const p01 = lerpPoint(p0, p1, t)
  const p12 = lerpPoint(p1, p2, t)
  const p23 = lerpPoint(p2, p3, t)
  const p012 = lerpPoint(p01, p12, t)
  const p123 = lerpPoint(p12, p23, t)
  const middle = lerpPoint(p012, p123, t)
  const left: HeartCubicSegment = { points: [p0, p01, p012, middle] }
  const right: HeartCubicSegment = { points: [middle, p123, p23, p3] }

  return { left, right }
}

const getCubicArcLength = (segment: HeartCubicSegment, t: number) => {
  const steps = 64
  let total = 0
  let previous = evaluateCubic(segment, 0)

  for (let index = 1; index <= steps; index += 1) {
    const current = evaluateCubic(segment, (t * index) / steps)
    total += Math.hypot(current.x - previous.x, current.y - previous.y)
    previous = current
  }

  return total
}

const getParamAtArcLength = (segment: HeartCubicSegment, distance: number) => {
  if (!(distance > 0)) return 0

  const total = getCubicArcLength(segment, 1)
  if (distance >= total) return 1

  let low = 0
  let high = 1
  for (let index = 0; index < 50; index += 1) {
    const middle = (low + high) / 2
    if (getCubicArcLength(segment, middle) < distance) {
      low = middle
    } else {
      high = middle
    }
  }

  return (low + high) / 2
}


/**
 * 心形路径几何。
 *
 * 底部尖角与凹口各自按「自己相邻两条边的弧长」等比裁剪：0 = 原尖角心形，
 * 大于 0 时只裁掉尖角附近的子段，其余曲线逐点不变，两个切点之间用二次贝塞尔
 * （控制点 = 原尖点）接上并保持切线连续。
 *
 * 圆角在单位空间计算，宽高百分比不同时圆角在设备空间会略呈椭圆（已知且可接受）。
 */
export const getHeartPathGeometry = (
  options: HeartRoundnessOptions = {},
): HeartPathGeometry => {
  const segments = getHeartCubicSegments()
  const [
    tipOutgoingSegment,
    secondSegment,
    notchIncomingSegment,
    notchOutgoingSegment,
    fifthSegment,
    tipIncomingSegment,
  ] = segments
  const classicStart: ShapePoint = { ...HEART_PATH.start }

  if (
    !tipOutgoingSegment || !secondSegment || !notchIncomingSegment
    || !notchOutgoingSegment || !fifthSegment || !tipIncomingSegment
  ) {
    return { start: classicStart, commands: [] }
  }

  const tipRoundness = normalizeHeartRoundness(
    options.tipRoundness ?? DEFAULT_HEART_TIP_ROUNDNESS,
    DEFAULT_HEART_TIP_ROUNDNESS,
  )
  const notchRoundness = normalizeHeartRoundness(
    options.notchRoundness ?? DEFAULT_HEART_NOTCH_ROUNDNESS,
    DEFAULT_HEART_NOTCH_ROUNDNESS,
  )

  if (tipRoundness <= MIN_HEART_ROUNDNESS && notchRoundness <= MIN_HEART_ROUNDNESS) {
    return {
      start: classicStart,
      commands: segments.map((segment) => ({
        kind: 'cubic' as const,
        control1: { ...segment.points[1] },
        control2: { ...segment.points[2] },
        end: { ...segment.points[3] },
      })),
    }
  }

  // 每个角按自己两条边的较短者等比裁边，两个滑杆的行程都能用满，不会提前饱和。
  const getTrimDistance = (
    roundness: number,
    incoming: HeartCubicSegment,
    outgoing: HeartCubicSegment,
  ) => {
    if (roundness <= MIN_HEART_ROUNDNESS) return 0
    const shortestEdge = Math.min(
      getCubicArcLength(incoming, 1),
      getCubicArcLength(outgoing, 1),
    )
    return (roundness / 100) * HEART_MAX_TRIM_FRACTION * shortestEdge
  }

  const tipDistance = getTrimDistance(tipRoundness, tipIncomingSegment, tipOutgoingSegment)
  const notchDistance = getTrimDistance(
    notchRoundness,
    notchIncomingSegment,
    notchOutgoingSegment,
  )

  // 裁剪距离都从顶点量起：起点就是顶点的段按 distance 裁，终点是顶点的段要按
  // 「总弧长 - distance」裁 —— 否则会整条裁掉，心形左右就不对称了。
  const trimFromStart = (segment: HeartCubicSegment, distance: number) => (
    distance > 0
      ? splitCubic(segment, getParamAtArcLength(segment, distance)).right
      : segment
  )
  const trimFromEnd = (segment: HeartCubicSegment, distance: number) => (
    distance > 0
      ? splitCubic(
        segment,
        getParamAtArcLength(segment, getCubicArcLength(segment, 1) - distance),
      ).left
      : segment
  )

  const tipOutgoing = trimFromStart(tipOutgoingSegment, tipDistance)
  const tipIncoming = trimFromEnd(tipIncomingSegment, tipDistance)
  const notchIncoming = trimFromEnd(notchIncomingSegment, notchDistance)
  const notchOutgoing = trimFromStart(notchOutgoingSegment, notchDistance)

  const commands: HeartPathCommand[] = []
  const pushCubic = (segment: HeartCubicSegment) => {
    commands.push({
      kind: 'cubic',
      control1: { ...segment.points[1] },
      control2: { ...segment.points[2] },
      end: { ...segment.points[3] },
    })
  }

  pushCubic(tipOutgoing)
  pushCubic(secondSegment)
  pushCubic(notchIncoming)
  if (notchDistance > 0) {
    commands.push({
      kind: 'quadratic',
      control: { ...notchIncomingSegment.points[3] },
      end: { ...notchOutgoing.points[0] },
    })
  }
  pushCubic(notchOutgoing)
  pushCubic(fifthSegment)
  pushCubic(tipIncoming)
  if (tipDistance > 0) {
    commands.push({
      kind: 'quadratic',
      control: { ...tipOutgoingSegment.points[0] },
      end: { ...tipOutgoing.points[0] },
    })
  }

  return {
    start: tipDistance > 0 ? tipOutgoing.points[0] : classicStart,
    commands,
  }
}
export const getHeartPathDefinition = (): HeartPathDefinition => ({
  start: { ...HEART_PATH.start },
  curves: HEART_PATH.curves.map((curve) => ({
    control1: { ...curve.control1 },
    control2: { ...curve.control2 },
    end: { ...curve.end },
  })),
})

export const getHeartSvgPath = (
  widthPercent = MAX_HEART_DIMENSION_PERCENT,
  heightPercent = MAX_HEART_DIMENSION_PERCENT,
  options: HeartRoundnessOptions = {},
): string => {
  const bounds = getHeartBounds(1, 1, widthPercent, heightPercent)
  const geometry = getHeartPathGeometry(options)
  const start = mapPoint(geometry.start, bounds)
  const commands = [
    `M ${formatPathNumber(start.x)} ${formatPathNumber(start.y)}`,
  ]

  for (const command of geometry.commands) {
    if (command.kind === 'quadratic') {
      const control = mapPoint(command.control, bounds)
      const end = mapPoint(command.end, bounds)
      commands.push(
        `Q ${formatPathNumber(control.x)} ${formatPathNumber(control.y)} `
        + `${formatPathNumber(end.x)} ${formatPathNumber(end.y)}`,
      )
      continue
    }

    const control1 = mapPoint(command.control1, bounds)
    const control2 = mapPoint(command.control2, bounds)
    const end = mapPoint(command.end, bounds)
    commands.push(
      `C ${formatPathNumber(control1.x)} ${formatPathNumber(control1.y)} `
      + `${formatPathNumber(control2.x)} ${formatPathNumber(control2.y)} `
      + `${formatPathNumber(end.x)} ${formatPathNumber(end.y)}`,
    )
  }

  commands.push('Z')
  return commands.join(' ')
}

export const traceHeartPath = (
  context: CanvasRenderingContext2D,
  bounds: ShapeBounds,
  options: HeartRoundnessOptions = {},
) => {
  const geometry = getHeartPathGeometry(options)
  const start = mapPoint(geometry.start, bounds)
  context.beginPath()
  context.moveTo(start.x, start.y)

  for (const command of geometry.commands) {
    if (command.kind === 'quadratic') {
      const control = mapPoint(command.control, bounds)
      const end = mapPoint(command.end, bounds)
      context.quadraticCurveTo(control.x, control.y, end.x, end.y)
      continue
    }

    const control1 = mapPoint(command.control1, bounds)
    const control2 = mapPoint(command.control2, bounds)
    const end = mapPoint(command.end, bounds)
    context.bezierCurveTo(
      control1.x,
      control1.y,
      control2.x,
      control2.y,
      end.x,
      end.y,
    )
  }

  context.closePath()
}
