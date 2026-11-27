/**
 * Logo + đầu trang cho báo cáo HTML / PDF / In (cửa sổ in mới nên logo phải nhúng base64).
 * Logo, tên, hotline, địa chỉ lấy từ thông tin công ty (utils/companyInfo.js — Cài đặt → Liên hệ).
 */
import {
  companyLogoUrl, getCompanyInfo, subscribeCompanyInfo,
} from './companyInfo'

const toAbsolute = (url) => {
  if (url.startsWith('http') || url.startsWith('data:')) return url
  return window.location.origin + (url.startsWith('/') ? url : `/${url}`)
}

const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onloadend = () => resolve(reader.result)
  reader.onerror = reject
  reader.readAsDataURL(blob)
})

const imageToBase64 = async (imageUrl) => {
  const response = await fetch(toAbsolute(imageUrl))
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return blobToDataUrl(await response.blob())
}

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

// `path` là getter: luôn là logo hiện tại (logo riêng của công ty hoặc /img/logo.png)
const LOGO_CONFIG = {
  get path() {
    return companyLogoUrl()
  },
  maxWidth: 75,
  maxHeight: 40,
}

/**
 * Gắn logo công ty làm favicon tab trình duyệt.
 * Không đụng apple-touch-icon: icon Màn hình chính iPhone là bộ icon app riêng
 * (/img/apple-touch-icon.png, nền trắng đặc — iOS tô đen phần trong suốt; logo
 * báo cáo nhiều chữ nhỏ thu xuống 60px không đọc được).
 */
export function setAppFavicon() {
  const href = LOGO_CONFIG.path
  document
    .querySelectorAll('link[rel="icon"], link[rel="shortcut icon"]')
    .forEach((el) => el.remove())

  const icon = document.createElement('link')
  icon.rel = 'icon'
  icon.type = 'image/png'
  icon.href = href
  document.head.appendChild(icon)
}

// Cache base64 theo URL logo — đổi logo thì URL đổi, cache tự bỏ
let logoCache = { url: '', data: null }
let logoLoad = null

subscribeCompanyInfo((logoChanged) => {
  if (!logoChanged) return
  logoCache = { url: '', data: null }
  logoLoad = null
  setAppFavicon()
})

/** Tải trước logo (base64). Logo riêng lỗi → thử logo mặc định. */
export const preloadLogo = async () => {
  const url = LOGO_CONFIG.path
  if (logoCache.url === url && logoCache.data) return logoCache.data
  if (logoLoad?.url === url) return logoLoad.promise

  const promise = (async () => {
    try {
      let data
      try {
        data = await imageToBase64(url)
      } catch (error) {
        if (url === '/img/logo.png') throw error
        data = await imageToBase64('/img/logo.png')
      }
      logoCache = { url, data }
      return data
    } catch (error) {
      console.warn('Không tải được logo báo cáo:', error)
      return null
    } finally {
      if (logoLoad?.promise === promise) logoLoad = null
    }
  })()
  logoLoad = { url, promise }
  return promise
}

/** Thẻ <img> logo (base64) hoặc '' nếu không tải được. */
export const loadLogoHTML = async () => {
  const base64 = await preloadLogo()
  if (!base64) return ''
  return `<img src="${base64}" alt="Logo" class="logo" style="width: ${LOGO_CONFIG.maxWidth}px; height: ${LOGO_CONFIG.maxHeight}px; object-fit: contain; display: block;" />`
}

/** CSS đầu báo cáo (logo góc trái trên). */
export const getHeaderCSS = () => `
    .header { margin-bottom: 30px; border-bottom: 2px solid #1677ff; padding-bottom: 20px; }
    .header-top { display: flex; align-items: center; margin-bottom: 15px; }
    .header .logo-container { flex-shrink: 0; margin-right: 20px; }
    .header .logo { width: ${LOGO_CONFIG.maxWidth}px; height: ${LOGO_CONFIG.maxHeight}px; object-fit: contain; display: block; }
    .header .header-info { flex: 1; text-align: left; }
    .header .company-name { font-size: 18px; font-weight: bold; color: #333; margin-bottom: 4px; }
    .header .hotline { font-size: 14px; color: #666; margin: 0; }
    .header .header-content { text-align: center; }
    .header h1 { color: #1677ff; margin: 0; font-size: 20px; }
    .header p { color: #666; margin: 5px 0; }
  `

/**
 * HTML đầu báo cáo có logo.
 * @param {Object} options
 * @param {string} options.companyName - Tên công ty (mặc định = tên trong Cài đặt → Liên hệ)
 * @param {string} options.hotline - Hotline (mặc định theo Cài đặt)
 * @param {string} options.address - Địa chỉ (mặc định theo Cài đặt; '' = không in)
 * @param {string} options.title
 * @param {string} options.subtitle
 * @param {string} options.exportDate
 */
export const generateHeaderHTML = async (options = {}) => {
  const company = getCompanyInfo()
  const {
    companyName = company.name,
    hotline = company.hotline,
    address = company.address,
    title,
    subtitle,
    exportDate,
  } = options
  const logoHtml = await loadLogoHTML()

  return `
    <div class="header">
      <div class="header-top">
        ${logoHtml ? `<div class="logo-container">${logoHtml}</div>` : ''}
        <div class="header-info">
          ${companyName ? `<div class="company-name">${escapeHtml(companyName)}</div>` : ''}
          ${hotline ? `<div class="hotline">Hotline: ${escapeHtml(hotline)}</div>` : ''}
          ${address ? `<div class="hotline">Địa chỉ: ${escapeHtml(address)}</div>` : ''}
        </div>
      </div>
      <div class="header-content">
        ${title ? `<h1>${title}</h1>` : ''}
        ${subtitle ? `<p>${subtitle}</p>` : ''}
        ${exportDate ? `<p>Ngày xuất: ${exportDate}</p>` : ''}
      </div>
    </div>
  `
}

export { LOGO_CONFIG }
