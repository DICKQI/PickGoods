import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import LocationMobileGoodsItem from '@/components/LocationMobileGoodsItem.vue'
import type { GoodsListItem } from '@/api/types'

const goods: GoodsListItem = {
  id: 'goods-1',
  name: '测试谷子',
  ip: { id: 1, name: '测试 IP' },
  characters: [
    { id: 1, name: '角色一', ip: { id: 1, name: '测试 IP' }, gender: 'other' },
    { id: 2, name: '角色二', ip: { id: 1, name: '测试 IP' }, gender: 'other' },
  ],
  category: { id: 1, name: '亚克力', parent: null, path_name: '亚克力', color_tag: '#D4AF37', order: 1 },
  location_path: '柜子/第一层',
  main_photo: 'https://example.com/goods.png',
  status: 'in_cabinet',
  quantity: 3,
  is_official: true,
}

const mountCard = (overrides: Partial<{ goods: GoodsListItem; selected: boolean }> = {}) =>
  mount(LocationMobileGoodsItem, {
    props: {
      goods,
      ...overrides,
    },
    global: {
      stubs: {
        SquarePaddedImage: {
          props: ['src'],
          template: '<img class="square-padded-image-stub" :src="src" />',
        },
      },
    },
  })

const source = readFileSync(resolve(process.cwd(), 'src/components/LocationMobileGoodsItem.vue'), 'utf8')

describe('LocationMobileGoodsItem', () => {
  it('renders an image-first goods card with identity, category and status', () => {
    const wrapper = mountCard()

    expect(wrapper.find('.item-media').exists()).toBe(true)
    expect(wrapper.get('.square-padded-image-stub').attributes('src')).toBe(goods.main_photo)
    expect(wrapper.get('.item-name').text()).toBe('测试谷子')
    expect(wrapper.get('.item-meta').text()).toBe('测试 IP · 角色一、角色二')
    expect(wrapper.get('.item-category').text()).toBe('亚克力')
    expect(wrapper.get('.item-status').text()).toBe('在柜')
    expect(wrapper.get('.item-attr-tag').text()).toBe('官谷')
  })

  it('renders the quantity badge only when quantity is greater than one', () => {
    expect(mountCard().get('.item-quantity').text()).toBe('x3')
    expect(mountCard({ goods: { ...goods, quantity: 1 } }).find('.item-quantity').exists()).toBe(false)
  })

  it('emits click from the card and select from the corner button', async () => {
    const wrapper = mountCard()

    await wrapper.trigger('click')
    expect(wrapper.emitted('click')?.[0]).toEqual([goods])

    await wrapper.get('[data-test="location-mobile-goods-select"]').trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual([goods])
  })

  it('marks selection with a ring and presses the corner button', () => {
    const wrapper = mountCard({ selected: true })
    const button = wrapper.get('[data-test="location-mobile-goods-select"]')

    expect(wrapper.classes()).toContain('is-selected')
    expect(button.attributes('aria-pressed')).toBe('true')
    expect(button.classes()).toContain('is-selected')
  })

  it('falls back to a placeholder and the 同人 tag without a photo or official flag', () => {
    const wrapper = mountCard({ goods: { ...goods, main_photo: null, is_official: false } })

    expect(wrapper.find('.square-padded-image-stub').exists()).toBe(false)
    expect(wrapper.get('.item-thumb-placeholder').text()).toBe('测')
    expect(wrapper.get('.item-attr-tag').text()).toBe('同人')
    expect(wrapper.get('.item-attr-tag').classes()).toContain('is-unofficial')
  })

  it('opens the same click event from the keyboard', async () => {
    const wrapper = mountCard()

    await wrapper.trigger('keydown', { key: 'Enter' })
    await wrapper.trigger('keydown', { key: ' ' })

    expect(wrapper.emitted('click')).toHaveLength(2)
  })

  it('keeps the card image square and the text block compact', () => {
    expect(source).toMatch(/\.item-media\s*{[\s\S]*?aspect-ratio: 1;/)
    expect(source).toMatch(/\.location-mobile-goods-item\s*{[\s\S]*?flex-direction: column;/)
    expect(source).toMatch(/\.item-name\s*{[\s\S]*?-webkit-line-clamp: 2;/)
    expect(source).toContain('statusLabelMap')
  })
})
