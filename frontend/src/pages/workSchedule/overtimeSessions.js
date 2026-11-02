/**
 * Phiên OT (Bảng công việc / Telegram: ảnh vào / ra) cho Lịch công tác — chỉ đọc.
 * Gắn vào việc trên lịch theo loại + id phiếu + ngày: board/boardModel.attachSessions.
 */
import api from '../../utils/api'

/** Phiên OT trong khoảng ngày của lịch. Không có quyền / lỗi mạng → [] (lịch vẫn hiện bình thường). */
export async function fetchOvertimeSessions(dateRange, signal) {
  if (!dateRange || dateRange.length !== 2) return []
  try {
    const { data } = await api.get('/hr/overtime-review/schedule/', {
      params: { from: dateRange[0].format('YYYY-MM-DD'), to: dateRange[1].format('YYYY-MM-DD') },
      signal,
    })
    return Array.isArray(data) ? data : []
  } catch {
    return []
  }
}
