import { describe, it, expect } from 'vitest'
import {
  clamp01,
  normalizeHue,
  rgbToHsl,
  hslToRgb,
  classifyHueToColorName,
  getHslAdjustmentWeights,
  isAllHslAdjustmentsZero,
  isFilterStateDefault,
  isColorFilterStateDefault,
  isTransformStateDefault,
  createDefaultFilterState,
  computeCropperStyle,
  applyHslPerColorToImageData,
  convertImageFile,
} from '@/views/goods-form/imageUtils'
import { createDefaultHslAdjustments } from '@/views/goods-form/cropHistory'

describe('convertImageFile 文件名扩展名', () => {
  it('输入已是目标格式时仍补上扩展名（回归：main_photo 无扩展名会被后端 400）', async () => {
    const input = new File([new Uint8Array([1, 2, 3])], 'main_photo', { type: 'image/png' })
    const output = await convertImageFile(input, 'image/png', 0.92, 'main_photo')
    expect(output.name).toBe('main_photo.png')
    expect(output.type).toBe('image/png')
  })

  it('jpeg 输出使用 .jpg 扩展名', async () => {
    const input = new File([new Uint8Array([1, 2, 3])], 'main_photo', { type: 'image/jpeg' })
    const output = await convertImageFile(input, 'image/jpeg', 0.92, 'main_photo')
    expect(output.name).toBe('main_photo.jpg')
    expect(output.type).toBe('image/jpeg')
  })
})

describe('clamp01', () => {
  it('负数返回 0', () => expect(clamp01(-0.5)).toBe(0))
  it('大于 1 返回 1', () => expect(clamp01(1.5)).toBe(1))
  it('NaN 返回 0', () => expect(clamp01(NaN)).toBe(0))
  it('0 返回 0', () => expect(clamp01(0)).toBe(0))
  it('1 返回 1', () => expect(clamp01(1)).toBe(1))
  it('中间值不变', () => expect(clamp01(0.5)).toBe(0.5))
})

describe('normalizeHue', () => {
  it('0 不变', () => expect(normalizeHue(0)).toBe(0))
  it('360 取模为 0', () => expect(normalizeHue(360)).toBe(0))
  it('负数加 360', () => expect(normalizeHue(-90)).toBe(270))
  it('大于 360 取模', () => expect(normalizeHue(450)).toBe(90))
  it('Infinity 返回 0', () => expect(normalizeHue(Infinity)).toBe(0))
})

describe('rgbToHsl / hslToRgb', () => {
  it('纯红 (255,0,0)', () => {
    const hsl = rgbToHsl(255, 0, 0)
    expect(hsl.h).toBeCloseTo(0, 0)
    expect(hsl.s).toBeCloseTo(1, 1)
    expect(hsl.l).toBeCloseTo(0.5, 1)
  })

  it('纯绿 (0,255,0)', () => {
    const hsl = rgbToHsl(0, 255, 0)
    expect(hsl.h).toBeCloseTo(120, 0)
  })

  it('纯蓝 (0,0,255)', () => {
    const hsl = rgbToHsl(0, 0, 255)
    expect(hsl.h).toBeCloseTo(240, 0)
  })

  it('灰色 (128,128,128) 饱和度为 0', () => {
    const hsl = rgbToHsl(128, 128, 128)
    expect(hsl.s).toBe(0)
  })

  it('白色 (255,255,255)', () => {
    const hsl = rgbToHsl(255, 255, 255)
    expect(hsl.l).toBeCloseTo(1, 1)
  })

  it('黑色 (0,0,0)', () => {
    const hsl = rgbToHsl(0, 0, 0)
    expect(hsl.l).toBe(0)
  })

  it('hslToRgb 纯红', () => {
    const rgb = hslToRgb(0, 1, 0.5)
    expect(rgb.r).toBe(255)
    expect(rgb.g).toBe(0)
    expect(rgb.b).toBe(0)
  })

  it('hslToRgb 灰色 (s=0)', () => {
    const rgb = hslToRgb(0, 0, 0.5)
    expect(rgb.r).toBe(128)
    expect(rgb.g).toBe(128)
    expect(rgb.b).toBe(128)
  })

  it('互为逆运算', () => {
    const original = { r: 100, g: 150, b: 200 }
    const hsl = rgbToHsl(original.r, original.g, original.b)
    const back = hslToRgb(hsl.h, hsl.s, hsl.l)
    expect(back.r).toBe(original.r)
    expect(back.g).toBe(original.g)
    expect(back.b).toBe(original.b)
  })
})

