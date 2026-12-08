/**
 * 从 axios 错误里提取可读的中文提示。
 *
 * 背景：DRF 的字段级错误形如 `{"shop_url": ["店铺链接必须是 http 或 https URL"]}`，
 * 没有 `detail` 字段。各页面之前只读 `data.detail`，于是一律退化成
 * "Request failed with status code 400" 这种对用户毫无意义的英文。
 */

/** 后端字段名 → 中文，仅覆盖会出现在表单校验里的字段 */
const FIELD_LABELS: Record<string, string> = {
  shop_platform: '店铺类型',
  shop_name: '店铺名称',
  shop_url: '店铺链接',
  name: '谷子名称',
  ip_id: 'IP 作品',
  category_id: '品类',
  character_ids: '角色',
  theme_id: '主题',
  location: '位置',
  quantity: '数量',
  price: '价格',
  purchase_date: '入手日期',
  notes: '备注',
  status: '状态',
  source_photo_ids: '来源图片',
  non_field_errors: '请求',
}

function firstMessage(value: unknown): string | null {
  if (typeof value === 'string') {
    return value.trim() || null
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const message = firstMessage(item)
      if (message) return message
    }
    return null
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      const message = firstMessage(item)
      if (message) return message
    }
  }
  return null
}

/**
 * @param error axios 抛出的错误
 * @param fallback 无法解析时的兜底文案
 */
export function readApiErrorMessage(error: any, fallback = '请求失败'): string {
  const data = error?.response?.data

  // 1) 明确的 detail
  if (typeof data?.detail === 'string' && data.detail.trim()) {
    return data.detail.trim()
  }

  // 2) 字段级错误：取第一个，并带上中文字段名
  if (data && typeof data === 'object') {
    for (const [field, value] of Object.entries(data as Record<string, unknown>)) {
      const message = firstMessage(value)
      if (!message) continue
      const label = FIELD_LABELS[field]
      // 后端文案本身以字段名开头时不再重复加前缀，避免「店铺链接：店铺链接必须…」
      if (!label || message.startsWith(label)) return message
      return `${label}：${message}`
    }
  }

  // 3) axios 自己的英文信息（如超时、断网），尽量翻译成中性描述
  const raw = typeof error?.message === 'string' ? error.message : ''
  if (raw && !/^Request failed with status code/i.test(raw)) {
    return raw
  }
  if (raw) {
    const status = error?.response?.status
    return status ? `请求失败（HTTP ${status}）` : fallback
  }
  return fallback
}
