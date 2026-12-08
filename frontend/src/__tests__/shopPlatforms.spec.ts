import { describe, expect, it } from 'vitest'
import {
  SHOP_PLATFORMS,
  isValidShopUrl,
  matchPlatformFromUrl,
  normalizeShopUrl,
  resolveShopDisplay,
  validateShopConsistency,
} from '@/utils/shopPlatforms'

/**
 * 这份矩阵与后端 `apps/goods/tests/test_shop_fields.py` 的
 * `test_frontend_accepted_urls_are_accepted_by_backend` 共用同一组输入。
 * 两边必须给出相同结论，否则会出现「前端填得进去、后端存不下来」。
 */
const ACCEPTED_URLS = [
  'https://shop.taobao.com/example',
  'http://weidian.com/item/1',
  'http://localhost:8080/x',
  'http://127.0.0.1/x',
  'http://192.168.1.10/shop',
  'https://www.xiaohongshu.com/user/profile/abc',
  'https://shop.taobao.com/x?q=1#f',
]

const REJECTED_URLS = [
  'javascript:alert(1)',
  'ftp://shop.example.com/item',
  '//evil.com/x',
  'shop.taobao.com/x',
  'https://',
  'https://shop.taobao.com/a b',
  'http://a',
  'not a url',
  '',
]

describe('shopPlatforms', () => {
  it.each(ACCEPTED_URLS)('accepts url accepted by the backend: %s', (url) => {
    expect(isValidShopUrl(url)).toBe(true)
  })

  it.each(REJECTED_URLS)('rejects url rejected by the backend: %s', (url) => {
    expect(isValidShopUrl(url)).toBe(false)
  })

  it('treats null and blank as missing', () => {
    expect(isValidShopUrl(null)).toBe(false)
    expect(isValidShopUrl('   ')).toBe(false)
  })

  it('rejects urls longer than the backend limit', () => {
    const tooLong = 'https://a.com/' + 'a'.repeat(600)
    expect(isValidShopUrl(tooLong)).toBe(false)
  })

  it('normalizes blank urls to null', () => {
    expect(normalizeShopUrl('  https://weidian.com/x  ')).toBe('https://weidian.com/x')
    expect(normalizeShopUrl('   ')).toBeNull()
    expect(normalizeShopUrl(null)).toBeNull()
  })

  it('matches platform by domain suffix', () => {
    expect(matchPlatformFromUrl('https://shop123.taobao.com/x')).toBe('taobao')
    expect(matchPlatformFromUrl('https://detail.tmall.com/x')).toBe('taobao')
    expect(matchPlatformFromUrl('https://m.tb.cn/abc')).toBe('taobao')
    expect(matchPlatformFromUrl('https://www.xiaohongshu.com/user/x')).toBe('xiaohongshu')
    expect(matchPlatformFromUrl('https://weidian.com/item/1')).toBe('weidian')
    expect(matchPlatformFromUrl('https://koudai.com/item/1')).toBe('weidian')
    expect(matchPlatformFromUrl('https://merchant.example.com/x')).toBeNull()
    expect(matchPlatformFromUrl('https://nottaobao.com.evil.example/x')).toBeNull()
    expect(matchPlatformFromUrl(null)).toBeNull()
  })

  it('flags a platform and url mismatch', () => {
    expect(validateShopConsistency('taobao', 'https://weidian.com/item/1'))
      .toContain('微店')
    expect(validateShopConsistency('taobao', 'https://shop.taobao.com/x')).toBeNull()
    // 无法识别归属的自建域名 / 短链一律放行
    expect(validateShopConsistency('taobao', 'https://merchant.example.com/x')).toBeNull()
    expect(validateShopConsistency('', 'https://weidian.com/x')).toBeNull()
    expect(validateShopConsistency('taobao', null)).toBeNull()
  })

  it('resolves the platform logo, shop name, and safe link', () => {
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

  it('exposes a club field for every platform so club pages can reuse it', () => {
    expect(SHOP_PLATFORMS.map(item => item.clubField)).toEqual([
      'taobao_url',
      'xiaohongshu_url',
      'weidian_url',
    ])
  })
})
