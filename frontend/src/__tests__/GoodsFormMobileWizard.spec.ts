import { defineComponent, h, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia } from 'pinia'
import type { Pinia } from 'pinia'
import Sortable from 'sortablejs'
import GoodsForm from '@/views/GoodsForm.vue'
import { GOODS_DETAIL_CACHE_TTL, useGoodsDetailStore } from '@/stores/goodsDetail'
import {
  classifyGoodsImage,
  createGoods,
  getGoodsDetail,
  updateGoods,
  uploadMainPhoto,
} from '@/api/goods'
import { copyThemeImagesFromGoods, getGoodsCraftList, getThemeTemplate, patchTheme, saveThemeTemplate } from '@/api/metadata'
import { ElMessage, ElMessageBox } from 'element-plus'
import { updateBaseURL } from '@/utils/request'
import type { ThemeTemplatePayload } from '@/api/types'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const pushMock = vi.fn()
const backMock = vi.fn()
let routeParams: Record<string, string | undefined> = {}
let routeQuery: Record<string, string | undefined> = {}
const goodsFormSource = readFileSync(resolve(process.cwd(), 'src/views/GoodsForm.vue'), 'utf8')

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: pushMock,
    back: backMock,
  }),
  useRoute: () => ({
    params: routeParams,
    query: routeQuery,
  }),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => false,
    getPlatform: () => 'web',
  },
}))

vi.mock('@capacitor/camera', () => ({
  Camera: {
    getPhoto: vi.fn(),
  },
  CameraResultType: {
    Uri: 'uri',
  },
  CameraSource: {
    Camera: 'camera',
    Photos: 'photos',
  },
}))

vi.mock('@/api/metadata', () => ({
  getIPList: vi.fn(async () => [{ id: 1, name: '咒术回战' }]),
  getCharacterList: vi.fn(async () => [
    { id: 10, name: '五条悟', ip: { id: 1, name: '咒术回战' } },
    { id: 11, name: '夏油杰', ip: { id: 1, name: '咒术回战' } },
  ]),
  getCategoryList: vi.fn(async () => [
    { id: 100, name: '吧唧', parent: null, path_name: '吧唧', order: 0 },
    { id: 101, name: '圆形吧唧', parent: 100, path_name: '吧唧/圆形吧唧', order: 0 },
    { id: 102, name: '75mm吧唧', parent: 101, path_name: '吧唧/圆形吧唧/75mm吧唧', order: 0 },
    { id: 200, name: '镭射票', parent: null, path_name: '镭射票', order: 1 },
  ]),
  getThemeList: vi.fn(async () => [{ id: 6, name: '群星邀约', description: null }]),
  getGoodsCraftList: vi.fn(async () => [
    { id: 1, name: '烫金', order: 10, is_active: true },
    { id: 2, name: '镭射', order: 20, is_active: true },
  ]),
  createTheme: vi.fn(async ({ name }: { name: string }) => ({ id: 7, name })),
  patchTheme: vi.fn(async (id: number, data: any) => ({ id, name: 'patched-theme', ...data })),
  getThemeTemplate: vi.fn(async () => ({ template: null, images: [] })),
  saveThemeTemplate: vi.fn(async (_themeId: number, data: any) => ({
    id: 1,
    theme: _themeId,
    ...data,
    ip: { id: data.ip_id, name: '咒术回战' },
  })),
  copyThemeImagesFromGoods: vi.fn(async () => ({ copied_count: 0 })),
}))

vi.mock('@/api/goods', () => ({
  createGoods: vi.fn(async () => ({ id: 'new-id', saved_as_draft: false, merged: false })),
  updateGoods: vi.fn(async () => ({})),
  getGoodsDetail: vi.fn(async () => ({
    name: '已有谷子',
    ip: { id: 1, name: '咒术回战' },
    characters: [{ id: 10, name: '五条悟' }],
    category: { id: 100, name: '吧唧' },
    theme: null,
    status: 'in_cabinet',
    location: null,
    quantity: 1,
    price: null,
    purchase_date: '',
    is_official: false,
    notes: '',
    main_photo: '',
    additional_photos: [],
  })),
  uploadMainPhoto: vi.fn(async () => ({})),
  uploadAdditionalPhotos: vi.fn(async () => ({
    additional_photos: [],
    created_photo_ids: [],
  })),
  updateAdditionalPhotoLabel: vi.fn(async () => ({})),
  deleteAdditionalPhoto: vi.fn(async () => ({})),
  reorderAdditionalPhotos: vi.fn(async () => ({ additional_photos: [] })),
  recognizeOrderImage: vi.fn(async () => ({})),
  classifyGoodsImage: vi.fn(async () => ({
    shape_type: 'round',
    confidence: 0.82,
    suggestions: [{ id: 100, name: '吧唧', path_name: '吧唧' }],
  })),
}))

vi.mock('@/stores/location', () => ({
  useLocationStore: () => ({
    treeData: [],
    recentNodes: [],
    favoriteNodes: [],
    fetchNodes: vi.fn(async () => undefined),
    markRecentLocation: vi.fn(),
  }),
}))

vi.mock('element-plus', async () => {
  const actual = await vi.importActual<typeof import('element-plus')>('element-plus')
  return {
    ...actual,
    ElMessage: {
      success: vi.fn(),
      error: vi.fn(),
      warning: vi.fn(),
      info: vi.fn(),
    },
    ElMessageBox: {
      confirm: vi.fn(async () => undefined),
    },
  }
})

const isMissing = (value: unknown) => {
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'string') return value.trim() === ''
  return value === undefined || value === null
}

const ElFormStub = defineComponent({
  name: 'ElForm',
  props: {
    model: {
      type: Object,
      required: true,
    },
  },
  setup(props, { slots, expose }) {
    const validateFields = (fields?: string | string[]) => {
      const fieldList = Array.isArray(fields) ? fields : fields ? [fields] : ['name', 'ip', 'characters', 'category', 'status']
      const invalid = fieldList.some((field) => isMissing((props.model as Record<string, unknown>)[field]))
      return invalid ? Promise.reject(new Error('invalid form')) : Promise.resolve(true)
    }

    expose({
      validate: () => validateFields(),
      validateField: validateFields,
      resetFields: vi.fn(),
    })

    return () => h('form', { class: 'goods-el-form' }, slots.default?.())
  },
})

