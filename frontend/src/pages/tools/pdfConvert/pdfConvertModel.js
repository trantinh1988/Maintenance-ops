/** Logic thuần + hằng số tab PDF sang Word / Excel (không gọi API). */

export const MAX_MB = 30
export const MAX_PAGES = 200
export const POLL_MS = 1500
export const ACCEPT = '.pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
// Ước lượng giây mỗi trang để hiện thời gian chờ (pdf2docx chậm hơn pdfplumber).
export const SECONDS_PER_PAGE = { docx: 0.8, xlsx: 0.3 }
// Ước lượng thêm cho mỗi trang khi dịch (một lô Gemini ~ 2–5 giây, kèm nghỉ 0,5 giây giữa các lô).
export const TRANSLATE_SECONDS_PER_PAGE = 2.5
// Dịch file Word / Excel: ~ 1 giây cho mỗi 1.000 ký tự (lô 6.000 ký tự ~ 4–6 giây).
export const TRANSLATE_SECONDS_PER_1K_CHARS = 1
// Tesseract 300 dpi, 2 luồng: ~3–8 giây / trang A4.
export const OCR_SECONDS_PER_PAGE = 5
// Gemini layout OCR: 1 request / trang; Flash miễn phí 5 request / phút → máy chủ giãn ~13 giây / trang.
export const GEMINI_OCR_SECONDS_PER_PAGE = 15

export const ACTIVE_STATES = ['queued', 'running']

export const TARGETS = {
  docx: {
    label: 'Word',
    ext: '.docx',
    tone: 'info',
    hint: 'Sửa tiếp văn bản: giữ đoạn văn, bảng, hình và bố cục.',
  },
  xlsx: {
    label: 'Excel',
    ext: '.xlsx',
    tone: 'success',
    hint: 'Lấy bảng ra từng ô — báo giá, BOQ, danh sách thiết bị.',
  },
}

export const SOURCE_KINDS = {
  pdf: { label: 'PDF', tone: 'danger' },
  docx: { label: 'Word', tone: 'info' },
  xlsx: { label: 'Excel', tone: 'success' },
}

/** Trạng thái việc → nhãn + tông màu (constants/statusTones: xanh = đang làm, xanh lá = xong, đỏ = lỗi). */
export const JOB_STATES = {
  uploaded: { label: 'Chờ chọn tùy chọn', tone: 'warning' },
  queued: { label: 'Đang xếp hàng', tone: 'info' },
  running: { label: 'Đang xử lý', tone: 'info' },
  done: { label: 'Xong', tone: 'success' },
  failed: { label: 'Lỗi', tone: 'danger' },
}

export const DEFAULT_LANGUAGES = [
  { value: 'auto', label: 'Tự nhận diện' },
  { value: 'vi', label: 'Tiếng Việt' },
  { value: 'en', label: 'Tiếng Anh' },
]

const PAGE_PART_RE = /^\s*\d+\s*(-\s*\d+\s*)?$/

/** Kiểm tra nhanh chuỗi trang ở trình duyệt (kèm số trang thật của file nếu đã biết). */
export function pageSpecError(spec, totalPages) {
  const parts = String(spec || '').replace(/;/g, ',').split(',').filter((part) => part.trim())
  if (!parts.length) return 'Nhập trang cần chuyển, vd. 1, 3, 5-10'
  for (const part of parts) {
    if (!PAGE_PART_RE.test(part)) return `Không hiểu "${part.trim()}". Vd. 1, 3, 5-10 hoặc 2-8`
    const [start, end = start] = part.split('-').map((value) => Number(value.trim()))
    if (start < 1) return 'Số trang bắt đầu từ 1'
    if (start > end) return `Khoảng "${part.trim()}" bị ngược`
    if (totalPages && end > totalPages) return `File chỉ có ${totalPages} trang`
  }
  return ''
}

/** Số trang chuỗi `1, 3, 5-10` chọn (không trùng); chuỗi lỗi → null. */
export function countPages(spec) {
  if (pageSpecError(spec)) return null
  const pages = new Set()
  String(spec).replace(/;/g, ',').split(',').filter((part) => part.trim()).forEach((part) => {
    const [start, end = start] = part.split('-').map((value) => Number(value.trim()))
    for (let page = start; page <= end && pages.size < 10000; page += 1) pages.add(page)
  })
  return pages.size
}

export function elapsedLabel(seconds) {
  if (seconds < 60) return `${seconds} giây`
  return `${Math.floor(seconds / 60)} phút ${seconds % 60} giây`
}

export function languageLabel(languages, code) {
  return languages.find((item) => item.value === code)?.label || code
}

