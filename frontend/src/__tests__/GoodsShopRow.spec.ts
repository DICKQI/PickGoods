import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import GoodsShopRow from '@/components/goods-detail/GoodsShopRow.vue'

const mountRow = (detail: any) => mount(GoodsShopRow, { props: { detail } })

describe('GoodsShopRow', () => {
  it('renders logo, name and external link when everything is set', () => {
    const wrapper = mountRow({
      shop_platform: 'taobao',
      shop_name: '十二月谷子店',
      shop_url: 'https://shop.taobao.com/example',
    })

    expect(wrapper.find('.goods-shop-logo').attributes('src')).toBe('/brand/taobao.png')
    const link = wrapper.get('.goods-shop-link')
    expect(link.text()).toBe('十二月谷子店')
    expect(link.attributes('href')).toBe('https://shop.taobao.com/example')
    // 新窗口打开必须同时禁用 opener，避免被打开的页面操作原页面
    expect(link.attributes('rel')).toBe('noopener noreferrer')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('aria-label')).toContain('在新窗口打开')
  })

  it('renders a plain name when the url is missing', () => {
    const wrapper = mountRow({
      shop_platform: 'weidian',
      shop_name: '无链接小店',
      shop_url: null,
    })

    expect(wrapper.find('.goods-shop-link').exists()).toBe(false)
    expect(wrapper.get('.goods-shop-name').text()).toBe('无链接小店')
    expect(wrapper.find('.goods-shop-logo').attributes('src')).toBe('/brand/weidian.png')
  })

  it('drops unsafe links instead of rendering them as anchors', () => {
    const wrapper = mountRow({
      shop_name: '危险小店',
      shop_url: 'javascript:alert(1)',
    })

    expect(wrapper.find('.goods-shop-link').exists()).toBe(false)
    expect(wrapper.text()).toContain('危险小店')
  })

  it('renders nothing when no shop data exists', () => {
    expect(mountRow({}).find('.goods-shop-row').exists()).toBe(false)
    expect(mountRow(null).find('.goods-shop-row').exists()).toBe(false)
  })
})
