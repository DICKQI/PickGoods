import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_HEART_NOTCH_ROUNDNESS,
  DEFAULT_HEART_TIP_ROUNDNESS,
  getHeartBounds,
  getHeartPathDefinition,
  getHeartPathGeometry,
  getHeartSvgPath,
  getPolygonPathDefinition,
  getPolygonPoints,
  getPolygonSvgPath,
  getPolygonSvgPoints,
  normalizeHeartRoundness,
  snapPolygonRotation,
  traceHeartPath,
  tracePolygonPath,
} from '@/views/goods-form/imageShape'

interface SampledPoint {
  x: number
  y: number
}

const sampleHeartPath = (options: { tipRoundness?: number; notchRoundness?: number }) => {
  const geometry = getHeartPathGeometry(options)
  const points: SampledPoint[] = []
  let current = geometry.start

  for (const command of geometry.commands) {
    for (let step = 1; step <= 24; step += 1) {
      const t = step / 24
      const inv = 1 - t
      if (command.kind === 'cubic') {
        const a = inv * inv * inv
        const b = 3 * inv * inv * t
        const c = 3 * inv * t * t
        const d = t * t * t
        points.push({
          x: a * current.x + b * command.control1.x + c * command.control2.x + d * command.end.x,
          y: a * current.y + b * command.control1.y + c * command.control2.y + d * command.end.y,
        })
      } else {
        const a = inv * inv
        const b = 2 * inv * t
        const c = t * t
        points.push({
          x: a * current.x + b * command.control.x + c * command.end.x,
          y: a * current.y + b * command.control.y + c * command.end.y,
        })
      }
    }
    current = command.end
  }

  return points
}