const ElFormItemStub = defineComponent({
  name: 'ElFormItem',
  props: {
    label: String,
  },
  setup(props, { slots }) {
    return () => h('div', { class: 'el-form-item' }, [
      props.label ? h('label', { class: 'el-form-item__label' }, props.label) : null,
      slots.default?.(),
    ])
  },
})

const passthroughStub = (name: string, tag = 'div') => defineComponent({
  name,
  setup(_, { slots }) {
    return () => h(tag, slots.default?.())
  },
})

const ElSelectStub = defineComponent({
  name: 'ElSelect',
  props: ['modelValue', 'placeholder', 'loading'],
  emits: ['update:modelValue', 'change'],
  setup(props, { emit, slots }) {
    return () => h('select', {
      'data-placeholder': props.placeholder,
      value: props.modelValue ?? '',
      onChange: (event: Event) => {
        const rawValue = (event.target as HTMLSelectElement).value
        const value = rawValue === '' ? null : Number(rawValue)
        emit('update:modelValue', value)
        emit('change', value)
      },
    }, [
      h('option', { value: '' }, ''),
      slots.default?.(),
    ])
  },
})

const ElOptionStub = defineComponent({
  name: 'ElOption',
  props: ['label', 'value'],
  setup(props) {
    return () => h('option', { value: props.value }, props.label)
  },
})

const mountGoodsForm = async ({
  width,
  height,
  maxTouchPoints,
  params = {},
  prepare,
}: {
  width: number
  height: number
  maxTouchPoints: number
  params?: Record<string, string | undefined>
  prepare?: (pinia: Pinia) => void | Promise<void>
}) => {
  routeParams = params
  routeQuery = {}
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height })
  Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: maxTouchPoints })
  window.scrollTo = vi.fn()
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.includes('pointer: coarse') ? maxTouchPoints > 0 : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }))

  const pinia = createPinia()
  await prepare?.(pinia)

  const wrapper = mount(GoodsForm, {
    global: {
      plugins: [pinia],
      stubs: {
        ElForm: ElFormStub,
        ElFormItem: ElFormItemStub,
        ElRow: passthroughStub('ElRow'),
        ElCol: passthroughStub('ElCol'),
        ElInput: defineComponent({
          name: 'ElInput',
          props: ['modelValue', 'placeholder', 'size'],
          emits: ['update:modelValue'],
          setup(props, { emit }) {
            return () => h('input', {
              placeholder: props.placeholder,
              value: props.modelValue,
              onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLInputElement).value),
            })
          },
        }),
        ElSelect: ElSelectStub,
        ElOption: ElOptionStub,
        ElTreeSelect: passthroughStub('ElTreeSelect'),
        ElRadioGroup: passthroughStub('ElRadioGroup'),
        ElRadioButton: passthroughStub('ElRadioButton', 'button'),
        ElInputNumber: passthroughStub('ElInputNumber'),
        ElDatePicker: passthroughStub('ElDatePicker'),
        ElSwitch: passthroughStub('ElSwitch'),
        ElUpload: passthroughStub('ElUpload'),
        ElButton: passthroughStub('ElButton', 'button'),
        ElDropdown: passthroughStub('ElDropdown'),
        ElDropdownMenu: passthroughStub('ElDropdownMenu'),
        ElDropdownItem: passthroughStub('ElDropdownItem'),
        ElDialog: defineComponent({
          name: 'ElDialog',
          props: ['modelValue', 'title'],
          emits: ['update:modelValue'],
          setup(props, { slots, attrs }) {
            return () => props.modelValue
              ? h('div', { ...attrs, class: ['el-dialog-stub', attrs.class] }, [
                props.title ? h('h2', props.title as string) : null,
                slots.default?.(),
                slots.footer?.(),
              ])
              : null
          },
        }),
        ElDrawer: passthroughStub('ElDrawer'),
        ElImage: passthroughStub('ElImage'),
        ElImageViewer: passthroughStub('ElImageViewer'),
        ElIcon: passthroughStub('ElIcon', 'i'),
        ElTag: passthroughStub('ElTag', 'span'),
        ImageCropper: true,
        ClubImportDialog: true,
        OcrBatchImportDialog: true,
        OcrFillDialog: true,
      },
    },
  })

  await nextTick()
  return wrapper
}

const fillRequiredBasicFields = async (wrapper: any) => {
  const vm = wrapper.vm as any
  vm.formData.name = '亚克力立牌'
  vm.formData.ip = 1
  vm.formData.characters = [10]
  vm.formData.category = 100
  vm.formData.status = 'in_cabinet'
  await nextTick()
}

const flushAsyncWork = async () => {
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
}

const existingTemplatePayload: ThemeTemplatePayload = {
  template: {
    id: 1,
    theme: 7,
    ip: { id: 1, name: '咒术回战' },
    is_official: true,
    notes: '模板备注',
    created_at: '2026-06-18T00:00:00Z',
    updated_at: '2026-06-18T00:00:00Z',
  },
  images: [],
}

