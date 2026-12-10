/**
 * Logic thuần cho sửa ca / Tăng ca hôm nay trên thẻ «Đội kỹ thuật hôm nay» (chủ app chốt 2026-12-10).
 * Backend: services/timeline_edit.py — GET / POST /api/work-schedule/board/day-edit/.
 */
import { hasPermission } from '../../utils/permissions'
import { fmtMin, planFromRange } from './teamTimelineModel'

/** Module được Sửa lưới của từng loại việc (khớp ot_plan.KIND_MODULES ở backend) */
export const KIND_EDIT_MODULES = {
  incident: ['incidents', 'assignments_incidents'],
  repair: ['repairs'],
  maintenance: ['assignments_maintenance'],
  construction: ['assignments_construction'],
  project: ['projects'],
}

export const SHIFT_CHOICES = [
  { value: 'am', label: 'Sáng (S)' },
  { value: 'pm', label: 'Chiều (C)' },
  { value: 'full', label: 'Cả ngày (N)' },
]

export const shiftOptionLabel = (shift) => SHIFT_CHOICES.find((c) => c.value === shift)?.label || 'Không làm giờ HC'

/** Phiếu của việc trên thẻ: bảo trì gom nhiều PersonnelTask / dự án nhiều Công việc → task_ids; còn lại = phiếu */
export function recordIdsOf(job) {
  if (!job) return []
  if (job.source === 'maintenance' || job.source === 'project') return (job.task_ids || []).filter(Boolean)
  return job.source_id ? [job.source_id] : []
}

/** Có thể mở hộp sửa (quyền thật kiểm ở máy chủ; ở đây chỉ để ẩn tay kéo với người chỉ xem) */
export function canEditJob(user, job) {
  if (!recordIdsOf(job).length) return false
  return (KIND_EDIT_MODULES[job.source] || []).some((m) => hasPermission(user, m, 'edit'))
}

/**
 * Kết quả kéo thanh → giá trị điền sẵn cho hộp sửa.
 *  - kéo thanh ca (`day`): khoảng mới → ca + Tăng ca theo planFromRange; khoảng vẫn trong giờ hành chính
 *    thì giữ nguyên Tăng ca hiện có (không gửi `ot`);
 *  - kéo thanh Tăng ca (`ot`): chỉ đổi giờ Tăng ca.
 */
export function presetFromDrag(mode, range, hours) {
  if (mode === 'ot') return { ot: { start: fmtMin(range[0]), end: fmtMin(Math.min(range[1], 24 * 60 - 1)) } }
  const plan = planFromRange(range, hours)
  const preset = { shift: plan.shift }
  if (plan.ot) preset.ot = { start: fmtMin(plan.ot[0]), end: fmtMin(Math.min(plan.ot[1], 24 * 60 - 1)) }
  if (plan.dropped) {
    preset.note = `Mỗi người một khoảng Tăng ca / việc / ngày — giữ phần sau giờ ra, bỏ ${fmtMin(plan.dropped[0])}–${fmtMin(plan.dropped[1])}.`
  }
  return preset
}