describe('classifyHueToColorName', () => {
  it('0° → red', () => expect(classifyHueToColorName(0)).toBe('red'))
  it('30° → orange', () => expect(classifyHueToColorName(30)).toBe('orange'))
  it('60° → yellow', () => expect(classifyHueToColorName(60)).toBe('yellow'))
  it('120° → green', () => expect(classifyHueToColorName(120)).toBe('green'))
  it('180° → cyan', () => expect(classifyHueToColorName(180)).toBe('cyan'))
  it('240° → blue', () => expect(classifyHueToColorName(240)).toBe('blue'))
  it('300° → purple', () => expect(classifyHueToColorName(300)).toBe('purple'))
  it('350° → red', () => expect(classifyHueToColorName(350)).toBe('red'))
})

describe('getHslAdjustmentWeights', () => {
  it('主色锚点只返回单一通道', () => {
    expect(getHslAdjustmentWeights(120).green).toBe(1)
  })

  it('两个颜色锚点之间平滑分配权重', () => {
    const weights = getHslAdjustmentWeights(90)
    expect(weights.yellow).toBeCloseTo(0.5)
    expect(weights.green).toBeCloseTo(0.5)
  })

  it('红色环绕区间也能平滑过渡', () => {
    const weights = getHslAdjustmentWeights(330)
    expect(weights.purple).toBeCloseTo(0.5)
    expect(weights.red).toBeCloseTo(0.5)
  })

  it('权重总和始终为 1', () => {
    const weights = getHslAdjustmentWeights(173)
    const sum = Object.values(weights).reduce((total, value) => total + value, 0)
    expect(sum).toBeCloseTo(1)
  })
})

describe('applyHslPerColorToImageData', () => {
  it('灰阶像素不会被红色通道误调整', () => {
    const imageData = {
      data: new Uint8ClampedArray([128, 128, 128, 255]),
      width: 1,
      height: 1,
      colorSpace: 'srgb',
    } as ImageData
    const adjustments = createDefaultHslAdjustments()
    adjustments.red.l = 80

    applyHslPerColorToImageData(imageData, adjustments)

    expect(Array.from(imageData.data)).toEqual([128, 128, 128, 255])
  })
})

describe('isAllHslAdjustmentsZero', () => {
  it('全零返回 true', () => {
    expect(isAllHslAdjustmentsZero(createDefaultHslAdjustments())).toBe(true)
  })

  it('任一非零返回 false', () => {
    const hsl = createDefaultHslAdjustments()
    hsl.red.h = 10
    expect(isAllHslAdjustmentsZero(hsl)).toBe(false)
  })

  it('null 返回 true', () => {
    expect(isAllHslAdjustmentsZero(null as any)).toBe(true)
  })
})

describe('isFilterStateDefault / isColorFilterStateDefault / isTransformStateDefault', () => {
  const defaultState = createDefaultFilterState()

  it('默认状态全部为 true', () => {
    expect(isFilterStateDefault(defaultState)).toBe(true)
    expect(isColorFilterStateDefault(defaultState)).toBe(true)
    expect(isTransformStateDefault(defaultState)).toBe(true)
  })

  it('修改 brightness → color 非默认', () => {
    const state = { ...defaultState, brightness: 120 }
    expect(isColorFilterStateDefault(state)).toBe(false)
    expect(isFilterStateDefault(state)).toBe(false)
  })

  it('修改 rotation → transform 非默认', () => {
    const state = { ...defaultState, rotation: 45 }
    expect(isTransformStateDefault(state)).toBe(false)
    expect(isFilterStateDefault(state)).toBe(false)
    expect(isColorFilterStateDefault(state)).toBe(true)
  })
})

describe('computeCropperStyle', () => {
  const defaultState = createDefaultFilterState()

  it('无调整时返回基础样式', () => {
    const style = computeCropperStyle(defaultState)
    expect(style['--brightness']).toBe('100%')
    expect(style['--contrast']).toBe('100%')
    expect('transform' in style).toBe(false)
  })

  it('旋转由 CropperJS 处理，不再给画布叠加 CSS transform', () => {
    const state = { ...defaultState, rotation: 45 }
    const style = computeCropperStyle(state)
    expect('transform' in style).toBe(false)
  })

  it('水平透视不会破坏画布指针坐标', () => {
    const state = { ...defaultState, perspectiveHorizontal: 50 }
    const style = computeCropperStyle(state)
    expect('transform' in style).toBe(false)
  })

  it('垂直透视不会破坏画布指针坐标', () => {
    const state = { ...defaultState, perspectiveVertical: -30 }
    const style = computeCropperStyle(state)
    expect('transform' in style).toBe(false)
  })
})
