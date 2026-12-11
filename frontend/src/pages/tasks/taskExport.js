import dayjs from 'dayjs'
import { exportStyledListExcel, openStyledListReportPrint } from '../../utils/listReportKit'
import { displayStatus, sourceMeta } from './constants'
import { closedStamp, executorsOn, nextWorkDay, progressOf, scheduleInfo, siteName, systemLine, todayKey } from './taskModel'

const COLUMNS = [
  { key: 'stt', label: 'STT', width: 6, align: 'center' },
  { key: 'source', label: 'Loại', width: 13 },
  { key: 'title', label: 'Việc', width: 36 },
  { key: 'site', label: 'Công trình', width: 30 },
  { key: 'system', label: 'Hệ thống / Công việc', width: 24 },
  { key: 'lead', label: 'Người phụ trách', width: 22 },
  { key: 'crew', label: 'Người làm (ngày gần nhất)', width: 26 },
  { key: 'status', label: 'Trạng thái', width: 15 },
  { key: 'schedule', label: 'Lịch / hạn', width: 26 },
  { key: 'progress', label: 'Ngày đã làm', width: 12, align: 'center' },
  { key: 'photos', label: 'Ảnh', width: 7, align: 'center' },
  { key: 'note', label: 'Ghi chú gần nhất', width: 40 },
  { key: 'closed', label: 'Kết thúc', width: 17 },
]

function toRows(tasks) {
  const today = todayKey()
  return tasks.map((task, index) => {
    const progress = progressOf(task)
    const next = nextWorkDay(task, today)
    const stamp = closedStamp(task)
    return {
      stt: index + 1,
      source: sourceMeta(task.source_type, task.source_label).label,
      title: task.title || '',
      site: siteName(task),
      system: systemLine(task),
      lead: task.assignee_name || '',
      crew: next ? executorsOn(task, next).join(', ') : '',
      status: displayStatus(task).label,
      schedule: scheduleInfo(task, today).label,
      progress: progress.total ? `${progress.done}/${progress.total}` : '',
      photos: task.photo_count || 0,
      note: task.last_note?.body || '',
      closed: stamp ? dayjs(stamp).format('DD/MM/YYYY HH:mm') : '',
    }
  })
}

/** mode: 'excel' | 'print' | 'pdf'. metaItems: [{ label, value }] mô tả bộ lọc. */
export async function exportTasks(mode, tasks, { title = 'Bảng công việc', metaItems = [] } = {}) {
  const rows = toRows(tasks)
  if (mode === 'excel') {
    return exportStyledListExcel({ title, filenamePrefix: 'BangCongViec', metaItems, columns: COLUMNS, rows })
  }
  return openStyledListReportPrint({ title, metaItems, columns: COLUMNS, rows, mode })
}