describe('GoodsForm mobile create wizard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    routeParams = {}
    vi.mocked(ElMessageBox.confirm).mockResolvedValue(undefined as never)
    vi.mocked(getThemeTemplate).mockResolvedValue({ template: null, images: [] })
    vi.mocked(patchTheme).mockClear()
    vi.mocked(patchTheme).mockResolvedValue({ id: 7, name: 'patched-theme' } as any)
    vi.mocked(saveThemeTemplate).mockClear()
    vi.mocked(copyThemeImagesFromGoods).mockClear()
    updateBaseURL('http://api.test')
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      blob: async () => new Blob(['theme-image'], { type: 'image/jpeg' }),
    })))
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:theme-image')
    globalThis.URL.revokeObjectURL = vi.fn()
  })

  it('defines a responsive custom leave confirmation dialog with mobile sheet animation', () => {
    expect(goodsFormSource).toContain('goods-leave-dialog')
    expect(goodsFormSource).toContain('is-goods-leave-mobile')
    expect(goodsFormSource).toContain('goods-leave-sheet-enter')
    expect(goodsFormSource).toContain('goods-leave-sheet-leave')
    expect(goodsFormSource).toContain('离开编辑？')
    expect(goodsFormSource).toContain('未保存的谷子信息不会保留')
    expect(goodsFormSource).toContain('aria-label="离开编辑？"')
    expect(goodsFormSource).toContain(':show-close="false"')
    expect(goodsFormSource).not.toContain(":title=\"isMobile ? undefined : '离开编辑？'\"")
    expect(goodsFormSource).toContain(':global(.el-dialog.goods-leave-dialog:not(.is-goods-leave-mobile))')
    expect(goodsFormSource).toContain(
      'background: linear-gradient(135deg, var(--dialog-primary) 0%, var(--dialog-primary-hover) 100%);',
    )
    expect(goodsFormSource).toContain(
      'background: linear-gradient(135deg, var(--dialog-danger) 0%, var(--dialog-danger-hover) 100%);',
    )
  })

  it('defines a responsive custom reset confirmation dialog with mobile sheet animation', () => {
    expect(goodsFormSource).toContain('goods-reset-dialog')
    expect(goodsFormSource).toContain('is-goods-reset-mobile')
    expect(goodsFormSource).toContain('goods-reset-sheet-enter')
    expect(goodsFormSource).toContain('goods-reset-sheet-leave')
    expect(goodsFormSource).toContain('重置表单？')
    expect(goodsFormSource).toContain('现在填写的内容会恢复到刚进入页面时的状态哦~')
    expect(goodsFormSource).toContain('aria-label="重置表单？"')
    expect(goodsFormSource).toContain(':show-close="false"')
    expect(goodsFormSource).not.toContain(":title=\"isMobile ? undefined : '重置表单？'\"")
    expect(goodsFormSource).toContain(':global(.el-dialog.goods-reset-dialog:not(.is-goods-reset-mobile))')
    expect(goodsFormSource).toContain('color: var(--dialog-warning-ink);')
  })

  it('keeps classifier failures silent in the user interface', () => {
    expect(goodsFormSource).toContain("classifyResult?.shape_type === 'unknown'")
    expect(goodsFormSource).not.toContain('classifyError')
    expect(goodsFormSource).not.toContain('classify-status--error')
    expect(goodsFormSource).not.toContain('Request failed with status code')
    expect(goodsFormSource).not.toContain("classifyResult?.shape_type === null && classifyResult.detail")
  })

  it('loads craft options and applies the selected craft to notes', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    await vi.waitFor(() => expect(getGoodsCraftList).toHaveBeenCalled())
    const vm = wrapper.vm as any
    vm.formData.notes = '店铺：A店\n工艺：旧工艺\n画师：太太'
    await nextTick()

    await vi.waitFor(() => {
      expect(vm.goodsCraftOptions).toHaveLength(2)
    })
    vm.handleGoodsCraftChange(2)
    await nextTick()

    expect(vm.formData.notes).toBe('店铺：A店\n工艺：镭射\n画师：太太')
  })

  it('renders the form when craft list loading fails', async () => {
    vi.mocked(getGoodsCraftList).mockRejectedValueOnce(new Error('load failed'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    await vi.waitFor(() => expect(getGoodsCraftList).toHaveBeenCalled())

    expect(wrapper.find('.goods-form').exists()).toBe(true)
    expect(vi.mocked(ElMessage.warning)).toHaveBeenCalledWith('工艺列表加载失败')
    consoleError.mockRestore()
  })

  it('loads edit details without waiting for the craft list', async () => {
    vi.mocked(getGoodsCraftList).mockReturnValueOnce(new Promise(() => {}) as any)

    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
      params: { id: 'existing-id' },
    })
    await vi.waitFor(() => {
      expect((wrapper.vm as any).formData.name).toBe('已有谷子')
    })

    expect(getGoodsDetail).toHaveBeenCalledWith('existing-id', { suppressGlobalError: true })
  })

  it('renders cached edit details on the first frame without refetching fresh data', async () => {
    const cachedDetail = {
      id: 'cached-id',
      name: '缓存中的谷子',
      ip: { id: 1, name: '咒术回战' },
      characters: [{ id: 10, name: '五条悟', ip: { id: 1, name: '咒术回战' } }],
      category: { id: 100, name: '吧唧' },
      theme: null,
      status: 'in_cabinet',
      location: 9,
      location_path: '书房/玻璃柜',
      quantity: 2,
      price: '88.00',
      purchase_date: '2026-07-01',
      is_official: true,
      notes: '缓存备注',
      main_photo: '/media/cached.png',
      additional_photos: [],
    }
    vi.mocked(getGoodsDetail).mockResolvedValueOnce(cachedDetail as any)

    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
      params: { id: 'cached-id' },
      prepare: async (pinia) => {
        await useGoodsDetailStore(pinia).ensureGoodsDetail('cached-id')
      },
    })

    const vm = wrapper.vm as any
    expect(wrapper.text()).toContain('基础信息')
    expect(vm.formData.name).toBe('缓存中的谷子')
    expect(vm.formData.location).toBe(9)
    expect(vm.locationTreeData[0]?.label).toBe('玻璃柜')
    expect(getGoodsDetail).toHaveBeenCalledTimes(1)
  })

  it('keeps user edits when a stale cached detail finishes refreshing', async () => {
    let now = 1_000_000
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now)
    const cachedDetail = {
      id: 'stale-id',
      name: '缓存旧内容',
      ip: { id: 1, name: '咒术回战' },
      characters: [{ id: 10, name: '五条悟', ip: { id: 1, name: '咒术回战' } }],
      category: { id: 100, name: '吧唧' },
      theme: null,
      status: 'in_cabinet',
      location: null,
      quantity: 1,
      price: null,
      purchase_date: '',
      is_official: false,
      notes: '',
      main_photo: '',
      additional_photos: [],
    }
    const refreshedDetail = {
      ...cachedDetail,
      name: '服务端最新内容',
    }
    let resolveRefresh!: (detail: typeof refreshedDetail) => void
    vi.mocked(getGoodsDetail)
      .mockResolvedValueOnce(cachedDetail as any)
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveRefresh = resolve as typeof resolveRefresh
      }) as any)

    let detailStore!: ReturnType<typeof useGoodsDetailStore>
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
      params: { id: 'stale-id' },
      prepare: async (pinia) => {
        detailStore = useGoodsDetailStore(pinia)
        await detailStore.ensureGoodsDetail('stale-id')
        now += GOODS_DETAIL_CACHE_TTL + 1
      },
    })

    const vm = wrapper.vm as any
    vm.formData.name = '用户刚输入的内容'
    resolveRefresh(refreshedDetail)
    await vi.waitFor(() => {
      expect(detailStore.getCachedGoodsDetail('stale-id')?.name).toBe('服务端最新内容')
    })

    expect(vm.formData.name).toBe('用户刚输入的内容')
    nowSpy.mockRestore()
  })

  it('enters an error state when a stale cache refresh returns 404', async () => {
    let now = 2_000_000
    const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now)
    const cachedDetail = {
      id: 'deleted-id',
      name: '已被删除的谷子',
      ip: { id: 1, name: '咒术回战' },
      characters: [{ id: 10, name: '五条悟', ip: { id: 1, name: '咒术回战' } }],
      category: { id: 100, name: '吧唧' },
      theme: null,
      status: 'in_cabinet',
      location: null,
      quantity: 1,
      price: null,
      purchase_date: '',
      is_official: false,
      notes: '',
      main_photo: '',
      additional_photos: [],
    }
    vi.mocked(getGoodsDetail)
      .mockResolvedValueOnce(cachedDetail as any)
      .mockRejectedValueOnce({
        response: {
          status: 404,
          data: { detail: '资源不存在' },
        },
      })

    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
      params: { id: 'deleted-id' },
      prepare: async (pinia) => {
        const store = useGoodsDetailStore(pinia)
        await store.ensureGoodsDetail('deleted-id')
        now += GOODS_DETAIL_CACHE_TTL + 1
      },
    })

    await vi.waitFor(() => {
      expect(wrapper.find('.goods-form-load-error').exists()).toBe(true)
    })
    expect((wrapper.vm as any).editLoadError).toBe('资源不存在')
    expect(wrapper.find('.goods-el-form').exists()).toBe(false)
    nowSpy.mockRestore()
  })

  it('opens the custom leave dialog before navigating away on mobile', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    const vm = wrapper.vm as any

    vm.handleMobileMoreCommand('cancel')
    await nextTick()

    expect(vi.mocked(ElMessageBox.confirm)).not.toHaveBeenCalled()
    expect(backMock).not.toHaveBeenCalled()
    expect(wrapper.find('.goods-leave-dialog').exists()).toBe(true)
    expect(wrapper.text()).toContain('离开编辑？')
    expect(wrapper.text()).toContain('现在填写的谷子信息还没有保存哦~')
  })

  it('keeps the user on the goods form when choosing to stay', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    const vm = wrapper.vm as any

    vm.handleCancel()
    await nextTick()
    await wrapper.find('.goods-leave-stay').trigger('click')
    await nextTick()

    expect(backMock).not.toHaveBeenCalled()
    expect(wrapper.find('.goods-leave-dialog').exists()).toBe(false)
  })

  it('navigates back only after confirming the custom leave dialog', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    const vm = wrapper.vm as any

    vm.handleCancel()
    await nextTick()
    await wrapper.find('.goods-leave-confirm').trigger('click')

    expect(backMock).toHaveBeenCalledTimes(1)
  })

  it('opens the custom reset dialog before resetting the form on mobile', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    const vm = wrapper.vm as any

    vm.handleMobileMoreCommand('reset')
    await nextTick()

    expect(vi.mocked(ElMessageBox.confirm)).not.toHaveBeenCalled()
    expect(wrapper.find('.goods-reset-dialog').exists()).toBe(true)
    expect(wrapper.text()).toContain('重置表单？')
  })

  it('keeps the current form content when cancelling the reset dialog', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    const vm = wrapper.vm as any
    const resetFields = vi.spyOn(vm.formRef, 'resetFields')

    vm.handleReset()
    await nextTick()
    await wrapper.find('.goods-reset-cancel').trigger('click')
    await nextTick()

    expect(resetFields).not.toHaveBeenCalled()
    expect(wrapper.find('.goods-reset-dialog').exists()).toBe(false)
  })

  it('resets the form only after confirming the custom reset dialog', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    const vm = wrapper.vm as any
    const resetFields = vi.spyOn(vm.formRef, 'resetFields')

    vm.handleReset()
    await nextTick()
    await wrapper.find('.goods-reset-confirm').trigger('click')

    expect(resetFields).toHaveBeenCalledTimes(1)
  })

  it('renders mobile creation as a step wizard starting with basic information only', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })

    expect(wrapper.classes()).not.toContain('goods-form--desktop-workbench')
    expect(wrapper.find('.desktop-action-footer').exists()).toBe(false)
    expect(wrapper.text()).toContain('基础信息')
    expect(wrapper.text()).toContain('1/4')
    expect(wrapper.text()).toContain('下一步')
    expect(wrapper.find('.form-section--basic').isVisible()).toBe(true)
    expect(wrapper.find('.form-section--basic .form-section-title-text').text()).toBe('基础信息')
    expect(wrapper.find('.form-section--basic .form-section-header-copy').text()).toContain('IP、角色与品类，都来认识一下吧~')
    expect(wrapper.find('.form-section--meta').isVisible()).toBe(false)
    expect(wrapper.find('.form-section--images').isVisible()).toBe(false)
    expect(wrapper.find('.form-section--notes').isVisible()).toBe(false)
  })

  it('adds animated section transition wrappers and a subtle primary action in mobile creation', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })

    expect(wrapper.findAll('.create-wizard-section-stage')).toHaveLength(4)
    const primaryButtonClasses = wrapper.get('button.mobile-form-dock-btn--publish').classes()
    expect(primaryButtonClasses).toContain('mobile-form-dock-btn--subtle')
    expect(primaryButtonClasses).not.toContain('mobile-form-dock-btn--glass')
    expect(primaryButtonClasses).not.toContain('mobile-form-dock-btn--champagne')
  })

  it('uses stacked section header copy on narrow mobile screens', async () => {
    const wrapper = await mountGoodsForm({
      width: 360,
      height: 800,
      maxTouchPoints: 1,
    })

    const header = wrapper.get('.form-section--basic .form-section-header')
    expect(header.classes()).toContain('form-section-header--stacked')
    expect(header.find('.form-section-title-text').text()).toBe('基础信息')
    expect(header.find('.form-section-subtitle').text()).toBe('IP、角色与品类，都来认识一下吧~')
  })

  it('keeps mobile edit mode as the full single-page form', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
      params: { id: 'existing-id' },
    })

    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('基础信息')
    })
    expect(wrapper.text()).toContain('编辑谷子')
    expect(wrapper.text()).toContain('基础信息')
    expect(wrapper.text()).toContain('数量与购入')
    expect(wrapper.text()).toContain('图片')
    expect(wrapper.text()).toContain('备注')
    expect(wrapper.text()).not.toContain('1/4')
  })

  it('编辑已有谷子确认主图时不触发图片品类识别', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
      params: { id: 'existing-id' },
    })
    vi.mocked(classifyGoodsImage).mockClear()

    const file = new File(['image'], 'main.png', { type: 'image/png' })
    ;(wrapper.vm as any).handleCropDialogConfirm(file)
    await flushAsyncWork()

    expect(vi.mocked(classifyGoodsImage)).not.toHaveBeenCalled()
  })

  it('新建时已有品类不会再次触发图片品类识别', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    const vm = wrapper.vm as any
    vm.formData.category = 100
    await nextTick()

    const file = new File(['image'], 'main.png', { type: 'image/png' })
    vm.handleCropDialogConfirm(file)
    await flushAsyncWork()

    expect(vi.mocked(classifyGoodsImage)).not.toHaveBeenCalled()
  })

  it('移除主图时清空图片品类识别建议', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    const vm = wrapper.vm as any

    const file = new File(['image'], 'main.png', { type: 'image/png' })
    vm.handleCropDialogConfirm(file)
    await flushAsyncWork()

    expect(vm.classifyResult?.suggestions?.length).toBe(1)
    vm.handleMainPhotoRemove()
    await nextTick()

    expect(vm.classifyResult).toBeNull()
  })

  it('分类接口 400 时不在页面呈现任何错误信息', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    vi.mocked(classifyGoodsImage).mockRejectedValueOnce(
      Object.assign(new Error('Request failed with status code 400'), {
        response: { status: 400, data: { image: ['Upload a valid image.'] } },
      }),
    )

    const file = new File(['image'], 'main.png', { type: 'image/png' })
    ;(wrapper.vm as any).handleCropDialogConfirm(file)
    await flushAsyncWork()

    expect(wrapper.text()).not.toContain('Request failed with status code 400')
    expect(wrapper.text()).not.toContain('Upload a valid image.')
    expect(wrapper.find('.classify-status--error').exists()).toBe(false)
  })

  it('keeps desktop creation as the full single-page form', async () => {
    const wrapper = await mountGoodsForm({
      width: 1024,
      height: 768,
      maxTouchPoints: 0,
    })

    expect(wrapper.text()).toContain('新增谷子')
    expect(wrapper.classes()).toContain('goods-form--desktop-workbench')
    expect(wrapper.find('.goods-form-workbench').exists()).toBe(true)
    expect(wrapper.find('.goods-form-main-column').exists()).toBe(true)
    expect(wrapper.find('.goods-form-side-column').exists()).toBe(true)
    expect(wrapper.text()).toContain('基础信息')
    expect(wrapper.text()).toContain('数量与购入')
    expect(wrapper.text()).toContain('图片')
    expect(wrapper.text()).toContain('备注')
    expect(wrapper.text()).not.toContain('1/4')
  })

  it('submits a desktop draft through the image card action footer', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })

    await fillRequiredBasicFields(wrapper)

    const actionFooter = wrapper.get('.form-section--images .desktop-action-footer')
    const actionButtons = actionFooter.findAll('.sticky-btn--secondary')
    expect(actionButtons).toHaveLength(5)
    expect(actionFooter.text()).toContain('从社团导入')

    await actionFooter.get('.desktop-action-btn--draft').trigger('click')
    await nextTick()
    await Promise.resolve()

    expect(vi.mocked(createGoods)).toHaveBeenCalledWith(expect.objectContaining({
      name: '亚克力立牌',
      ip_id: 1,
      category_id: 100,
      status: 'draft',
    }), expect.objectContaining({ suppressGlobalError: true }))
    expect(vi.mocked(createGoods)).toHaveBeenCalledWith(expect.not.objectContaining({
      merge_strategy: 'auto',
    }), expect.anything())
  })

  it('renders desktop actions as an image card footer', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })

    const actionFooter = wrapper.get('.form-section--images .desktop-action-footer')
    expect(actionFooter.find('.desktop-action-footer__minor').exists()).toBe(true)
    expect(actionFooter.find('.desktop-action-footer__primary').exists()).toBe(true)
    expect(wrapper.find('.sticky-action-bar--side-dock').exists()).toBe(false)
    expect(wrapper.find('.goods-el-form + .sticky-action-bar').exists()).toBe(false)
  })

  it('stacks desktop image upload zones inside the right rail', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })

    const mediaStack = wrapper.get('.goods-form-side-column .goods-form-media-stack')
    expect(mediaStack.find('.goods-form-main-photo-pane').exists()).toBe(true)
    expect(mediaStack.find('.goods-form-additional-photos-pane').exists()).toBe(true)
    expect(mediaStack.find('.main-photo-card-shell').exists()).toBe(true)
    expect(mediaStack.find('.additional-photos-section').exists()).toBe(true)
  })

  it('uses a desktop metadata field grid with row spacing hook', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })

    const metaSection = wrapper.get('.form-section--meta')
    expect(metaSection.find('.meta-field-grid').exists()).toBe(true)
  })

  it('does not advance from the basic step when required fields are missing', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })

    await wrapper.get('button.mobile-form-dock-btn--publish').trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('基础信息')
    expect(wrapper.text()).toContain('1/4')
    expect(wrapper.find('.form-section--basic').isVisible()).toBe(true)
    expect(wrapper.find('.form-section--meta').isVisible()).toBe(false)
  })

  it('advances step by step when each step is valid', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })

    await fillRequiredBasicFields(wrapper)
    await wrapper.get('button.mobile-form-dock-btn--publish').trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('2/4')
    expect(wrapper.find('.form-section--meta').isVisible()).toBe(true)

    await wrapper.get('button.mobile-form-dock-btn--publish').trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('3/4')
    expect(wrapper.find('.form-section--images').isVisible()).toBe(true)

    await wrapper.get('button.mobile-form-dock-btn--publish').trigger('click')
    await nextTick()

    expect(wrapper.text()).toContain('4/4')
    expect(wrapper.find('.form-section--notes').isVisible()).toBe(true)
    expect(wrapper.text()).toContain('保存草稿')
    expect(wrapper.text()).toContain('发布')
  })

  it('keeps the wizard heading below the fixed top navigation after changing steps', () => {
    expect(goodsFormSource).toContain("const navbar = document.querySelector('.navbar')")
    expect(goodsFormSource).toContain('const navbarHeight = navbar?.getBoundingClientRect().height ?? 0')
    expect(goodsFormSource).toContain('const targetTop = Math.max(0, elementTop - navbarHeight - 12)')
  })

  it('publishes from the final wizard step through the existing submit path', async () => {
    const wrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })

    await fillRequiredBasicFields(wrapper)
    await wrapper.get('button.mobile-form-dock-btn--publish').trigger('click')
    await wrapper.get('button.mobile-form-dock-btn--publish').trigger('click')
    await wrapper.get('button.mobile-form-dock-btn--publish').trigger('click')
    await wrapper.get('button.mobile-form-dock-btn--publish').trigger('click')
    await nextTick()
    await Promise.resolve()

    expect(vi.mocked(createGoods)).toHaveBeenCalledWith(expect.objectContaining({
      name: '亚克力立牌',
      ip_id: 1,
      character_ids: [10],
      category_id: 100,
      merge_strategy: 'auto',
    }), expect.objectContaining({ suppressGlobalError: true }))
  })

  it('submits shop fields when creating goods', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.shop_platform = 'taobao'
    vm.formData.shop_name = '十二月谷子店'
    vm.formData.shop_url = 'https://shop.taobao.com/example'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(createGoods)).toHaveBeenCalledWith(expect.objectContaining({
      shop_platform: 'taobao',
      shop_name: '十二月谷子店',
      shop_url: 'https://shop.taobao.com/example',
    }), expect.objectContaining({ suppressGlobalError: true }))
  })

  it('blocks publish when the shop url is not http(s)', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.shop_platform = 'taobao'
    vm.formData.shop_name = '不安全店铺'
    vm.formData.shop_url = 'javascript:alert(1)'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(createGoods)).not.toHaveBeenCalled()
  })

  it('hydrates shop fields from goods detail when editing', async () => {
    vi.mocked(getGoodsDetail).mockResolvedValueOnce({
      id: 'shop-id',
      name: '店铺谷子',
      ip: { id: 1, name: '咒术回战' },
      characters: [{ id: 10, name: '五条悟' }],
      category: { id: 100, name: '吧唧' },
      theme: null,
      status: 'in_cabinet',
      location: null,
      location_path: '',
      quantity: 1,
      price: null,
      purchase_date: '',
      is_official: false,
      shop_platform: 'weidian',
      shop_name: '微店小店',
      shop_url: 'https://weidian.com/item/1',
      notes: '',
      main_photo: '',
      additional_photos: [],
      created_at: '',
      updated_at: '',
    } as any)
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
      params: { id: 'existing-id' },
    })
    await flushAsyncWork()
    const vm = wrapper.vm as any

    expect(vm.formData.shop_platform).toBe('weidian')
    expect(vm.formData.shop_name).toBe('微店小店')
    expect(vm.formData.shop_url).toBe('https://weidian.com/item/1')
  })

  it('auto-fills an empty goods name from one character, existing theme, and root category', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    vm.formData.name = ''
    vm.formData.ip = 1
    vm.formData.characters = [10]
    vm.formData.category = 200
    vm.formData.theme = 6
    await flushAsyncWork()

    expect(vm.formData.name).toBe('五条悟《群星邀约》镭射票')
  })

  it('uses the root category name when auto-filling from a child category', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    vm.formData.name = ''
    vm.formData.ip = 1
    vm.formData.characters = [10]
    vm.formData.category = 102
    vm.formData.theme = 6
    await flushAsyncWork()

    expect(vm.formData.name).toBe('五条悟《群星邀约》吧唧')
  })

  it('auto-fills from a newly typed theme name', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    vm.formData.name = ''
    vm.formData.ip = 1
    vm.formData.characters = [10]
    vm.formData.category = 200
    await vm.handleThemeChange('新主题')
    await flushAsyncWork()

    expect(vm.formData.name).toBe('五条悟《新主题》镭射票')
  })

  it('keeps auto-generated names in sync until the user edits the name', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    vm.formData.name = ''
    vm.formData.ip = 1
    vm.formData.characters = [10]
    vm.formData.category = 200
    vm.formData.theme = 6
    await flushAsyncWork()
    expect(vm.formData.name).toBe('五条悟《群星邀约》镭射票')

    vm.formData.category = 102
    await flushAsyncWork()
    expect(vm.formData.name).toBe('五条悟《群星邀约》吧唧')

    vm.formData.name = '用户自己写的名称'
    await flushAsyncWork()
    vm.formData.category = 200
    vm.formData.theme = '另一个主题'
    await flushAsyncWork()

    expect(vm.formData.name).toBe('用户自己写的名称')
  })

  it('allows auto-filling again after the user clears the name', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    vm.formData.name = '用户自己写的名称'
    await flushAsyncWork()
    vm.formData.ip = 1
    vm.formData.characters = [10]
    vm.formData.category = 200
    vm.formData.theme = 6
    await flushAsyncWork()
    expect(vm.formData.name).toBe('用户自己写的名称')

    vm.formData.name = ''
    await flushAsyncWork()

    expect(vm.formData.name).toBe('五条悟《群星邀约》镭射票')
  })

  it('does not auto-fill for multiple characters and clears an old auto-generated name', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    vm.formData.name = ''
    vm.formData.ip = 1
    vm.formData.characters = [10]
    vm.formData.category = 200
    vm.formData.theme = 6
    await flushAsyncWork()
    expect(vm.formData.name).toBe('五条悟《群星邀约》镭射票')

    vm.formData.characters = [10, 11]
    await flushAsyncWork()

    expect(vm.formData.name).toBe('')
  })

  it('asks to save a theme template after publishing with a theme created in this form', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.name = '新主题谷子'
    vm.formData.theme = '夏日主题'
    vm.formData.purchase_date = '2026-06-18'
    vm.formData.is_official = true
    vm.formData.notes = '模板备注'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(createGoods)).toHaveBeenCalledWith(expect.objectContaining({
      theme_id: 7,
      merge_strategy: 'auto',
    }), expect.objectContaining({ suppressGlobalError: true }))
    expect(vi.mocked(ElMessageBox.confirm)).toHaveBeenCalledWith(
      expect.stringContaining('主题模板'),
      expect.any(String),
      expect.objectContaining({
        showClose: false,
        closeOnClickModal: false,
        closeOnPressEscape: false,
        closeOnHashChange: false,
        confirmButtonText: '创建模板',
        cancelButtonText: '不创建模板',
      }),
    )
    expect(vi.mocked(saveThemeTemplate)).toHaveBeenCalledWith(7, {
      ip_id: 1,
      is_official: true,
      notes: '模板备注',
    })
    expect(vi.mocked(copyThemeImagesFromGoods)).toHaveBeenCalledWith(7, 'new-id')
  })

  it('syncs notes into the newly created theme after publishing', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.theme = '鍚屾澶囨敞涓婚'
    vm.formData.notes = '店铺：A\n工艺：烫金'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(patchTheme)).toHaveBeenCalledWith(7, {
      description: '店铺：A\n工艺：烫金',
    })
  })

  it('does not sync blank or default notes into the newly created theme', async () => {
    const blankWrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const blankVm = blankWrapper.vm as any
    await fillRequiredBasicFields(blankWrapper)
    blankVm.formData.theme = '绌虹櫧澶囨敞涓婚'
    blankVm.formData.notes = '   '
    await nextTick()

    await blankVm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(patchTheme)).not.toHaveBeenCalled()

    vi.clearAllMocks()
    vi.mocked(ElMessageBox.confirm).mockResolvedValue(undefined as never)
    vi.mocked(getThemeTemplate).mockResolvedValue({ template: null, images: [] })

    const defaultWrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const defaultVm = defaultWrapper.vm as any
    await fillRequiredBasicFields(defaultWrapper)
    defaultVm.formData.theme = '榛樿澶囨敞涓婚'
    defaultVm.formData.notes = '工艺：\n画师：\n主题：'
    await nextTick()

    await defaultVm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(patchTheme)).not.toHaveBeenCalled()
  })

  it('does not sync notes when publishing with an existing theme', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.theme = 7
    vm.formData.notes = '已有主题不应覆盖'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(patchTheme)).not.toHaveBeenCalled()
  })

  it('syncs notes into a newly created theme when saving a draft', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.theme = '鑽夌澶囨敞涓婚'
    vm.formData.notes = '草稿里的主题备注'
    await nextTick()

    await vm.submitByMode('draft')
    await flushAsyncWork()

    expect(vi.mocked(patchTheme)).toHaveBeenCalledWith(7, {
      description: '草稿里的主题备注',
    })
  })

  it('does not sync notes when the new goods is merged into an existing goods item', async () => {
    vi.mocked(createGoods).mockResolvedValueOnce({
      id: 'existing-id',
      saved_as_draft: false,
      merged: true,
    } as any)
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.theme = '鍚堝苟涓婚'
    vm.formData.notes = '合并时不写主题'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(patchTheme)).not.toHaveBeenCalled()
  })

  it('invalidates cached details immediately after a successful update even if photo upload fails', async () => {
    let detailStore!: ReturnType<typeof useGoodsDetailStore>
    vi.mocked(uploadMainPhoto).mockRejectedValueOnce(new Error('upload failed'))
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
      params: { id: 'existing-id' },
      prepare: (pinia) => {
        detailStore = useGoodsDetailStore(pinia)
      },
    })
    await vi.waitFor(() => {
      expect((wrapper.vm as any).formData.name).toBe('已有谷子')
    })

    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.setMainPhotoFromFile(new File(['image'], 'main.png', { type: 'image/png' }))
    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(updateGoods)).toHaveBeenCalled()
    expect(detailStore.getCachedGoodsDetail('existing-id')).toBeNull()
    expect(vi.mocked(ElMessage.error)).toHaveBeenCalledWith('upload failed')
  })

  it('keeps the create flow moving when syncing new theme notes fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(patchTheme).mockRejectedValueOnce(new Error('sync failed'))
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.theme = '澶辫触涓婚'
    vm.formData.notes = '同步失败也继续'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(patchTheme)).toHaveBeenCalled()
    expect(consoleError).toHaveBeenCalledWith('保存主题备注失败:', expect.any(Error))
    expect(vi.mocked(ElMessage.warning)).toHaveBeenCalledWith('主题备注保存失败')
    expect(pushMock).toHaveBeenCalledWith({ name: 'CloudShowcase' })
    consoleError.mockRestore()
  })

  it('does not save a template when the user declines the new-theme prompt', async () => {
    vi.mocked(ElMessageBox.confirm).mockRejectedValueOnce('cancel')
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.theme = '拒绝模板主题'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(saveThemeTemplate)).not.toHaveBeenCalled()
    expect(vi.mocked(copyThemeImagesFromGoods)).not.toHaveBeenCalled()
  })

  it('runs the new-theme template flow after editing with a newly created theme', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
      params: { id: 'existing-id' },
    })
    await flushAsyncWork()
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.name = 'Edited Goods'
    vm.formData.theme = 'Edited Fresh Theme'
    vm.formData.purchase_date = '2026-06-19'
    vm.formData.is_official = true
    vm.formData.notes = 'Edited theme notes'
    await nextTick()

    await vm.submitByMode('publish')
    await flushAsyncWork()

    expect(vi.mocked(updateGoods)).toHaveBeenCalledWith('existing-id', expect.objectContaining({
      theme_id: 7,
    }), expect.objectContaining({ suppressGlobalError: true }))
    expect(vi.mocked(patchTheme)).toHaveBeenCalledWith(7, {
      description: 'Edited theme notes',
    })
    expect(vi.mocked(saveThemeTemplate)).toHaveBeenCalledWith(7, {
      ip_id: 1,
      is_official: true,
      notes: 'Edited theme notes',
    })
    expect(vi.mocked(copyThemeImagesFromGoods)).toHaveBeenCalledWith(7, 'existing-id')
  })

  it('syncs new theme notes but does not save a template when editing as draft', async () => {
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
      params: { id: 'existing-id' },
    })
    await flushAsyncWork()
    const vm = wrapper.vm as any
    await fillRequiredBasicFields(wrapper)
    vm.formData.theme = 'Edited Draft Theme'
    vm.formData.notes = 'Edited draft notes'
    await nextTick()

    await vm.submitByMode('draft')
    await flushAsyncWork()

    expect(vi.mocked(updateGoods)).toHaveBeenCalledWith('existing-id', expect.objectContaining({
      theme_id: 7,
      status: 'draft',
    }), expect.objectContaining({ suppressGlobalError: true }))
    expect(vi.mocked(patchTheme)).toHaveBeenCalledWith(7, {
      description: 'Edited draft notes',
    })
    expect(vi.mocked(saveThemeTemplate)).not.toHaveBeenCalled()
    expect(vi.mocked(copyThemeImagesFromGoods)).not.toHaveBeenCalled()
  })

  it('fills only blank fields when selecting a theme with an existing template', async () => {
    vi.mocked(getThemeTemplate).mockResolvedValue(existingTemplatePayload)
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    vm.formData.name = '用户已填名称'
    vm.formData.ip = 1
    vm.formData.characters = [10]
    vm.formData.purchase_date = ''
    vm.formData.is_official = false
    vm.formData.notes = ''
    await nextTick()

    await vm.handleThemeChange(7)
    await flushAsyncWork()

    expect(vm.formData.name).toBe('用户已填名称')
    expect(vm.formData.ip).toBe(1)
    expect(vm.formData.characters).toEqual([10])
    expect(vm.formData.purchase_date).toBe('')
    expect(vm.formData.is_official).toBe(true)
    expect(vm.formData.notes).toBe('模板备注')
  })

  it('does not fill goods name or characters from a theme template', async () => {
    vi.mocked(getThemeTemplate).mockResolvedValue(existingTemplatePayload)
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any
    vm.formData.name = ''
    vm.formData.characters = []
    await nextTick()

    await vm.handleThemeChange(7)
    await flushAsyncWork()

    expect(vm.formData.name).toBe('')
    expect(vm.formData.characters).toEqual([])
    expect(vm.formData.ip).toBe(1)
    expect(vm.formData.purchase_date).toBe('')
  })

  it('can add selected theme images into the current additional photo queue', async () => {
    vi.mocked(getThemeTemplate).mockResolvedValue({
      ...existingTemplatePayload,
      images: [{ id: 101, image: '/media/themes/extra/poster.jpg', label: '海报' }],
    })
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any

    await vm.handleThemeChange(7)
    await flushAsyncWork()
    expect(vm.themeImagePickerVisible).toBe(true)

    vm.selectedThemeImageIds = [101]
    await vm.applySelectedThemeImages()
    await flushAsyncWork()

    expect(fetch).toHaveBeenCalledWith('http://api.test/media/themes/extra/poster.jpg')
    expect(vm.newAdditionalPhotoFiles).toHaveLength(1)
    expect(vm.newAdditionalPhotoFiles[0].label).toBe('海报')
  })

  it('initializes attachment photo sorting only on desktop', async () => {
    const createSpy = vi.spyOn(Sortable, 'create').mockReturnValue({
      destroy: vi.fn(),
    } as any)

    const desktopWrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    await flushAsyncWork()
    await (desktopWrapper.vm as any).initAdditionalPhotoSortable()
    expect(createSpy).toHaveBeenCalledWith(
      expect.any(HTMLElement),
      expect.objectContaining({ draggable: '.photo-item' }),
    )

    createSpy.mockClear()
    const mobileWrapper = await mountGoodsForm({
      width: 390,
      height: 844,
      maxTouchPoints: 1,
    })
    await flushAsyncWork()
    await (mobileWrapper.vm as any).initAdditionalPhotoSortable()
    expect(createSpy).not.toHaveBeenCalled()

    desktopWrapper.unmount()
    mobileWrapper.unmount()
    createSpy.mockRestore()
  })

  it('keeps the theme image picker open and warns when selected theme image fetch fails', async () => {
    vi.mocked(getThemeTemplate).mockResolvedValue({
      ...existingTemplatePayload,
      images: [{ id: 101, image: '/media/themes/extra/missing.jpg', label: '缺失图' }],
    })
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 404,
      blob: async () => new Blob(),
    })))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const wrapper = await mountGoodsForm({
      width: 1440,
      height: 900,
      maxTouchPoints: 0,
    })
    const vm = wrapper.vm as any

    await vm.handleThemeChange(7)
    await flushAsyncWork()
    vm.selectedThemeImageIds = [101]
    await expect(vm.applySelectedThemeImages()).resolves.toBeUndefined()
    await flushAsyncWork()

    expect(fetch).toHaveBeenCalledWith('http://api.test/media/themes/extra/missing.jpg')
    expect(vi.mocked(ElMessage.warning)).toHaveBeenCalledWith('主题图片加入失败')
    expect(vm.themeImagePickerVisible).toBe(true)
    expect(vm.newAdditionalPhotoFiles).toHaveLength(0)
    expect(consoleError).toHaveBeenCalledWith('主题图片加入失败:', expect.any(Error))
    consoleError.mockRestore()
  })
})
