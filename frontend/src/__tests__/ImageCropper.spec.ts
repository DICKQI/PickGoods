import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const cutoutRun = vi.hoisted(() => vi.fn())
const cutoutCancel = vi.hoisted(() => vi.fn())
const cropperGetImageData = vi.hoisted(() => vi.fn(() => ({ naturalWidth: 1000, naturalHeight: 800, width: 1000, height: 800 })))
const cropperNumericState = vi.hoisted(() => vi.fn((_ref: unknown, method: string) => (
  method === 'getData' ? { x: 120, y: 60, width: 500, height: 500 } : { width: 800, height: 600 }
)))

vi.mock('@/views/goods-form/cutout/autoCutoutClient', () => {
  class CutoutError extends Error {
    code: string
    constructor(code: string, message: string) {
      super(message)
      this.code = code
    }
  }
  class AutoCutoutEngine {
    run = cutoutRun
    cancel = cutoutCancel
    dispose = cutoutCancel
  }
  return { AutoCutoutEngine, CutoutError }
})

vi.mock('element-plus', () => ({
  ElMessage: { error: vi.fn() },
  ElMessageBox: { confirm: vi.fn(() => Promise.resolve('confirm')) },
}))

vi.mock('@/composables/useResponsiveDevice', async () => {
  const { ref } = await import('vue')
  return {
    useResponsiveDevice: () => ({
      isMobile: ref(false),
      viewportWidth: ref(1440),
    }),
  }
})

vi.mock('@/views/goods-form/imageCropperAdapter', () => ({
  getCropperNumericState: cropperNumericState,
  applyCropperStateFromSnapshot: vi.fn(() => true),
  exportCropperFile: vi.fn(async () => new File(['crop'], 'crop.png', { type: 'image/png' })),
  zoomCropper: vi.fn(() => true),
  moveCropper: vi.fn(() => true),
  registerCropperInstance: vi.fn(() => true),
  rotateCropperTo: vi.fn(() => true),
  fitCropper: vi.fn(() => true),
  getCropperInstance: vi.fn(() => ({ ready: true, getImageData: cropperGetImageData })),
}))

vi.mock('@/views/goods-form/imageRenderPipeline', () => ({
  getCropOutputDimensions: vi.fn(() => ({ width: 800, height: 600 })),
  processCroppedImage: vi.fn(async () => new File(['output'], 'main_photo.jpg', { type: 'image/jpeg' })),
}))

vi.mock('@/views/goods-form/imageUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/views/goods-form/imageUtils')>()
  return {
    ...actual,
    assertImageDecodable: vi.fn(async () => undefined),
    detectImageTransparency: vi.fn(async () => false),
  }
})

import ImageCropper from '@/views/goods-form/components/ImageCropper.vue'
import { moveCropper } from '@/views/goods-form/imageCropperAdapter'
import { processCroppedImage } from '@/views/goods-form/imageRenderPipeline'

const DialogStub = {
  props: ['modelValue', 'fullscreen'],
  emits: ['update:modelValue', 'opened', 'closed'],
  mounted() {
    ;(this as any).$emit('opened')
  },
  template: `
    <section v-if="modelValue" data-test="dialog">
      <header><slot name="header" /></header>
      <main><slot /></main>
    </section>
  `,
}

const CropperStub = {
  props: ['img', 'options'],
  data() { return { initialOptions: null as Record<string, unknown> | null } },
  mounted() {
    ;(this as any).initialOptions = (this as any).options
    ;(this as any).options?.ready?.()
  },
  template: '<div data-test="cropper" />',
}

const ToolbarStub = {
  props: ['canUndo', 'canRedo', 'cuttingOut', 'hasAutoFrame'],
  emits: ['confirm', 'cancel', 'undo', 'redo', 'reset', 'auto-cutout', 'compare-start', 'compare-stop'],
  template: `
    <div>
      <button data-test="confirm" @click="$emit('confirm')">confirm</button>
      <button data-test="cancel" @click="$emit('cancel')">cancel</button>
      <button data-test="undo" :disabled="!canUndo" @click="$emit('undo')">undo</button>
      <button data-test="redo" :disabled="!canRedo" @click="$emit('redo')">redo</button>
      <button data-test="auto-cutout" :disabled="cuttingOut" @click="$emit('auto-cutout')">auto</button>
    </div>
  `,
}

