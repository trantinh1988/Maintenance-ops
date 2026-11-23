import { openProjectDocument } from './documentUrl'

/**
 * Link tài liệu Tài nguyên do backend tạo (Trợ lý tra cứu, bảng nguồn): /resources/<trang>?doc=<id>[&page=<n>].
 * Chỉ nhận đúng hai trang được đọc nội dung; id / trang phải là số.
 */
const RESOURCE_DOC_LINK = /^\/resources\/(operation|system-info)\?doc=(\d+)(?:&page=(\d+))?$/

export function parseResourceDocLink(path) {
  const match = String(path || '').match(RESOURCE_DOC_LINK)
  if (!match) return null
  return {
    pagePath: `/resources/${match[1]}`,
    id: Number(match[2]),
    page: match[3] ? Number(match[3]) : null,
  }
}

/** Mở tài liệu ở tab mới, PDF nhảy tới trang `page`. Phải gọi trong thao tác bấm (chặn cửa sổ bật lên). */
export function openResourceDoc({ id, name, page }, api, message) {
  return openProjectDocument(
    { id, name: name || 'tai-lieu.pdf', _downloadEndpoint: 'resource-files' },
    api,
    message,
    { page },
  )
}
