/**
 * 4 bước của một việc bảo trì trên Điều phối — một nguồn chữ cho Kế hoạch, Tổng quan Bảo trì, Công trình.
 * Luật ở backend (`maintenance_dispatch` đầu file; dòng `schedule_states` trả `step`):
 *   scheduled = Lên lịch (lưới chưa có người) · staffed = Có người làm (chưa tới ngày) · working = Đang làm
 * FE mirror cho từng việc: `pages/assignments/maintenanceQueueModel.maintenanceStepFromParts`.
 */
import dayjs from 'dayjs'

export const MAINTENANCE_STEP_LABELS = {
  scheduled: 'Lên lịch',
  staffed: 'Có người làm',
  working: 'Đang làm',
}

const fmt = (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '—')

/** Bước của dòng đợt đã có việc (dữ liệu cũ không có `step` → theo `started`). */
export function planRowStep(row) {
  if (!row?.scheduled) return null
  if (row.step) return row.step
  return row.started ? 'working' : 'scheduled'
}

/** «Đang làm từ 12/01/2027» · «Có người làm · lịch 12/01/2027» · «Lên lịch 12/01/2027 · chưa có người» */
export function planStepText(row) {
  const step = planRowStep(row)
  if (!step) return null
  const d = fmt(row.task_start)
  if (step === 'working') return `Đang làm từ ${d}`
  if (step === 'staffed') return `Có người làm · lịch ${d}`
  return `Lên lịch ${d} · chưa có người`
}

/** Màu thẻ antd theo bước */
export const STEP_TAG_COLOR = { scheduled: 'warning', staffed: 'blue', working: 'processing' }

/**
 * Nhãn trạng thái một đợt của Kế hoạch (tab Đợt bảo trì): planned = Chưa làm · done = Đã xong ·
 * in_progress (đã có việc trên Điều phối) = theo bước `buoc` do API from_schedules gắn.
 */
export function batchStatusInfo(batch) {
  const st = String(batch?.trang_thai || 'planned').toLowerCase()
  if (st === 'done') return { key: 'done', color: 'success', text: 'Đã xong', border: '#52c41a' }
  if (st === 'in_progress') {
    const step = batch?.buoc
    if (step === 'working') return { key: step, color: 'processing', text: 'Đang làm', border: '#1677ff' }
    if (step === 'staffed') return { key: step, color: 'blue', text: 'Có người làm', border: '#69b1ff' }
    if (step === 'scheduled') return { key: step, color: 'warning', text: 'Lên lịch · chưa có người', border: '#faad14' }
    return { key: 'in_progress', color: 'processing', text: 'Đã điều phối', border: '#faad14' }
  }
  return { key: 'planned', color: 'default', text: 'Chưa làm', border: 'var(--c-bd-bfbfbf)' }
}
