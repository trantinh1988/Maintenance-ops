import api from './api'

/**
 * Thông báo đẩy (Web Push) của chuông — đăng ký thiết bị này với máy chủ.
 * Service worker: public/sw.js · API: /api/push/ (backend push_views.py, services/web_push.py).
 *
 * iPhone / iPad: chỉ nhận được khi mở app từ biểu tượng trên Màn hình chính (iOS 16.4+).
 */

const SW_URL = '/sw.js'

function base64UrlToUint8(text) {
  const padded = `${text}${'='.repeat((4 - (text.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0))
}

function uint8ToBase64Url(buffer) {
  if (!buffer) return ''
  const bytes = new Uint8Array(buffer)
  let raw = ''
  bytes.forEach((b) => { raw += String.fromCharCode(b) })
  return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function isIos() {
  const ua = navigator.userAgent || ''
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function isStandalone() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true
}

/**
 * Trạng thái hỗ trợ của thiết bị:
 * 'ok' · 'insecure' (không phải https) · 'ios_install' (iPhone chưa thêm vào Màn hình chính) · 'unsupported'.
 */
export function pushSupport() {
  if (typeof window === 'undefined') return 'unsupported'
  if (!window.isSecureContext) return 'insecure'
  const hasApi = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (isIos() && !isStandalone()) return 'ios_install'
  return hasApi ? 'ok' : 'unsupported'
}

export function deviceLabel() {
  const ua = navigator.userAgent || ''
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
      : /Chrome\//.test(ua) ? 'Chrome'
        : /Firefox\//.test(ua) ? 'Firefox'
          : /Safari\//.test(ua) ? 'Safari' : 'Trình duyệt'
  const os = /Android/.test(ua) ? 'Android'
    : isIos() ? 'iOS'
      : /Windows/.test(ua) ? 'Windows'
        : /Mac OS X/.test(ua) ? 'macOS'
          : /Linux/.test(ua) ? 'Linux' : ''
  return [browser, os].filter(Boolean).join(' · ') + (isStandalone() ? ' (ứng dụng)' : '')
}

/** Đăng ký service worker khi mở app (không xin quyền, không đăng ký nhận tin). */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return
  navigator.serviceWorker.register(SW_URL).catch((err) => console.warn('[push] register SW failed', err))
}

async function registration() {
  if (!('serviceWorker' in navigator)) return null
  const existing = await navigator.serviceWorker.getRegistration('/')
  if (existing) return existing
  await navigator.serviceWorker.register(SW_URL)
  return navigator.serviceWorker.ready
}

export async function currentSubscription() {
  if (pushSupport() !== 'ok') return null
  const reg = await registration()
  return reg ? reg.pushManager.getSubscription() : null
}

function sameKey(subscription, publicKey) {
  const current = uint8ToBase64Url(subscription?.options?.applicationServerKey)
  // Trình duyệt cũ không trả applicationServerKey → coi như khớp.
  return !current || current === publicKey
}

function payloadOf(subscription, categories) {
  const json = subscription.toJSON()
  return { endpoint: json.endpoint, keys: json.keys, categories, label: deviceLabel() }
}

/** Trạng thái thiết bị này: { support, permission, subscribed, categories, config }. */
export async function loadPushState() {
  const support = pushSupport()
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'default'
  const { data: config } = await api.get('/push/config/')
  if (support !== 'ok') return { support, permission, subscribed: false, categories: config.defaults, config }
  const sub = await currentSubscription()
  if (!sub) return { support, permission, subscribed: false, categories: config.defaults, config }
  const { data } = await api.get('/push/subscription/', { params: { endpoint: sub.endpoint } })
  return {
    support,
    permission,
    subscribed: Boolean(data.subscribed),
    categories: data.subscribed ? data.categories : config.defaults,
    lastError: data.last_error || '',
    config,
  }
}

/** Xin quyền (nếu chưa) + đăng ký + lưu nhóm nhận. Ném Error có message tiếng Việt khi không được. */
export async function enablePush(categories, publicKey) {
  if (pushSupport() !== 'ok') throw new Error('Thiết bị này không nhận được thông báo đẩy')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error('Bạn chưa cho phép thông báo. Mở cài đặt trang web của trình duyệt để cho phép rồi thử lại.')
  }
  const reg = await registration()
  let sub = await reg.pushManager.getSubscription()
  if (sub && !sameKey(sub, publicKey)) {
    await sub.unsubscribe()
    sub = null
  }
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8(publicKey),
    })
  }
  const { data } = await api.post('/push/subscription/', payloadOf(sub, categories))
  return data
}

export async function disablePush() {
  const sub = await currentSubscription()
  if (!sub) return
  try {
    await api.delete('/push/subscription/', { data: { endpoint: sub.endpoint } })
  } finally {
    await sub.unsubscribe().catch(() => {})
  }
}

export async function sendTestPush() {
  const sub = await currentSubscription()
  if (!sub) throw new Error('Thiết bị này chưa bật thông báo')
  await api.post('/push/test/', { endpoint: sub.endpoint })
}

/**
 * Khi mở app (đã đăng nhập): thiết bị đã bật thì gắn lại vào người đang đăng nhập và đổi khóa
 * nếu máy chủ đổi SECRET_KEY. Không xin quyền, không bật cho thiết bị chưa bật.
 */
export async function resyncPush() {
  try {
    if (pushSupport() !== 'ok' || Notification.permission !== 'granted') return
    const sub = await currentSubscription()
    if (!sub) return
    const { data: config } = await api.get('/push/config/')
    // Bị thu quyền / quản trị tắt toàn hệ thống → gỡ đăng ký trên trình duyệt này.
    if (!config.allowed || !config.enabled) {
      await disablePush()
      return
    }
    const { data: status } = await api.get('/push/subscription/', { params: { endpoint: sub.endpoint } })
    if (sameKey(sub, config.public_key) && status.subscribed) return
    const categories = status.subscribed ? status.categories : config.defaults
    await enablePush(categories, config.public_key)
  } catch (err) {
    console.warn('[push] resync failed', err)
  }
}

/** Bấm thông báo khi app đang mở: service worker gửi { type: 'push-open', url }. */
export function listenPushOpen(navigate) {
  if (!('serviceWorker' in navigator)) return () => {}
  const handler = (event) => {
    if (event.data?.type === 'push-open' && typeof event.data.url === 'string' && event.data.url.startsWith('/')) {
      navigate(event.data.url)
    }
  }
  navigator.serviceWorker.addEventListener('message', handler)
  return () => navigator.serviceWorker.removeEventListener('message', handler)
}