describe('imageShape', () => {
  it('心形百分比在画布内居中并限制到 30–100', () => {
    expect(getHeartBounds(200, 100, 50, 80)).toEqual({
      x: 50,
      y: 10,
      width: 100,
      height: 80,
    })
    expect(getHeartBounds(200, 100, 10, 120)).toEqual({
      x: 70,
      y: 0,
      width: 60,
      height: 100,
    })
  })

  it('SVG 路径随宽高百分比缩放且始终闭合', () => {
    const sharp = { tipRoundness: 0, notchRoundness: 0 }
    const full = getHeartSvgPath(100, 100, sharp)
    const narrow = getHeartSvgPath(50, 80, sharp)

    expect(full).toContain('M 0.5 1')
    expect(full.endsWith('Z')).toBe(true)
    expect(narrow).not.toBe(full)
    expect(narrow).toContain('M 0.5 0.9')
  })

  it('Canvas 路径使用同一组归一化曲线', () => {
    const context = {
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      closePath: vi.fn(),
    } as unknown as CanvasRenderingContext2D
    const path = getHeartPathDefinition()

    traceHeartPath(context, { x: 0, y: 0, width: 100, height: 100 }, { tipRoundness: 0, notchRoundness: 0 })

    expect(context.moveTo).toHaveBeenCalledWith(
      path.start.x * 100,
      path.start.y * 100,
    )
    expect(context.bezierCurveTo).toHaveBeenCalledTimes(path.curves.length)
    expect(context.closePath).toHaveBeenCalledOnce()
  })

  it('两个圆角都为 0 时与原心形定义完全一致', () => {
    const geometry = getHeartPathGeometry({ tipRoundness: 0, notchRoundness: 0 })
    const definition = getHeartPathDefinition()

    expect(geometry.start).toEqual({ ...definition.start })
    expect(geometry.commands).toHaveLength(definition.curves.length)
    expect(geometry.commands.map(command => (
      command.kind === 'cubic'
        ? { control1: command.control1, control2: command.control2, end: command.end }
        : null
    ))).toEqual(definition.curves)
  })

  it('默认圆角把底部与凹口都换成二次贝塞尔圆角', () => {
    const geometry = getHeartPathGeometry()
    const quadratic = geometry.commands.filter(command => command.kind === 'quadratic')
    const cubic = geometry.commands.filter(command => command.kind === 'cubic')

    expect(quadratic).toHaveLength(2)
    expect(cubic).toHaveLength(6)
    expect(geometry.start).not.toEqual({ ...getHeartPathDefinition().start })

    const rounded = getHeartSvgPath(100, 100)
    const sharp = { tipRoundness: 0, notchRoundness: 0 }
    expect(rounded).not.toBe(getHeartSvgPath(100, 100, sharp))
    expect(rounded).toContain('Q')
    expect(rounded.endsWith('Z')).toBe(true)
  })

  it('底部与凹口可以各自单独圆角', () => {
    const tipOnly = getHeartPathGeometry({ tipRoundness: 60, notchRoundness: 0 })
    const notchOnly = getHeartPathGeometry({ tipRoundness: 0, notchRoundness: 60 })

    expect(tipOnly.commands).toHaveLength(7)
    expect(notchOnly.commands).toHaveLength(7)
    expect(tipOnly.commands.filter(command => command.kind === 'quadratic')).toHaveLength(1)
    expect(notchOnly.commands.filter(command => command.kind === 'quadratic')).toHaveLength(1)
    expect(tipOnly.start).not.toEqual({ ...getHeartPathDefinition().start })
    expect(notchOnly.start).toEqual({ ...getHeartPathDefinition().start })
  })

  it('底部圆角越大，圆角起点越远离底尖', () => {
    const smallStart = getHeartPathGeometry({ tipRoundness: 20, notchRoundness: 0 }).start
    const largeStart = getHeartPathGeometry({ tipRoundness: 100, notchRoundness: 0 }).start

    expect(largeStart.y).toBeLessThan(smallStart.y)
    expect(largeStart.y).toBeLessThan(1)
  })

  it('圆角后的心形仍左右对称', () => {
    for (const roundness of [0, 20, 60, 100]) {
      const points = sampleHeartPath({ tipRoundness: roundness, notchRoundness: roundness })
      const worst = points.reduce((max, point) => {
        const mirrored = { x: 1 - point.x, y: point.y }
        const nearest = points.reduce((best, candidate) => (
          Math.min(best, Math.hypot(candidate.x - mirrored.x, candidate.y - mirrored.y))
        ), Number.POSITIVE_INFINITY)
        return Math.max(max, nearest)
      }, 0)

      expect(worst).toBeLessThan(0.01)
    }
  })

  it('圆角只改动两个尖角附近的子段', () => {
    const classic = getHeartPathGeometry({ tipRoundness: 0, notchRoundness: 0 }).commands
    const rounded = getHeartPathGeometry().commands

    expect(rounded).toHaveLength(8)
    expect(rounded[1]).toEqual(classic[1])
    expect(rounded[5]).toEqual(classic[4])
  })

  it('Canvas 圆角路径调用 6 次三次曲线与 2 次二次曲线', () => {
    const context = {
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      bezierCurveTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
    } as unknown as CanvasRenderingContext2D

    traceHeartPath(
      context,
      { x: 0, y: 0, width: 100, height: 100 },
      { tipRoundness: DEFAULT_HEART_TIP_ROUNDNESS, notchRoundness: DEFAULT_HEART_NOTCH_ROUNDNESS },
    )

    expect(context.bezierCurveTo).toHaveBeenCalledTimes(6)
    expect(context.quadraticCurveTo).toHaveBeenCalledTimes(2)
  })

  it('最大圆润度下所有路径点仍在单位画布内', () => {
    const xs: number[] = []
    const ys: number[] = []
    const context = {
      beginPath: vi.fn(),
      moveTo: (x: number, y: number) => { xs.push(x); ys.push(y) },
      bezierCurveTo: (c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) => {
        xs.push(c1x, c2x, x)
        ys.push(c1y, c2y, y)
      },
      quadraticCurveTo: (cx: number, cy: number, x: number, y: number) => {
        xs.push(cx, x)
        ys.push(cy, y)
      },
      closePath: vi.fn(),
    } as unknown as CanvasRenderingContext2D

    traceHeartPath(context, { x: 0, y: 0, width: 100, height: 100 }, { tipRoundness: 100, notchRoundness: 100 })

    expect(Math.min(...xs)).toBe(0)
    expect(Math.max(...xs)).toBe(100)
    expect(Math.min(...ys)).toBeCloseTo(4)
    expect(Math.max(...ys)).toBeCloseTo(100)
    expect(xs.every(value => value >= 0 && value <= 100)).toBe(true)
    expect(ys.every(value => value >= 0 && value <= 100)).toBe(true)
  })

  it('圆润度归一化到 0 至 100 且非有限值回退默认', () => {
    expect(normalizeHeartRoundness(-10, 60)).toBe(0)
    expect(normalizeHeartRoundness(150, 60)).toBe(100)
    expect(normalizeHeartRoundness(Number.NaN, 60)).toBe(60)
    expect(normalizeHeartRoundness(Number.POSITIVE_INFINITY, 40)).toBe(40)
  })
  it('多边形支持 3–8 个归一化顶点', () => {
    for (let sides = 3; sides <= 8; sides += 1) {
      const points = getPolygonPoints(sides, 0)
      expect(points).toHaveLength(sides)
      expect(Math.min(...points.map(point => point.x))).toBeCloseTo(0)
      expect(Math.max(...points.map(point => point.x))).toBeCloseTo(1)
      expect(Math.min(...points.map(point => point.y))).toBeCloseTo(0)
      expect(Math.max(...points.map(point => point.y))).toBeCloseTo(1)
    }
  })

  it('多边形旋转接近直角时吸附', () => {
    expect(snapPolygonRotation(88)).toBe(90)
    expect(snapPolygonRotation(-87)).toBe(-90)
    expect(snapPolygonRotation(-179)).toBe(-180)
    expect(snapPolygonRotation(45)).toBe(45)
  })

  it('SVG 与 Canvas 多边形使用同一组点', () => {
    const context = {
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      quadraticCurveTo: vi.fn(),
      closePath: vi.fn(),
    } as unknown as CanvasRenderingContext2D

    tracePolygonPath(context, 200, 100, 5, 45)

    expect(context.moveTo).toHaveBeenCalledTimes(1)
    expect(context.lineTo).toHaveBeenCalledTimes(4)
    expect(context.closePath).toHaveBeenCalledOnce()
    expect(getPolygonSvgPoints(5, 45)).toContain('%')
  })

  it('多边形圆角路径替换顶点并保持首尾闭合', () => {
    const straight = getPolygonSvgPath(6, 0, 0)
    const rounded = getPolygonSvgPath(6, 0, 20)
    const corners = getPolygonPathDefinition(6, 0, 20)

    expect(rounded).toContain(' Q ')
    expect(rounded.endsWith('Z')).toBe(true)
    expect(rounded).not.toBe(straight)
    expect(corners[0]?.start).not.toEqual(corners[0]?.control)
    expect(corners[0]?.end).not.toEqual(corners[0]?.control)
  })
})
