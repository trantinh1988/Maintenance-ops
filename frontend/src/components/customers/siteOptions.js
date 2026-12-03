/**
 * Danh mục công trình cho ô «Công trình» của Sửa chữa / Hạng mục nhỏ / Dự án — GET /site-options/
 * (services/customer_sites.py: công trình bảo trì + công trình khách hàng, kèm địa chỉ, liên hệ chính, khách hàng).
 * Nhớ trong phiên 5 phút; thêm / sửa công trình thì `forgetSiteOptions()`.
 */
import api from '../../utils/api'
import { foldText } from '../filters/filterBarModel'

const TTL = 5 * 60 * 1000
let state = { at: 0, data: null, promise: null }

export function loadSiteOptions({ force = false } = {}) {
  if (!force && state.data && Date.now() - state.at < TTL) return Promise.resolve(state.data)
  if (!force && state.promise) return state.promise
  state.promise = api.get('/site-options/')
    .then((r) => {
      state = { at: Date.now(), data: { sites: r.data?.sites || [], canCreate: !!r.data?.can_create }, promise: null }
      return state.data
    })
    .catch((err) => {
      state.promise = null
      throw err
    })
  return state.promise
}

export function forgetSiteOptions() {
  state = { at: 0, data: null, promise: null }
}

export const siteKey = (name) => foldText(name).trim().replace(/\s+/g, ' ')

export const siteSearchText = (s) => foldText([s.name, s.code, s.address, s.zone].join(' | '))

/** Giá trị gửi API: undefined = không gửi (giữ nguyên), null → 'none' = bỏ công trình */
export const sitePayload = (value) => (value === undefined ? {} : { site_id: value ?? 'none' })

export const SITE_TYPE_LABEL = { building: 'Công trình bảo trì', site: 'Công trình khách hàng' }
