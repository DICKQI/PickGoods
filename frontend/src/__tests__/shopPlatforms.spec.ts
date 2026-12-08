import { describe, expect, it } from 'vitest'
import { getShopPlatformMeta, isSafeShopUrl, resolveShopDisplay } from '@/utils/shopPlatforms'

describe('shopPlatforms', () => {
  it('only accepts http(s) shop urls', () => {
    expect(isSafeShopUrl('https://shop.taobao.com/example')).toBe(true)
    expect(isSafeShopUrl('http://weidian.com/item/1')).toBe(true)
    expect(isSafeShopUrl('javascript:alert(1)')).toBe(false)
    expect(isSafeShopUrl('ftp://shop.example.com/item')).toBe(false)
    expect(isSafeShopUrl('')).toBe(false)
    expect(isSafeShopUrl(null)).toBe(false)
  })

  it('resolves the platform logo, shop name, and safe link', () => {
    expect(getShopPlatformMeta('xiaohongshu')?.logo).toBe('/brand/xiaohongshu.png')

    expect(resolveShopDisplay({
      shop_platform: 'xiaohongshu',
      shop_name: '手作小店',
      shop_url: 'https://www.xiaohongshu.com/user/profile/abc',
    })).toEqual({
      platform: expect.objectContaining({ value: 'xiaohongshu', label: '小红书' }),
      name: '手作小店',
      url: 'https://www.xiaohongshu.com/user/profile/abc',
    })
  })

  it('drops unsafe links and returns null when no shop data exists', () => {
    expect(resolveShopDisplay({ shop_name: '小店', shop_url: 'javascript:alert(1)' })).toEqual({
      platform: null,
      name: '小店',
      url: null,
    })
    expect(resolveShopDisplay({})).toBeNull()
  })
})