const InspectorStub = {
  emits: [
    'quick-rotate',
    'update:selectedAspectRatio',
    'update:heartWidthPercent',
    'update:heartTipRoundness',
    'update:heartNotchRoundness',
    'select-polygon',
    'update:polygonRotation',
    'update:enableRoundedRect',
    'update:roundedRadius',
  ],
  template: `
    <div>
      <button data-test="rotate" @click="$emit('quick-rotate', 90)">rotate</button>
      <button data-test="custom-ellipse" @click="$emit('update:selectedAspectRatio', 'custom-ellipse')">ellipse</button>
      <button data-test="heart" @click="$emit('update:selectedAspectRatio', 'heart')">heart</button>
      <button data-test="heart-width" @click="$emit('update:heartWidthPercent', 64)">width</button>
      <button data-test="heart-tip-roundness" @click="$emit('update:heartTipRoundness', 70)">tip</button>
      <button data-test="heart-notch-roundness" @click="$emit('update:heartNotchRoundness', 40)">notch</button>
      <button data-test="polygon" @click="$emit('select-polygon', 7)">polygon</button>
      <button data-test="polygon-rotation" @click="$emit('update:polygonRotation', 88)">rotation</button>
      <button data-test="polygon-rounded" @click="$emit('update:enableRoundedRect', true)">rounded</button>
      <button data-test="polygon-radius" @click="$emit('update:roundedRadius', 30)">radius</button>
    </div>
  `,
}

const passthrough = {
  template: '<div><slot /></div>',
}

function mountCropper() {
  return mount(ImageCropper, {
    props: {
      visible: true,
      imageFile: new File(['source'], 'source.jpg', { type: 'image/jpeg' }),
      imageUrl: 'https://example.com/source.jpg',
      maxOutputSize: 2000,
    },
    global: {
      stubs: {
        ElDialog: DialogStub,
        ElButton: {
          props: ['disabled', 'loading'],
          emits: ['click'],
          template: '<button type="button" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
        },
        ElIcon: passthrough,
        ElTooltip: passthrough,
        VuePictureCropper: CropperStub,
        ImageEditToolbar: ToolbarStub,
        ImageEditToolRail: passthrough,
        ImageEditInspector: InspectorStub,
        ImageEditPreview: passthrough,
      },
    },
  })
}

const createMousePointerEvent = (
  type: string,
  x: number,
  y: number,
) => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, {
    button: 2,
    buttons: 2,
    clientX: x,
    clientY: y,
    pointerId: 11,
    pointerType: 'mouse',
  })
  return event
}

