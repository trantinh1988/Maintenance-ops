import api from '../../utils/api'

/**
 * Ảnh thiết bị công trình (backend services/equipment_photos.py) — tối đa 5 ảnh / thiết bị.
 * API: GET/POST /equipment/:id/photos/, PATCH/DELETE /equipment/:id/photos/:pid/, …/:pid/file/?variant=thumb
 * (xem = mọi người đăng nhập, nên Bảng công việc cũng tải được ảnh).
 */
export const MAX_EQUIPMENT_PHOTOS = 5
export const EQUIPMENT_PHOTO_BASE = '/equipment'

export const EQUIPMENT_PHOTO_KINDS = [
  { value: 'overview', label: 'Tổng thể' },
  { value: 'label', label: 'Tem nhãn / serial' },
  { value: 'location', label: 'Vị trí lắp đặt' },
  { value: 'other', label: 'Khác' },
]

export const equipmentPhotoKindLabel = (kind) =>
  EQUIPMENT_PHOTO_KINDS.find((k) => k.value === kind)?.label || 'Khác'

export const equipmentPhotoUrl = (equipmentId, photoId, variant = 'thumb') =>
  `${EQUIPMENT_PHOTO_BASE}/${equipmentId}/photos/${photoId}/file/${variant === 'thumb' ? '?variant=thumb' : ''}`

// Ảnh nhỏ nhớ trong phiên (blob URL) — danh sách vẽ lại không tải lại
const thumbCache = new Map()

export async function equipmentThumbSrc(equipmentId, photoId) {
  const key = `${equipmentId}:${photoId}`
  if (!thumbCache.has(key)) {
    const request = api
      .get(equipmentPhotoUrl(equipmentId, photoId, 'thumb'), { responseType: 'blob' })
      .then((res) => URL.createObjectURL(res.data))
    request.catch(() => thumbCache.delete(key))
    thumbCache.set(key, request)
  }
  return thumbCache.get(key)
}

/** Ảnh lớn: blob URL mới — người gọi tự thu hồi khi đóng. */
export async function equipmentFullSrc(equipmentId, photoId) {
  const res = await api.get(equipmentPhotoUrl(equipmentId, photoId, 'full'), { responseType: 'blob' })
  return URL.createObjectURL(res.data)
}
