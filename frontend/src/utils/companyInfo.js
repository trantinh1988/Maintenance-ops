/**
 * Thông tin công ty (Hệ thống → Cài đặt → Liên hệ) — một nguồn cho trang Đăng nhập, favicon, đầu menu
 * (tên ứng dụng, tên viết tắt, website) và đầu báo cáo.
 *
 * - Tải một lần khi mở app từ `GET /api/public/company/` (không cần đăng nhập), giữ bản gần nhất ở
 *   localStorage để lần mở sau hiện ngay đúng logo / tên. Lỗi mạng = dùng bản đã lưu hoặc mặc định.
 * - `COMPANY_NAME`, `COMPANY_HOTLINE`, `COMPANY_ADDRESS` là live binding: file import vẫn viết như hằng số,
 *   giá trị tự đổi sau khi tải / lưu cài đặt.
 * - Logo: chưa tải lên = `/img/logo.png`; có logo = URL kèm `?v=` (backend cache 1 năm, đổi logo = URL mới).
 */
import { useSyncExternalStore } from 'react'
import { getApiBaseURL } from './api'

export const DEFAULT_LOGO = '/img/logo.png'
const STORAGE_KEY = 'mo_company_info'

export const DEFAULT_COMPANY = Object.freeze({
  name: 'Công Ty TNHH TV TM DV Gia Bảo',
  address: '',
  hotline: '028 6264 8569',
  appTitle: 'Bảo trì & Dự án - GBC',
  appShort: 'GBC',
  website: 'https://giabaosecurity.vn',
  loginLogoSize: 76,
  version: 'default',
  hasLogo: false,
})

export let COMPANY_NAME = DEFAULT_COMPANY.name
export let COMPANY_HOTLINE = DEFAULT_COMPANY.hotline
export let COMPANY_ADDRESS = DEFAULT_COMPANY.address

let current = DEFAULT_COMPANY
const listeners = new Set()

function normalize(data) {
  if (!data || typeof data !== 'object') return DEFAULT_COMPANY
  const text = (value, fallback) => (typeof value === 'string' && value.trim() ? value.trim() : fallback)
  const hasLogo = Boolean(data.logo_url || data.hasLogo)
  // API trả snake_case, bản lưu localStorage là camelCase
  const pick = (snake, camel) => (data[snake] !== undefined ? data[snake] : data[camel])
  const website = pick('website', 'website')
  const size = Number(pick('login_logo_size', 'loginLogoSize'))
  return Object.freeze({
    name: text(data.name, DEFAULT_COMPANY.name),
    address: text(data.address, ''),
    hotline: text(data.hotline, DEFAULT_COMPANY.hotline),
    appTitle: text(pick('app_title', 'appTitle'), DEFAULT_COMPANY.appTitle),
    appShort: text(pick('app_short', 'appShort'), DEFAULT_COMPANY.appShort),
    // website: chuỗi rỗng = admin đã bỏ (không hiện); thiếu khóa (bản cũ) = mặc định
    website: typeof website === 'string' ? website.trim() : DEFAULT_COMPANY.website,
    loginLogoSize: Number.isFinite(size) && size >= 40 && size <= 200 ? size : DEFAULT_COMPANY.loginLogoSize,
    version: hasLogo ? text(data.version, 'default') : 'default',
    hasLogo,
  })
}

function set(next) {
  const prevVersion = current.version
  current = next
  COMPANY_NAME = next.name
  COMPANY_HOTLINE = next.hotline
  COMPANY_ADDRESS = next.address
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // trình duyệt chặn lưu trữ: vẫn dùng được trong phiên này
  }
  listeners.forEach((listener) => listener(prevVersion !== next.version))
}

// Bản đã lưu lần trước — hiện ngay khi mở app, trước khi API trả về
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null')
  if (saved) {
    current = normalize(saved)
    COMPANY_NAME = current.name
    COMPANY_HOTLINE = current.hotline
    COMPANY_ADDRESS = current.address
  }
} catch {
  // bỏ qua bản lưu hỏng
}

export const getCompanyInfo = () => current

/** URL logo hiện tại (tuyệt đối theo API khi đã tải logo riêng). */
export function companyLogoUrl(info = current) {
  if (!info.hasLogo) return DEFAULT_LOGO
  return `${getApiBaseURL()}/public/company/logo/?v=${encodeURIComponent(info.version)}`
}

/** Tên miền để hiện (bỏ https:// và www.), '' nếu không có website. */
export function websiteLabel(info = current) {
  if (!info.website) return ''
  try {
    return new URL(info.website).host.replace(/^www\./, '')
  } catch {
    return info.website
  }
}

/** Dòng liên hệ dưới tên công ty trong báo cáo: "Hotline: … · Địa chỉ: …". */
export function companyContactLine(info = current) {
  const parts = []
  if (info.hotline) parts.push(`Hotline: ${info.hotline}`)
  if (info.address) parts.push(`Địa chỉ: ${info.address}`)
  return parts.join(' · ')
}

/** Nhận dữ liệu từ API (public hoặc trang Cài đặt sau khi lưu). */
export function applyCompanyInfo(data) {
  set(normalize(data))
}

let loading = null
export function loadCompanyInfo() {
  if (!loading) {
    loading = fetch(`${getApiBaseURL()}/public/company/`, { headers: { Accept: 'application/json' } })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) applyCompanyInfo(data)
      })
      .catch(() => {})
      .finally(() => {
        loading = null
      })
  }
  return loading
}

/** listener(logoChanged: boolean) */
export function subscribeCompanyInfo(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useCompanyInfo() {
  return useSyncExternalStore(subscribeCompanyInfo, getCompanyInfo, getCompanyInfo)
}
