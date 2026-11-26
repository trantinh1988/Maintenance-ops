// Ảnh nền riêng của sự kiện cho thiệp in / ảnh JPG (cùng ảnh + cùng độ tối với thiệp online).
// Tải qua API quản trị (JWT, cùng nguồn) → data URL: vẽ được lên canvas (không «bẩn» canvas) và dùng được
// trong cửa sổ in. Nhớ theo sự kiện + lần sửa.
import api from '../../utils/api'

const cache = new Map()

export function eventBackgroundKey(event) {
  return event?.has_background ? `${event.id}:${event.updated_at || ''}` : ''
}

/** data URL của ảnh nền riêng, hoặc null khi sự kiện không có ảnh nền / tải lỗi. */
export function loadEventBackground(event) {
  const key = eventBackgroundKey(event)
  if (!key) return Promise.resolve(null)
  if (!cache.has(key)) {
    const job = api.get(`/invite-events/${event.id}/background-image/`, { responseType: 'blob' })
      .then((r) => new Promise((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || '') || null)
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(r.data)
      }))
      .catch(() => { cache.delete(key); return null })
    cache.set(key, job)
  }
  return cache.get(key)
}

/** Độ tối lớp phủ màu nền (0–0,9) — như `.bg-photo::after` của trang thiệp. */
export const backgroundDim = (event) => Math.max(0, Math.min(90, Number(event?.background_dim ?? 55))) / 100
