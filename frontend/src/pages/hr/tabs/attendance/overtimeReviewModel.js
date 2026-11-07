/**
 * Duyệt OT — logic thuần. API GET /hr/overtime-review/ trả từng dòng = một người trong một phiếu;
 * trang hiển thị gom theo phiếu (session_id) để phiếu nhiều người chỉ có một khối, một nút Duyệt phiếu.
 */

// Phiếu chưa được duyệt (Chờ duyệt / Duyệt sau) → duyệt cả phiếu một lần; còn lại duyệt từng người.
export const ticketUndecided = (row) => row.approval === 'pending' || row.approval === 'post'

const DONE_REVIEWS = ['approved', 'auto_approved', 'rejected']

/** Dòng duyệt hàng loạt được: phiếu chưa duyệt (chưa hủy), hoặc giờ đã xong của người còn chờ duyệt. */
export const bulkApprovable = (row) => !row.is_own && row.session_status !== 'open' && row.summary !== 'cancelled' && (
  ticketUndecided(row)
  || (row.session_status !== 'planned' && !DONE_REVIEWS.includes(row.review_status))
)

/** Người này còn duyệt / từ chối riêng được (phiếu đã kết thúc và phiếu không còn chờ quyết định cả phiếu). */
export const memberReviewable = (row) => ['closed', 'auto_closed'].includes(row.session_status) && !ticketUndecided(row)

/** Gom dòng theo phiếu, giữ thứ tự backend (ngày mới trước). */
export function groupTickets(rows) {
  const map = new Map()
  ;(rows || []).forEach((row) => {
    if (!map.has(row.session_id)) map.set(row.session_id, { id: row.session_id, head: row, members: [] })
    map.get(row.session_id).members.push(row)
  })
  return [...map.values()].map((ticket) => ({
    ...ticket,
    otMinutes: ticket.members.reduce((sum, row) => sum + (row.ot_minutes || 0), 0),
    flagged: ticket.members.some((row) => row.flags?.length || row.confirm_status === 'disputed'),
    events: mergeEvents(ticket.members),
  }))
}

/** Nhật ký cả phiếu: sự kiện chung + sự kiện từng người, bỏ trùng, theo thời gian. */
export function mergeEvents(members) {
  const seen = new Set()
  const out = []
  members.forEach((row) => (row.events || []).forEach((event) => {
    const key = `${event.kind}|${event.at}|${event.actor_name}|${JSON.stringify(event.data || {})}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({ ...event, member_name: (event.data && Object.keys(event.data).length && members.length > 1) ? row.name : '' })
  }))
  return out.sort((a, b) => String(a.at).localeCompare(String(b.at)))
}

/** Thẻ số liệu = bộ lọc (một nguồn với counts của backend). */
export const REVIEW_MODES = [
  { key: 'flagged', label: 'Quản lý xem lại', tone: 'danger', hint: 'Có cờ, NV báo sai, thiếu ảnh, chờ duyệt phiếu' },
  { key: 'awaiting', label: 'Xin OT chờ duyệt', tone: 'warning', hint: 'Phiếu chưa bắt đầu, chờ đồng ý trước' },
  { key: 'pending', label: 'Giờ chưa duyệt', tone: 'info', hint: 'Đã làm xong, chưa vào Bảng OT' },
  { key: 'all', label: 'Tất cả', tone: 'neutral', hint: 'Mọi phiếu trong tháng (trừ đã hủy)' },
]

export const EMPTY_TEXT = {
  flagged: 'Không có giờ OT nào cần xem lại trong tháng này',
  awaiting: 'Không có phiếu xin OT nào chờ duyệt',
  pending: 'Không còn giờ OT nào chờ duyệt',
  all: 'Không có phiếu OT nào trong tháng',
}
