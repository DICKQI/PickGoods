import { describe, it, expect } from 'vitest'
import {
  createDefaultHslAdjustments,
  cloneCropSnapshot,
  normalizeCropSnapshot,
  areCropSnapshotsEqual,
  pushCropHistorySnapshot,
  moveCropHistoryBackward,
  moveCropHistoryForward,
  CROP_HISTORY_LIMIT,
  type CropEditSnapshot,
  type CropHistoryState,
  type CropFilterState,
} from '@/views/goods-form/cropHistory'

const makeDefaultFilterState = (): CropFilterState => ({
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hslAdjustments: createDefaultHslAdjustments(),
  rotation: 0,
  perspectiveHorizontal: 0,
  perspectiveVertical: 0,
})

const makeSnapshot = (overrides: Partial<CropEditSnapshot> = {}): CropEditSnapshot => ({
  selectedAspectRatio: 'free',
  filterState: makeDefaultFilterState(),
  enableRoundedRect: false,
  roundedRadius: 0,
  enableMargin: false,
  marginPercent: 0,
  heartWidthPercent: 100,
  heartHeightPercent: 100,
  heartTipRoundness: 60,
  heartNotchRoundness: 60,
  polygonSides: 3,
  polygonRotation: 0,
  cropData: null,
  cropBoxData: null,
  canvasData: null,
  ...overrides,
})

describe('createDefaultHslAdjustments', () => {
  it('7 个颜色通道全部为 0', () => {
    const hsl = createDefaultHslAdjustments()
    const keys = Object.keys(hsl) as (keyof typeof hsl)[]
    expect(keys).toHaveLength(7)
    for (const key of keys) {
      expect(hsl[key]).toEqual({ h: 0, s: 0, l: 0 })
    }
  })
})

describe('cloneCropSnapshot', () => {
  it('深拷贝 — 修改副本不影响原件', () => {
    const original = makeSnapshot({
      roundedRadius: 50,
      cropData: { x: 10, y: 20 },
    })
    const cloned = cloneCropSnapshot(original)
    cloned.roundedRadius = 999
    cloned.cropData!.x = 999
    expect(original.roundedRadius).toBe(50)
    expect(original.cropData!.x).toBe(10)
  })

  it('hslAdjustments 深拷贝', () => {
    const original = makeSnapshot()
    original.filterState.hslAdjustments.red.h = 42
    const cloned = cloneCropSnapshot(original)
    cloned.filterState.hslAdjustments.red.h = 0
    expect(original.filterState.hslAdjustments.red.h).toBe(42)
  })

  it('心形百分比独立复制', () => {
    const original = makeSnapshot({ heartWidthPercent: 75, heartHeightPercent: 85 })
    const cloned = cloneCropSnapshot(original)
    cloned.heartWidthPercent = 100
    expect(original.heartWidthPercent).toBe(75)
    expect(original.heartHeightPercent).toBe(85)
  })

  it('多边形边数与旋转独立复制', () => {
    const original = makeSnapshot({ polygonSides: 7, polygonRotation: 88 })
    const cloned = cloneCropSnapshot(original)
    cloned.polygonSides = 3
    cloned.polygonRotation = 0
    expect(original.polygonSides).toBe(7)
    expect(original.polygonRotation).toBe(88)
  })
})

describe('normalizeCropSnapshot', () => {
  it('数值四舍五入到千分位', () => {
    const snap = makeSnapshot({
      roundedRadius: 33.3336,
      marginPercent: 12.9999,
      heartWidthPercent: 73.3336,
      heartHeightPercent: 81.9999,
      heartTipRoundness: 66.6666,
      heartNotchRoundness: 33.3334,
      polygonSides: 7.6,
      polygonRotation: 89.7777,
      filterState: {
        ...makeDefaultFilterState(),
        brightness: 100.5555,
        rotation: 15.7777,
      },
    })
    const normalized = normalizeCropSnapshot(snap)
    expect(normalized.roundedRadius).toBe(33.334)
    expect(normalized.marginPercent).toBe(13)
    expect(normalized.heartWidthPercent).toBe(73.334)
    expect(normalized.heartHeightPercent).toBe(82)
    expect(normalized.heartTipRoundness).toBe(66.667)
    expect(normalized.heartNotchRoundness).toBe(33.333)
    expect(normalized.polygonSides).toBe(8)
    expect(normalized.polygonRotation).toBe(89.778)
    expect(normalized.filterState.brightness).toBe(100.556)
    expect(normalized.filterState.rotation).toBe(15.778)
  })

  it('心形百分比参与快照比较', () => {
    const a = makeSnapshot({ heartWidthPercent: 80, heartHeightPercent: 90 })
    const b = makeSnapshot({ heartWidthPercent: 80, heartHeightPercent: 70 })
    expect(areCropSnapshotsEqual(a, b)).toBe(false)
  })

  it('旧快照缺少圆角字段时回退默认值', () => {
    const legacy = makeSnapshot()
    const raw = legacy as unknown as Record<string, unknown>
    delete raw.heartTipRoundness
    delete raw.heartNotchRoundness
    const normalized = normalizeCropSnapshot(legacy)

    expect(normalized.heartTipRoundness).toBe(60)
    expect(normalized.heartNotchRoundness).toBe(60)
  })

  it('心形圆角参与快照比较', () => {
    const a = makeSnapshot({ heartTipRoundness: 60 })
    const b = makeSnapshot({ heartTipRoundness: 70 })
    const c = makeSnapshot({ heartNotchRoundness: 30 })

    expect(areCropSnapshotsEqual(a, b)).toBe(false)
    expect(areCropSnapshotsEqual(a, c)).toBe(false)
  })

  it('旧快照缺少多边形字段时使用三边和 0 度', () => {
    const legacy = makeSnapshot()
    delete (legacy as unknown as Record<string, unknown>).polygonSides
    delete (legacy as unknown as Record<string, unknown>).polygonRotation
    const normalized = normalizeCropSnapshot(legacy)
    expect(normalized.polygonSides).toBe(3)
    expect(normalized.polygonRotation).toBe(0)
  })

  it('多边形角度归一化到 -180 至 180 度', () => {
    const normalized = normalizeCropSnapshot(makeSnapshot({ polygonRotation: 270 }))
    expect(normalized.polygonRotation).toBe(-90)
  })

  it('损坏的多边形边数回退到三边', () => {
    const normalized = normalizeCropSnapshot(makeSnapshot({ polygonSides: Number.NaN }))
    expect(normalized.polygonSides).toBe(3)
  })

  it('null cropData 保持 null', () => {
    const snap = makeSnapshot({ cropData: null })
    const normalized = normalizeCropSnapshot(snap)
    expect(normalized.cropData).toBeNull()
  })
})

