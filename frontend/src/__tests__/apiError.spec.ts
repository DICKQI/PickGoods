import { describe, expect, it } from 'vitest'
import { readApiErrorMessage } from '@/utils/apiError'

describe('readApiErrorMessage', () => {
  it('prefers detail when present', () => {
    const error = { response: { status: 400, data: { detail: '主题不属于当前用户' } } }
    expect(readApiErrorMessage(error)).toBe('主题不属于当前用户')
  })

  it('flattens DRF field errors with a chinese field label', () => {
    const error = {
      response: {
        status: 400,
        data: { shop_url: ['必须是 http 或 https URL'] },
      },
      message: 'Request failed with status code 400',
    }
    expect(readApiErrorMessage(error)).toBe('店铺链接：必须是 http 或 https URL')
  })

  it('does not prefix the label when the message already starts with it', () => {
    const error = {
      response: {
        status: 400,
        data: { shop_url: ['店铺链接必须是 http 或 https URL'] },
      },
    }
    expect(readApiErrorMessage(error)).toBe('店铺链接必须是 http 或 https URL')
  })

  it('handles nested arrays and dicts', () => {
    const nested = {
      response: { status: 400, data: { category_id: [{ message: '无效的主键' }] } },
    }
    expect(readApiErrorMessage(nested)).toBe('品类：无效的主键')

    const dict = {
      response: { status: 400, data: { shop_platform: { code: '该值不在允许范围内' } } },
    }
    expect(readApiErrorMessage(dict)).toBe('店铺类型：该值不在允许范围内')
  })

  it('does not duplicate the label when the message already mentions it', () => {
    const error = {
      response: { status: 400, data: { shop_url: ['店铺链接不能超过 500 个字符'] } },
    }
    expect(readApiErrorMessage(error)).toBe('店铺链接不能超过 500 个字符')
  })

  it('falls back to a neutral message for axios english errors', () => {
    const error = {
      response: { status: 500, data: {} },
      message: 'Request failed with status code 500',
    }
    expect(readApiErrorMessage(error)).toBe('请求失败（HTTP 500）')
  })

  it('keeps useful non-axios messages', () => {
    expect(readApiErrorMessage({ message: 'Network Error' })).toBe('Network Error')
  })

  it('uses the provided fallback when nothing is available', () => {
    expect(readApiErrorMessage({}, '提交失败')).toBe('提交失败')
    expect(readApiErrorMessage(null, '提交失败')).toBe('提交失败')
  })
})
