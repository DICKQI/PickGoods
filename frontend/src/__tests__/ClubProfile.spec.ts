import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import ClubProfile from '@/views/club/ClubProfile.vue'
import { useAuthStore } from '@/stores/auth'
import type { Club } from '@/api/types'

vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), error: vi.fn() },
}))

vi.mock('@/api/clubs', () => ({
  getMyClub: vi.fn(),
  updateMyClub: vi.fn(),
  uploadMyClubAvatar: vi.fn(),
}))

import * as clubApi from '@/api/clubs'

const source = readFileSync(resolve(process.cwd(), 'src/views/club/ClubProfile.vue'), 'utf8')

const club: Club = {
  id: 1,
  name: '星光社团',
  avatar: null,
  description: '',
  announcement: '',
  contact_name: '',
  contact_phone: '',
  contact_email: '',
  taobao_url: null,
  xiaohongshu_url: null,
  weidian_url: null,
  store_links: [{ label: '其他入口', url: 'https://example.com' }],
  address: '',
  business_hours: '',
  goods_count: 0,
  created_at: '',
  updated_at: '',
}

const ButtonStub = {
  props: { loading: Boolean },
  emits: ['click'],
  template: '<button @click="$emit(\'click\')"><slot /></button>',
}

const InputStub = {
  inheritAttrs: false,
  props: { modelValue: { type: [String, null], default: '' } },
  emits: ['update:modelValue'],
  template: '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
}

const passthrough = (tag = 'div') => ({ template: `<${tag}><slot /></${tag}>` })

async function mountPage() {
  setActivePinia(createPinia())
  vi.mocked(clubApi.getMyClub).mockResolvedValue(club)
  vi.mocked(clubApi.updateMyClub).mockResolvedValue(club)
  const wrapper = mount(ClubProfile, {
    global: {
      directives: { loading: {} },
      stubs: {
        ElAvatar: passthrough(),
        ElButton: ButtonStub,
        ElForm: passthrough('form'),
        ElFormItem: passthrough(),
        ElIcon: passthrough('span'),
        ElInput: InputStub,
        ElUpload: passthrough(),
      },
    },
  })
  await flushPromises()
  return wrapper
}

describe('ClubProfile 平台入口', () => {
  beforeEach(() => vi.clearAllMocks())

  it('只展示三个固定平台输入项，logo 复用统一元数据', () => {
    expect(source).toContain('平台入口')
    // logo / 标签 / 示例域名只在 @/utils/shopPlatforms 维护一份：
    // 页面本身不应再硬编码品牌图路径，否则加平台要改四处。
    expect(source).toContain('SHOP_PLATFORMS')
    expect(source).not.toContain('/brand/taobao.png')
    expect(source).not.toContain('其他入口（每行：标签 | URL）')
    expect(source).not.toContain('storeLinksText')
    expect(source).toContain('v-model="form[platform.key]"')
  })

  it('渲染三个平台入口并使用本地品牌图', async () => {
    const wrapper = await mountPage()
    const logos = wrapper.findAll('.platform-card__logo img').map(img => img.attributes('src'))

    expect(logos).toEqual(['/brand/taobao.png', '/brand/xiaohongshu.png', '/brand/weidian.png'])
    expect(wrapper.findAll('.platform-card')).toHaveLength(3)
  })

  it('保存时提交三个平台字段且不覆盖后端保留的自定义链接', async () => {
    const wrapper = await mountPage()
    const vm = wrapper.vm as unknown as {
      form: Club
      save: () => Promise<void>
    }
    vm.form.taobao_url = 'https://shop.taobao.com/demo'
    vm.form.xiaohongshu_url = 'https://www.xiaohongshu.com/demo'
    vm.form.weidian_url = null
    await vm.save()

    expect(clubApi.updateMyClub).toHaveBeenCalledWith(expect.objectContaining({
      taobao_url: 'https://shop.taobao.com/demo',
      xiaohongshu_url: 'https://www.xiaohongshu.com/demo',
      weidian_url: null,
    }))
    expect(clubApi.updateMyClub).not.toHaveBeenCalledWith(expect.objectContaining({ store_links: expect.anything() }))
  })

  it('保存后同步工作区标题使用的社团摘要', async () => {
    const wrapper = await mountPage()
    const authStore = useAuthStore()
    authStore.user = {
      id: 1,
      username: 'club-user',
      role: 'User',
      account_type: 'club',
      approval_status: 'approved',
      club: { id: 1, name: club.name, avatar: club.avatar },
    }
    const updatedClub = { ...club, name: '星河社团' }
    vi.mocked(clubApi.updateMyClub).mockResolvedValueOnce(updatedClub)

    await (wrapper.vm as unknown as { save: () => Promise<void> }).save()

    expect(authStore.user?.club).toEqual({ id: 1, name: '星河社团', avatar: null })
  })

  it('头像上传提供图片类型和大小校验，并在成功后刷新资料', async () => {
    const wrapper = await mountPage()
    vi.mocked(clubApi.uploadMyClubAvatar).mockResolvedValue({ ...club, avatar: '/media/avatar.png' })
    const vm = wrapper.vm as unknown as { uploadAvatar: (file: File) => Promise<boolean>; form: Club }

    await vm.uploadAvatar(new File(['image'], 'avatar.png', { type: 'image/png' }))
    expect(clubApi.uploadMyClubAvatar).toHaveBeenCalledWith(expect.any(File))
    expect(vm.form.avatar).toBe('/media/avatar.png')

    vi.mocked(clubApi.uploadMyClubAvatar).mockClear()
    await vm.uploadAvatar(new File(['text'], 'avatar.txt', { type: 'text/plain' }))
    expect(clubApi.uploadMyClubAvatar).not.toHaveBeenCalled()
    expect(source).toContain('accept="image/*"')
    expect(source).toContain('MAX_AVATAR_SIZE')
  })

  it('社团资料不提供登录信息修改入口', () => {
    expect(source).not.toContain('club-account-management')
    expect(source).not.toContain('updateCurrentAccount')
  })

  it('移动端将保存操作固定在底部导航上方并移除页头说明', () => {
    expect(source).toContain('class="mobile-save-dock"')
    expect(source).toContain('bottom: calc(64px + env(safe-area-inset-bottom));')
    expect(source).toContain('class="save-button save-button--mobile"')
    expect(source).not.toContain('公开资料会展示在社团主页哦~ 申请理由只会悄悄给管理员看')
  })

  it('窄屏分区标题保持单行且说明可占用剩余空间', () => {
    expect(source).toMatch(/\.form-section__heading h3\s*\{[^}]*flex: none;[^}]*white-space: nowrap;/s)
    expect(source).toMatch(/\.form-section__heading span\s*\{[^}]*min-width: 0;/s)
  })
})
