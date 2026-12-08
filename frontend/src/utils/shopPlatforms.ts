import type { ShopPlatform } from '@/api/types'

export interface ShopPlatformMeta {
  value: ShopPlatform
  label: string
  logo: string
  /** 可识别归属的注册域后缀；用于「平台与链接是否明显冲突」的判断 */
  hosts: string[]
  /** 社团资料里对应的字段名，社团页面复用同一份元数据 */
  clubField: 'taobao_url' | 'xiaohongshu_url' | 'weidian_url'
}

/** 与后端 `apps/goods/shop.py` 的 SHOP_URL_MAX_LENGTH 保持一致 */
export const SHOP_URL_MAX_LENGTH = 500

export const SHOP_PLATFORMS: ShopPlatformMeta[] = [
  {
    value: 'taobao',
    label: '淘宝',
    logo: '/brand/taobao.png',
    hosts: ['taobao.com', 'tmall.com', 'tb.cn'],
    clubField: 'taobao_url',
  },
  {
    value: 'xiaohongshu',
    label: '小红书',
    logo: '/brand/xiaohongshu.png',
    hosts: ['xiaohongshu.com', 'xhslink.com'],
    clubField: 'xiaohongshu_url',
  },
  {
    value: 'weidian',
    label: '微店',
    logo: '/brand/weidian.png',
    hosts: ['weidian.com', 'koudai.com'],
    clubField: 'weidian_url',
  },
]

export function getShopPlatformMeta(platform?: ShopPlatform | '' | null): ShopPlatformMeta | null {
  if (!platform) return null
  return SHOP_PLATFORMS.find(item => item.value === platform) ?? null
}

/**
 * 校验店铺链接，规则必须与后端 `normalize_shop_url` 逐条对齐。
 *
 * 后端会先拒绝的情况（不先在这里拦住，用户就会「填得进去、存不下来」）：
 * - 非 http/https、缺少主机、含空格、超过 500 字符；
 * - DRF/Django 的 URL 校验还要求主机名可解析成域名或 IP，
 *   例如 `http://a` 会被拒，而 `http://localhost:8080/x` 会通过。
 */
export function isValidShopUrl(url?: string | null): boolean {
  const value = (url ?? '').trim()
  if (!value) return false
  if (value.length > SHOP_URL_MAX_LENGTH) return false
  if (!/^https?:\/\//i.test(value)) return false
  if (/\s/.test(value)) return false
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  const hostname = parsed.hostname
  if (!hostname) return false
  // 与 Django URLValidator 一致：域名（含点）或 localhost 或 IP 字面量
  if (hostname === 'localhost') return true
  if (hostname.includes('.')) return true
  return false
}

/** 归整空值：与后端一样把空串/纯空白视作「没填」 */
export function normalizeShopUrl(url?: string | null): string | null {
  const value = (url ?? '').trim()
  return value ? value : null
}

/** 按域名后缀推断链接属于哪个平台；无法判断返回 null */
export function matchPlatformFromUrl(url?: string | null): ShopPlatform | null {
  const value = (url ?? '').trim()
  if (!value) return null
  let hostname = ''
  try {
    hostname = new URL(value).hostname.toLowerCase()
  } catch {
    return null
  }
  if (!hostname) return null
  for (const platform of SHOP_PLATFORMS) {
    for (const host of platform.hosts) {
      if (hostname === host || hostname.endsWith('.' + host)) return platform.value
    }
  }
  return null
}

/**
 * 平台与链接是否明显冲突。只拦「链接明确指向另一个已知平台」的情况，
 * 自建域名与短链变体一律放行，避免误伤（与后端规则一致）。
 */
export function validateShopConsistency(
  platform?: ShopPlatform | '' | null,
  url?: string | null,
): string | null {
  if (!platform || !url) return null
  const urlPlatform = matchPlatformFromUrl(url)
  if (!urlPlatform || urlPlatform === platform) return null
  const expected = getShopPlatformMeta(platform)?.label ?? platform
  const actual = getShopPlatformMeta(urlPlatform)?.label ?? urlPlatform
  return `链接看起来属于${actual}，与所选店铺类型（${expected}）不一致`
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
  const url = isValidShopUrl(input.shop_url) ? input.shop_url!.trim() : null
  if (!name && !url) return null
  return { platform, name: name || '店铺', url }
}