describe('ImageCropper', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    if (typeof URL.createObjectURL !== 'function') {
      Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:cutout-preview') })
    }
    if (typeof URL.revokeObjectURL !== 'function') {
      Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    }
  })

  it('裁剪器就绪后确认会输出 File 并关闭弹窗', async () => {
    const wrapper = mountCropper()
    await flushPromises()

    expect(wrapper.find('[data-test="cropper"]').exists()).toBe(true)
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()

    const output = wrapper.emitted('confirm')?.[0]?.[0] as File
    expect(output).toBeInstanceOf(File)
    expect(output.name).toBe('main_photo.jpg')
    expect(wrapper.emitted('update:visible')?.[0]).toEqual([false])
  })

  it('修改后取消会先确认放弃再关闭', async () => {
    const wrapper = mountCropper()
    await flushPromises()

    await wrapper.get('[data-test="rotate"]').trigger('click')
    await wrapper.get('[data-test="cancel"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('cancel')).toHaveLength(1)
    expect(wrapper.emitted('update:visible')?.[0]).toEqual([false])
  })

  it('鼠标右键拖动画布会移动图片且左键模式仍保持裁剪', async () => {
    const wrapper = mountCropper()
    await flushPromises()
    const surface = wrapper.get('.cropper-wrapper').element as HTMLElement
    Object.assign(surface, {
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn(),
      hasPointerCapture: vi.fn(() => true),
    })

    surface.dispatchEvent(createMousePointerEvent('pointerdown', 100, 100))
    surface.dispatchEvent(createMousePointerEvent('pointermove', 126, 88))
    surface.dispatchEvent(createMousePointerEvent('pointerup', 126, 88))
    await flushPromises()

    expect(moveCropper).toHaveBeenCalledWith(expect.anything(), 26, -12)
  })

  it('自定义椭圆使用自由外接框和椭圆预览', async () => {
    const wrapper = mountCropper()
    await flushPromises()

    await wrapper.get('[data-test="custom-ellipse"]').trigger('click')
    await flushPromises()

    const options = wrapper.findComponent(CropperStub).props('options') as Record<string, unknown>
    expect(options.autoCropArea).toBe(0.55)
    expect(Number.isNaN(options.aspectRatio)).toBe(true)
    expect(wrapper.get('.cropper-wrapper').classes()).toContain('circle-crop')
  })

  it('心形锁定正方形并使用最新宽高百分比导出', async () => {
    const wrapper = mountCropper()
    await flushPromises()

    await wrapper.get('[data-test="heart"]').trigger('click')
    await flushPromises()
    const options = wrapper.findComponent(CropperStub).props('options') as Record<string, unknown>
    expect(options.aspectRatio).toBe(1)
    expect(wrapper.get('.cropper-wrapper').classes()).toContain('heart-crop')

    await wrapper.get('[data-test="heart-width"]').trigger('click')
    await wrapper.get('[data-test="heart-tip-roundness"]').trigger('click')
    await wrapper.get('[data-test="heart-notch-roundness"]').trigger('click')
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()

    const snapshot = vi.mocked(processCroppedImage).mock.calls
      .map((call) => call[1])
      .reverse()
      .find((item) => item?.selectedAspectRatio === 'heart')
    expect(snapshot?.selectedAspectRatio).toBe('heart')
    expect(snapshot?.heartWidthPercent).toBe(64)
    expect(snapshot?.heartHeightPercent).toBe(100)
    expect(snapshot?.heartTipRoundness).toBe(70)
    expect(snapshot?.heartNotchRoundness).toBe(40)
  })

  it('多边形使用自由外接框并导出最新边数和旋转', async () => {
    const wrapper = mountCropper()
    await flushPromises()

    await wrapper.get('[data-test="polygon"]').trigger('click')
    await flushPromises()
    const options = wrapper.findComponent(CropperStub).props('options') as Record<string, unknown>
    expect(options.autoCropArea).toBe(0.55)
    expect(Number.isNaN(options.aspectRatio)).toBe(true)
    expect(wrapper.get('.cropper-wrapper').classes()).toContain('polygon-crop')

    await wrapper.get('[data-test="polygon-rotation"]').trigger('click')
    await wrapper.get('[data-test="polygon-rounded"]').trigger('click')
    await wrapper.get('[data-test="polygon-radius"]').trigger('click')
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()

    const snapshot = vi.mocked(processCroppedImage).mock.calls
      .map((call) => call[1])
      .reverse()
      .find((item) => item?.selectedAspectRatio === 'polygon')
    expect(snapshot?.selectedAspectRatio).toBe('polygon')
    expect(snapshot?.polygonSides).toBe(7)
    expect(snapshot?.polygonRotation).toBe(88)
    expect(snapshot?.enableRoundedRect).toBe(true)
    expect(snapshot?.roundedRadius).toBe(30)
  })

  it('跨裁剪模式撤回后仍保留可恢复记录', async () => {
    const wrapper = mountCropper()
    await flushPromises()

    await wrapper.get('[data-test="custom-ellipse"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="heart"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="undo"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('[data-test="redo"]').attributes('disabled')).toBeUndefined()
  })

  it('输出预览固定在参数滚动区之前', async () => {
    const wrapper = mountCropper()
    await flushPromises()
    const inspector = wrapper.get('.image-editor-inspector').element
    const children = Array.from(inspector.children)

    expect(children[0]?.classList.contains('image-editor-inspector__preview')).toBe(true)
    expect(children[1]?.classList.contains('image-editor-inspector__scroll')).toBe(true)
  })

  it('自动圈选会切换到圆形并把选择框适配到原图边缘，不替换原图', async () => {
    cutoutRun.mockResolvedValue({
      kind: 'frame', status: 'accepted', shape: 'circle', confidence: 0.98, issues: [],
      box: { x: 0.1, y: 0.1, width: 0.5, height: 0.625 }, aspectRatio: 1,
      detector: 'edge-circle', modelVersion: 'test-v1', elapsedMs: 321,
    })
    const wrapper = mountCropper()
    await flushPromises()
    await wrapper.get('[data-test="auto-cutout"]').trigger('click')
    await flushPromises()

    expect(cutoutRun).toHaveBeenCalledWith(expect.any(File), 2000, expect.any(Function))
    expect(wrapper.findComponent(CropperStub).props('img')).toBe('https://example.com/source.jpg')
    expect(wrapper.get('.cropper-wrapper').classes()).toContain('circle-crop')
    expect((wrapper.findComponent(CropperStub).vm as any).initialOptions.data).toEqual({ x: 100, y: 80, width: 500, height: 500 })
    expect(wrapper.findComponent(ToolbarStub).props('hasAutoFrame')).toBe(true)
    expect(wrapper.get('.auto-cutout-banner').text()).toContain('已自动圈选到主体边缘')
    expect(wrapper.get('.auto-cutout-banner').text()).toContain('圆形选择框')
    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(wrapper.emitted('update:visible')).toBeUndefined()
  })

  it('窗口尺寸变化后按原图像素恢复同一个自动圈选框，而不是保留被缩小的屏幕坐标', async () => {
    cutoutRun.mockResolvedValue({
      kind: 'frame', status: 'accepted', shape: 'circle', confidence: 0.98, issues: [],
      box: { x: 0.1, y: 0.1, width: 0.5, height: 0.625 }, aspectRatio: 1,
      detector: 'edge-circle', modelVersion: 'test-v1', elapsedMs: 321,
    })
    const wrapper = mountCropper()
    try {
      await flushPromises()
      await wrapper.get('[data-test="auto-cutout"]').trigger('click')
      await flushPromises()
      const mounted = wrapper.findComponent(CropperStub)
      expect((mounted.vm as any).initialOptions.responsive).toBe(false)
      expect((mounted.vm as any).initialOptions.data).toEqual({ x: 100, y: 80, width: 500, height: 500 })

      window.dispatchEvent(new Event('resize'))
      await new Promise(resolve => setTimeout(resolve, 220))
      await flushPromises()

      const remounted = wrapper.findComponent(CropperStub)
      expect(remounted.vm).not.toBe(mounted.vm)
      expect((remounted.vm as any).initialOptions).toMatchObject({
        responsive: false,
        aspectRatio: 1,
        data: { x: 120, y: 60, width: 500, height: 500 },
      })
      expect(wrapper.get('.cropper-wrapper').classes()).toContain('circle-crop')
      expect(remounted.props('img')).toBe('https://example.com/source.jpg')
      expect(wrapper.get('.auto-cutout-banner').text()).toContain('已自动圈选')
      expect(cutoutRun).toHaveBeenCalledTimes(1)
    } finally {
      wrapper.unmount()
    }
  })

  it('心形候选会切换心形外形并保留宽高比例供后续手动微调', async () => {
    cutoutRun.mockResolvedValue({
      kind: 'frame', status: 'review', shape: 'heart', confidence: 0.82, issues: ['experimental-heart'],
      box: { x: 0.2, y: 0.1, width: 0.5, height: 0.625 }, aspectRatio: 1,
      heartWidthPercent: 78, heartHeightPercent: 86, detector: 'model-geometry', modelVersion: 'test-v1', elapsedMs: 321,
    })
    const wrapper = mountCropper()
    await flushPromises()
    await wrapper.get('[data-test="auto-cutout"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('.cropper-wrapper').classes()).toContain('heart-crop')
    expect(wrapper.get('.auto-cutout-banner').classes()).toContain('is-review')
    expect(wrapper.get('.auto-cutout-banner').text()).toContain('实验性选择框')
    expect(wrapper.get('.auto-cutout-banner').text()).toContain('心形候选框')
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()
    const snapshot = vi.mocked(processCroppedImage).mock.calls.map(call => call[1]).reverse().find(item => item?.selectedAspectRatio === 'heart')
    expect(snapshot?.heartWidthPercent).toBe(78)
    expect(snapshot?.heartHeightPercent).toBe(86)
  })

  it('自动圈选后仍可通过现有撤回恢复之前的裁剪模式', async () => {
    cutoutRun.mockResolvedValue({
      kind: 'frame', status: 'accepted', shape: 'circle', confidence: 0.98, issues: [],
      box: { x: 0.1, y: 0.1, width: 0.5, height: 0.625 }, aspectRatio: 1,
      detector: 'edge-circle', modelVersion: 'test-v1', elapsedMs: 321,
    })
    const wrapper = mountCropper()
    await flushPromises()
    await wrapper.get('[data-test="auto-cutout"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('.cropper-wrapper').classes()).toContain('circle-crop')
    await wrapper.get('[data-test="undo"]').trigger('click')
    await flushPromises()

    expect(wrapper.get('.cropper-wrapper').classes()).not.toContain('circle-crop')
    expect(wrapper.find('.auto-cutout-banner').exists()).toBe(false)
    expect(wrapper.findComponent(CropperStub).props('img')).toBe('https://example.com/source.jpg')
  })

  it('自动抠图失败时原图留在画布中，并显示可重试提示', async () => {
    cutoutRun.mockRejectedValue(new Error('模型文件加载失败'))
    const wrapper = mountCropper()
    await flushPromises()
    await wrapper.get('[data-test="auto-cutout"]').trigger('click')
    await flushPromises()

    expect(wrapper.findComponent(CropperStub).props('img')).toBe('https://example.com/source.jpg')
    expect(wrapper.get('.auto-cutout-banner').text()).toContain('模型文件加载失败')
    expect(wrapper.get('.auto-cutout-banner').text()).toContain('当前选择框均未改动')
  })

  it('自动抠图进行中不允许确认，关闭编辑器会取消后台推理', async () => {
    let resolveRun: ((value: unknown) => void) | undefined
    cutoutRun.mockReturnValue(new Promise((resolve) => { resolveRun = resolve }))
    const wrapper = mountCropper()
    await flushPromises()
    await wrapper.get('[data-test="auto-cutout"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-test="confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.emitted('confirm')).toBeUndefined()
    expect(wrapper.get('.auto-cutout-banner').text()).toContain('正在')
    await wrapper.setProps({ visible: false })
    await flushPromises()
    expect(cutoutCancel).toHaveBeenCalled()
    resolveRun?.({
      kind: 'frame', status: 'accepted', shape: 'circle', confidence: 0.9, issues: [],
      box: { x: 0.1, y: 0.1, width: 0.5, height: 0.625 }, aspectRatio: 1,
      detector: 'edge-circle', modelVersion: 'v', elapsedMs: 1,
    })
    await flushPromises()
    await wrapper.setProps({ visible: true })
    await flushPromises()
    expect(wrapper.findComponent(CropperStub).props('img')).toBe('https://example.com/source.jpg')
    expect(wrapper.find('.auto-cutout-banner').exists()).toBe(false)
  })
})
