/**
 * Ghi / xóa giờ OT của một việc trong một ngày (ghi chú OT theo ngày của phiếu nguồn), rồi đồng bộ
 * bảng OT Chấm công của tháng đó để Lịch công tác và tab Ngoài giờ khớp nhau ngay.
 * Việc do Phiên OT quản lý: OTSyncService bỏ qua ghi chú (services/ot_sync_rules.py) — giờ lấy từ phiên.
 */
import dayjs from 'dayjs'
import api from '../../../utils/api'
import {
  buildOtClearedNotePayload,
  mergeOvertimeDates,
  normalizeDateList,
  removeOvertimeDates,
} from '../../../utils/sundayOvertimeUtils'
import { jobRecordIds } from './boardModel'

const ENDPOINT = {
  maintenance: (id) => `/personnel/tasks/${id}/`,
  incident: (id) => `/incidents/${id}/`,
  construction: (id) => `/construction-works/${id}/`,
  repair: (id) => `/repairs/${id}/`,
  project: (id) => `/project-tasks/${id}/`,
}

async function patchOne(url, dateStr, notePayload) {
  const { data } = await api.get(url)
  const notes = data?.overtime_date_notes && typeof data.overtime_date_notes === 'object'
    ? data.overtime_date_notes
    : {}
  const dates = normalizeDateList(data?.overtime_dates)
  const clearing = notePayload == null
  await api.patch(url, {
    overtime_dates: clearing ? removeOvertimeDates(dates, [dateStr]) : mergeOvertimeDates(dates, [dateStr]),
    overtime_date_notes: { ...notes, [dateStr]: clearing ? buildOtClearedNotePayload() : notePayload },
  })
}

/** notePayload = null → xóa OT ngày đó (kể cả OT tự tính Chủ nhật / sau giờ HC). */
export async function saveJobDayOt(job, dateStr, notePayload) {
  const ids = jobRecordIds(job)
  const toUrl = ENDPOINT[job.source]
  if (!ids.length || !toUrl) throw new Error('Không xác định được phiếu nguồn')
  for (const id of ids) {
    // Tuần tự: cùng một phiếu không ghi chồng nhau
    // eslint-disable-next-line no-await-in-loop
    await patchOne(toUrl(id), dateStr, notePayload)
  }
  const d = dayjs(dateStr)
  try {
    await api.post('/hr/overtime/sync/', { year: d.year(), month: d.month() + 1 })
  } catch {
    // Không chặn lưu nếu đồng bộ lỗi — tab Ngoài giờ có nút đồng bộ tay
  }
}
