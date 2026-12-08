import type { ShopPlatform } from '@/api/types'

export interface ShopPlatformMeta {
  value: ShopPlatform
  label: string
  logo: string
  host: string
}

export const SHOP_PLATFORMS: ShopPlatformMeta[] = [
  { value: 'taobao', label: '淘宝', logo: '/brand/taobao.png', host: 'shop.taobao.com' },
  { value: 'xiaohongshu', label: '小红书', logo: '/brand/xiaohongshu.png', host: 'xiaohongshu.com' },
  { value: 'weidian', label: '微店', logo: '/brand/weidian.png', host: 'weidian.com' },
]

export function getShopPlatformMeta(platform?: ShopPlatform | '' | null): ShopPlatformMeta | null {
  if (!platform) return null
  return SHOP_PLATFORMS.find(item => item.value === platform) ?? null
}

export function isSafeShopUrl(url?: string | null): boolean {
  const value = url?.trim()
  if (!value) return false
  return /^https?:\/\/[^\s]+$/i.test(value)
}

export interface ShopDisplay {
  platform: ShopPlatformMeta | null
  name: string
  url: string | null
}

export function resolveShopDisplay(input: {
  shop_platform?: ShopPlatform | '' | null
  shop_name?: string | null
  shop_url?: string | null
}): ShopDisplay | null {
  const platform = getShopPlatformMeta(input.shop_platform)
  const name = input.shop_name?.trim() || platform?.label || ''
  const url = isSafeShopUrl(input.shop_url) ? input.shop_url!.trim() : null
  if (!name && !url) return null
  return { platform, name: name || '店铺', url }
}
