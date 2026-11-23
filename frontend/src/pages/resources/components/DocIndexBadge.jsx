import { Tooltip } from 'antd'
import { StatusTag } from '../../../components/ui'

// Trạng thái đọc nội dung tài liệu cho Trợ lý tra cứu (backend services/resource_index.py).
const STATUS = {
  pending: { tone: 'neutral', label: 'Chờ đọc nội dung' },
  indexing: { tone: 'info', label: 'Đang đọc nội dung' },
  ready: { tone: 'success', label: 'Trợ lý đọc được' },
  empty: { tone: 'warning', label: 'Không có chữ' },
  failed: { tone: 'danger', label: 'Lỗi đọc nội dung' },
  skipped: { tone: 'warning', label: 'Trợ lý chưa đọc được' },
}

export const docIndexBusy = (index) => index?.status === 'pending' || index?.status === 'indexing'

export const canReindex = (index) => Boolean(index) && !docIndexBusy(index)

function describe(index) {
  const parts = []
  if (index.status === 'ready') {
    if (index.pages) parts.push(`${index.pages} trang / sheet`)
    if (index.chunks) parts.push(`${index.chunks} đoạn`)
    if (index.ocr_pages) parts.push(`${index.ocr_pages} trang đọc bằng OCR`)
  }
  if (index.status === 'pending') parts.push('Máy chủ sẽ đọc trong vài phút tới.')
  if (index.status === 'indexing' && index.progress) parts.push(`Đã đọc ${index.progress} trang.`)
  if (index.error) parts.push(index.error)
  return parts.join(' · ')
}

export default function DocIndexBadge({ index }) {
  if (!index) return null
  const meta = STATUS[index.status] || STATUS.pending
  const label = index.status === 'indexing' && index.progress ? `${meta.label} ${index.progress}` : meta.label
  const tip = describe(index)
  const tag = <StatusTag tone={meta.tone} style={{ marginInlineEnd: 0 }}>{label}</StatusTag>
  return tip ? <Tooltip title={tip}><span className="res-index-badge">{tag}</span></Tooltip> : <span className="res-index-badge">{tag}</span>
}

/** Dòng tóm tắt trên thanh công cụ: "Trợ lý đọc được 35/38 tài liệu". */
export function DocIndexSummary({ summary }) {
  if (!summary?.enabled || !summary.total) return null
  const by = summary.by_status || {}
  const ready = by.ready || 0
  const waiting = (by.pending || 0) + (by.indexing || 0)
  const problems = (by.failed || 0) + (by.empty || 0) + (by.skipped || 0)
  const lines = [
    `Đã đọc: ${ready}`,
    waiting ? `Đang chờ / đang đọc: ${waiting}` : null,
    by.failed ? `Lỗi: ${by.failed}` : null,
    by.empty ? `Không có chữ: ${by.empty}` : null,
    by.skipped ? `Định dạng chưa hỗ trợ: ${by.skipped}` : null,
    summary.ocr_available === false ? 'Máy chủ chưa cài OCR: trang scan / ảnh chưa đọc được.' : null,
    summary.chunks
      ? `Tìm theo nghĩa: ${summary.embedded || 0}/${summary.chunks} đoạn đã sẵn sàng`
        + (summary.embed_paused ? ' (hết lượt Gemini hôm nay, tiếp tục sau)' : '')
      : null,
    summary.chunks && (summary.embedded || 0) < summary.chunks
      ? 'Gói miễn phí Gemini: mỗi ngày tính thêm khoảng 850 đoạn. Trong lúc chờ, Trợ lý vẫn tìm được theo từ khóa.'
      : null,
  ].filter(Boolean)
  return (
    <Tooltip title={<div>{lines.map((line) => <div key={line}>{line}</div>)}</div>}>
      <span className="res-index-summary">
        Trợ lý đọc được {ready}/{summary.total}
        {waiting ? ` · đang đọc ${waiting}` : ''}
        {problems ? ` · ${problems} chưa đọc được` : ''}
      </span>
    </Tooltip>
  )
}
