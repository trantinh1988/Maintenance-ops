/* Service worker — chỉ dùng cho thông báo đẩy của chuông (Web Push).
 * Không cache trang / API: app vẫn tải bản mới nhất từ máy chủ như trước.
 * Nội dung tin: services/web_push.py (backend) → { title, body, url, tag }.
 */

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' }
  }
  const title = data.title || 'Thông báo mới'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/img/icon-192.png?v=2',
      badge: '/img/badge-96.png',
      tag: data.tag || undefined,
      data: { url: data.url || '/' },
      lang: 'vi',
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin)
  // Chỉ mở trang trong chính ứng dụng.
  if (target.origin !== self.location.origin) return
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin)
    if (existing) {
      // App đang mở: chuyển trang bằng React Router (không tải lại, giữ đăng nhập trong tab).
      existing.postMessage({ type: 'push-open', url: target.pathname + target.search })
      return existing.focus()
    }
    return self.clients.openWindow(target.href)
  })())
})