describe('areCropSnapshotsEqual', () => {
  it('相同快照返回 true', () => {
    const a = makeSnapshot()
    const b = makeSnapshot()
    expect(areCropSnapshotsEqual(a, b)).toBe(true)
  })

  it('不同 roundedRadius 返回 false', () => {
    const a = makeSnapshot({ roundedRadius: 10 })
    const b = makeSnapshot({ roundedRadius: 20 })
    expect(areCropSnapshotsEqual(a, b)).toBe(false)
  })

  it('微小浮点差异被归一化后相等', () => {
    const a = makeSnapshot({ roundedRadius: 10.0001 })
    const b = makeSnapshot({ roundedRadius: 10.0002 })
    // 两者归一化后都是 10
    expect(areCropSnapshotsEqual(a, b)).toBe(true)
  })

  it('null 值比较', () => {
    expect(areCropSnapshotsEqual(null, null)).toBe(true)
    expect(areCropSnapshotsEqual(null, makeSnapshot())).toBe(false)
  })
})

describe('pushCropHistorySnapshot', () => {
  it('添加到 past，清空 future', () => {
    const history: CropHistoryState = { past: [], future: [makeSnapshot()] }
    const snap = makeSnapshot({ roundedRadius: 10 })
    const result = pushCropHistorySnapshot(history, snap)
    expect(result.past).toHaveLength(1)
    expect(result.future).toEqual([])
  })

  it('重复快照不添加', () => {
    const snap = makeSnapshot()
    const history: CropHistoryState = { past: [snap], future: [] }
    const result = pushCropHistorySnapshot(history, makeSnapshot())
    expect(result.past).toHaveLength(1)
  })

  it('不同快照正常添加', () => {
    const history: CropHistoryState = { past: [makeSnapshot()], future: [] }
    const result = pushCropHistorySnapshot(history, makeSnapshot({ roundedRadius: 50 }))
    expect(result.past).toHaveLength(2)
  })

  it('历史最多保留 50 个快照', () => {
    const snapshots = Array.from({ length: CROP_HISTORY_LIMIT + 5 }, (_, index) => (
      makeSnapshot({ roundedRadius: index })
    ))
    const history: CropHistoryState = { past: snapshots, future: [] }

    const result = pushCropHistorySnapshot(history, makeSnapshot({ roundedRadius: 999 }))

    expect(result.past).toHaveLength(CROP_HISTORY_LIMIT)
    expect(result.past[0]?.roundedRadius).toBe(6)
    expect(result.past[result.past.length - 1]?.roundedRadius).toBe(999)
  })
})

describe('moveCropHistoryBackward', () => {
  it('past > 1 时：past 减少，future 增加', () => {
    const s1 = makeSnapshot({ roundedRadius: 1 })
    const s2 = makeSnapshot({ roundedRadius: 2 })
    const history: CropHistoryState = { past: [s1, s2], future: [] }
    const result = moveCropHistoryBackward(history)
    expect(result.past).toHaveLength(1)
    expect(result.future).toHaveLength(1)
  })

  it('past <= 1 时不变', () => {
    const history: CropHistoryState = { past: [makeSnapshot()], future: [] }
    const result = moveCropHistoryBackward(history)
    expect(result.past).toHaveLength(1)
    expect(result.future).toHaveLength(0)
  })
})

describe('moveCropHistoryForward', () => {
  it('future 非空时：future 减少，past 增加', () => {
    const s1 = makeSnapshot({ roundedRadius: 1 })
    const s2 = makeSnapshot({ roundedRadius: 2 })
    const history: CropHistoryState = { past: [s1], future: [s2] }
    const result = moveCropHistoryForward(history)
    expect(result.past).toHaveLength(2)
    expect(result.future).toHaveLength(0)
  })

  it('future 为空时不变', () => {
    const history: CropHistoryState = { past: [makeSnapshot()], future: [] }
    const result = moveCropHistoryForward(history)
    expect(result.past).toHaveLength(1)
    expect(result.future).toHaveLength(0)
  })
})
