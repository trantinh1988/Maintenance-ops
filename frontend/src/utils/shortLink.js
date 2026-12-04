/**
 * Link ngắn trong tin Zalo (backend services/messaging.py#short_url — đổi luật thì sửa cả hai):
 *   /t/<k><id>-<yymmdd> → Bảng công việc đúng việc + ngày (/tasks?source_type=&source_id=&day=)
 *   /t/<k><id>          → trang nguồn của người phụ trách (?id=)
 * k: m Bảo trì · i Sự cố · r Sửa chữa · c Hạng mục nhỏ · p Dự án (chỉ dạng có ngày).
 * Zalo không cho chữ có link ẩn nên link phải ngắn; mở link khi chưa đăng nhập vẫn quay lại đúng trang.
 */
const KINDS = { m: 'maintenance', i: 'incident', r: 'repair', c: 'construction', p: 'project' }
const LEAD_PAGES = { m: '/assignments', i: '/incidents', r: '/repairs', c: '/assignments/construction' }

export function expandShortLink(code) {
  const match = /^([mircp])(\d{1,10})(?:-(\d{2})(\d{2})(\d{2}))?$/.exec(String(code || '').trim())
  if (!match) return null
  const [, k, id, yy, mm, dd] = match
  if (yy) {
    const params = new URLSearchParams({ source_type: KINDS[k], source_id: id, day: `20${yy}-${mm}-${dd}` })
    return `/tasks?${params.toString()}`
  }
  return LEAD_PAGES[k] ? `${LEAD_PAGES[k]}?id=${id}` : null
}