/** Loại file theo đuôi / MIME ở trình duyệt (máy chủ nhận lại theo nội dung). */
export function fileKind(file) {
  const name = String(file?.name || '').toLowerCase()
  if (file?.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf'
  if (name.endsWith('.docx')) return 'docx'
  if (name.endsWith('.xlsx')) return 'xlsx'
  if (name.endsWith('.doc') || name.endsWith('.xls')) return 'legacy'
  return null
}

export function isActive(job) {
  return ACTIVE_STATES.includes(job?.state)
}

export function maxOcrPages(options, engine) {
  const item = (options?.ocr_engines || []).find((entry) => entry.value === engine)
  return item?.max_pages || (engine === 'gemini' ? 30 : 60)
}

/**
 * Engine OCR nên dùng cho PDF scan: Gemini giữ bảng / ô gộp / hình tốt hơn nên ưu tiên khi có key
 * và số trang trong giới hạn; còn lại Tesseract.
 */
export function recommendedEngine(options, pageCount) {
  const engines = options?.ocr_engines || []
  const ready = (value) => engines.some((item) => item.value === value && item.ready)
  if (ready('gemini') && (!pageCount || pageCount <= maxOcrPages(options, 'gemini'))) return 'gemini'
  if (ready('tesseract')) return 'tesseract'
  if (ready('gemini')) return 'gemini'
  return engines[0]?.value || 'tesseract'
}

/** Ước lượng giây chờ theo loại việc (khi máy chủ chưa gửi progress). */
export function estimateSeconds(job) {
  if (!job) return null
  if (job.source_kind === 'docx' || job.source_kind === 'xlsx') {
    if (!job.chars) return null
    // Chọn trang / sheet: ước lượng theo tỉ lệ phần chọn.
    const share = job.page_spec && job.pages && job.selected_pages ? job.selected_pages / job.pages : 1
    return Math.max(5, Math.round((job.chars * share / 1000) * TRANSLATE_SECONDS_PER_1K_CHARS))
  }
  const pages = job.selected_pages || job.pages
  if (!pages) return null
  let base = SECONDS_PER_PAGE[job.target] || SECONDS_PER_PAGE.docx
  if (job.ocr) base = job.ocr_engine === 'gemini' ? GEMINI_OCR_SECONDS_PER_PAGE : OCR_SECONDS_PER_PAGE
  const translate = job.translate ? TRANSLATE_SECONDS_PER_PAGE : 0
  return Math.max(3, Math.round(pages * (base + translate)))
}

export function progressPercent(job, elapsed, estimate) {
  if (typeof job?.progress === 'number' && job.state === 'running' && job.progress > 2) {
    return Math.max(2, Math.min(99, job.progress))
  }
  if (estimate) return Math.min(95, Math.round((elapsed / estimate) * 100))
  return 5
}

/** Một dòng mô tả file đã tải lên: "12 trang · PDF scan" / "Word · 3.200 ký tự". */
export function sourceSummary(job) {
  if (!job) return ''
  if (job.source_kind === 'pdf') {
    const pages = job.pages ? `${job.pages} trang` : ''
    const type = job.has_text === false ? 'PDF scan (ảnh) — cần nhận dạng chữ' : 'PDF văn bản'
    return [pages, type].filter(Boolean).join(' · ')
  }
  const label = SOURCE_KINDS[job.source_kind]?.label || ''
  let size = ''
  if (job.source_kind === 'xlsx' && job.sheets?.length) size = `${job.sheets.length} sheet`
  else if (job.source_kind === 'docx' && job.pages) size = `${job.pages} trang`
  const chars = job.chars ? `${Number(job.chars).toLocaleString('vi-VN')} ký tự cần dịch` : ''
  return [label, size, chars].filter(Boolean).join(' · ')
}

/** Mô tả việc đã chạy: "Word · OCR Gemini · Dịch sang Tiếng Anh · trang 1-5". */
export function jobSummary(job, languages = DEFAULT_LANGUAGES) {
  if (!job?.target) return sourceSummary(job)
  const parts = []
  if (job.source_kind === 'pdf') parts.push(`PDF → ${TARGETS[job.target]?.label || job.target}`)
  if (job.ocr) parts.push(job.ocr_engine === 'gemini' ? 'OCR Gemini' : 'OCR Tesseract')
  if (job.translate) parts.push(`Dịch sang ${languageLabel(languages, job.target_lang)}`)
  if (job.page_spec) parts.push(job.source_kind === 'xlsx' ? `sheet ${sheetNames(job, job.page_spec)}` : `trang ${job.page_spec}`)
  return parts.join(' · ')
}

/** Sheet Excel chọn (chuỗi `1, 3`) → "Tổng hợp, BOQ". */
export function sheetNames(job, spec) {
  const names = job?.sheets || []
  return String(spec || '').split(',').map((part) => names[Number(part.trim()) - 1] || part.trim()).join(', ')
}

/** "còn 42 phút" tới khi máy chủ xóa file. */
export function expiresLabel(job, now = Date.now()) {
  if (!job?.expires_at) return ''
  const minutes = Math.round((job.expires_at * 1000 - now) / 60000)
  if (minutes <= 0) return 'sắp hết hạn'
  return `còn ${minutes} phút`
}

export function timeLabel(seconds) {
  if (!seconds) return ''
  const date = new Date(seconds * 1000)
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
}
