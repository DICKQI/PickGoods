import request from '@/utils/request'
import type {
  GoodsListItem,
  GoodsDetail,
  GoodsAdditionalPhotosUploadResponse,
  GoodsCreateResponse,
  PaginatedResponse,
  GoodsSearchParams,
  GoodsInput,
  MoveGoodsResponse,
  GoodsStatsParams,
  GoodsStatsResponse,
  CharacterStatsResponse,
  OcrResult,
  ClassifyResult,
  GoodsImageMatchFeedbackPayload,
  GoodsImageMatchResult,
} from './types'

// 获取谷子列表
export function getGoodsList(params?: GoodsSearchParams) {
  return request.get<PaginatedResponse<GoodsListItem>>('/api/goods/', { params })
}

// 获取相似谷子随机展示列表
export function getSimilarRandomGoodsList(params?: GoodsSearchParams) {
  return request.get<PaginatedResponse<GoodsListItem>>('/api/goods/similar-random/', { params })
}

// 获取谷子统计图表数据（Dashboard）
export function getGoodsStats(params?: GoodsStatsParams) {
  return request.get<GoodsStatsResponse>('/api/goods/stats/', { params })
}

// 获取角色厨力统计页数据
export function getCharacterStats(id: number) {
  return request.get<CharacterStatsResponse>(`/api/characters/${id}/stats/`)
}

// 获取谷子详情
export function getGoodsDetail(id: string, options?: { suppressGlobalError?: boolean }) {
  return request.get<GoodsDetail>(`/api/goods/${id}/`, {
    suppressGlobalError: options?.suppressGlobalError,
  })
}

interface MutationOptions {
  /** 调用方自行展示错误时设为 true，避免全局拦截器再弹一次同样的提示 */
  suppressGlobalError?: boolean
}

// 创建谷子（主数据 JSON）。201 新建成功返回详情，200 合并成功返回详情且 merged: true
export function createGoods(data: GoodsInput, options?: MutationOptions) {
  return request.post<GoodsCreateResponse>('/api/goods/', data, {
    suppressGlobalError: options?.suppressGlobalError,
  })
}

// 更新谷子（主数据 JSON）
export function updateGoods(id: string, data: GoodsInput, options?: MutationOptions) {
  return request.put<GoodsDetail>(`/api/goods/${id}/`, data, {
    suppressGlobalError: options?.suppressGlobalError,
  })
}

/** 局部更新谷子字段（社团工作区发布/下架等轻量编辑使用） */
export function patchGoods(id: string, data: Partial<GoodsInput>) {
  return request.patch<GoodsDetail>(`/api/goods/${id}/`, data)
}

// 上传或更新主图
export function uploadMainPhoto(id: string, file: File) {
  const formData = new FormData()
  formData.append('main_photo', file)
  return request.post<GoodsDetail>(`/api/goods/${id}/upload-main-photo/`, formData)
}

// 上传或更新附加图片
export function uploadAdditionalPhotos(
  id: string,
  files?: File[],
  options?: {
    photoIds?: number[]
    label?: string
    clientUploadId?: string
  }
) {
  const formData = new FormData()
  // 添加多个文件（可选，只更新标签时不需要）
  if (files && files.length > 0) {
    files.forEach((file) => {
      formData.append('additional_photos', file)
    })
  }
  // 如果提供了 photoIds，用于更新已有图片
  if (options?.photoIds && options.photoIds.length > 0) {
    options.photoIds.forEach((photoId) => {
      formData.append('photo_ids', photoId.toString())
    })
  }
  // 如果提供了 label，为本次操作的所有图片添加标签
  if (options?.label !== undefined) {
    formData.append('label', options.label)
  }
  if (options?.clientUploadId) {
    formData.append('client_upload_id', options.clientUploadId)
  }
  return request.post<GoodsAdditionalPhotosUploadResponse>(
    `/api/goods/${id}/upload-additional-photos/`,
    formData,
  )
}

// 只更新附加图片的标签（不修改图片文件）
export function updateAdditionalPhotoLabel(
  id: string,
  photoIds: number[],
  label?: string
) {
  return uploadAdditionalPhotos(id, undefined, {
    photoIds,
    label: label || '',
  })
}

// 按完整 ID 列表重排附件图片
export function reorderAdditionalPhotos(id: string, photoIds: number[]) {
  return request.post<GoodsDetail>(`/api/goods/${id}/additional-photos/reorder/`, {
    photo_ids: photoIds,
  })
}

// 删除单张附加图片
export function deleteAdditionalPhoto(goodsId: string, photoId: number) {
  return request.delete<GoodsDetail>(`/api/goods/${goodsId}/additional-photos/${photoId}/`)
}

// 批量删除附加图片
export function deleteAdditionalPhotos(goodsId: string, photoIds: number[]) {
  const photoIdsStr = photoIds.join(',')
  return request.delete<GoodsDetail>(`/api/goods/${goodsId}/additional-photos/`, {
    params: { photo_ids: photoIdsStr },
  })
}

// 删除谷子
export function deleteGoods(id: string) {
  return request.delete(`/api/goods/${id}/`)
}

// OCR 识别订单截图
export function recognizeOrderImage(file: File, confidenceThreshold = 0.5) {
  const formData = new FormData()
  formData.append('image', file)
  formData.append('confidence_threshold', String(confidenceThreshold))
  return request.post<OcrResult>('/api/ocr/recognize/', formData, {
    timeout: 120000,
    suppressGlobalError: true,
  })
}

// 移动谷子排序（支持跨页锚点）
export function moveGoods(
  id: string,
  data: {
    anchor_id: string
    position: 'before' | 'after'
  },
) {
  return request.post<MoveGoodsResponse>(`/api/goods/${id}/move/`, data)
}

/** 对谷子主图进行品类形状分类 */
export function classifyGoodsImage(file: File) {
  const formData = new FormData()
  formData.append('image', file)
  return request.post<ClassifyResult>('/api/goods/classify-image/', formData, {
    suppressGlobalError: true,
  })
}

/** 上传照片，与当前用户谷仓内主图进行视觉匹配。 */
export function matchGoodsImage(file: File, signal?: AbortSignal) {
  const formData = new FormData()
  formData.append('image', file)
  return request.post<GoodsImageMatchResult>('/api/goods/match-image/', formData, {
    signal,
    timeout: 60000,
    suppressGlobalError: true,
  })
}

/** 记录用户对本次匹配结果的轻量反馈。 */
export function submitGoodsImageMatchFeedback(payload: GoodsImageMatchFeedbackPayload) {
  return request.post<{ detail: string; feedback: 'confirmed' | 'rejected'; goods_id: string | null }>(
    '/api/goods/match-feedback/',
    payload,
    { suppressGlobalError: true },
  )
}
