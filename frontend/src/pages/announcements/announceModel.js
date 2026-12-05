// Logic thuần của trang Thông báo: dữ liệu bản ghi + lịch → dữ liệu poster (P) cho mẫu SVG.
import api from '../../utils/api'

export const AUDIENCES = [
  { value: 'staff', label: 'Nhân viên' },
  { value: 'cust', label: 'Khách hàng' },
]
export const AUDIENCE_SLUG = { staff: 'nhan-vien', cust: 'khach-hang' }

export const SIZES = [
  { value: 'post', label: 'Dọc 4:5 (1080×1350)', w: 1080, h: 1350, slug: 'doc' },
  { value: 'square', label: 'Vuông (1080×1080)', w: 1080, h: 1080, slug: 'vuong' },
  { value: 'story', label: 'Story (1080×1920)', w: 1080, h: 1920, slug: 'story' },
]

export const STATUS_META = {
  draft: { label: 'Nháp', tone: 'warning' },
  ready: { label: 'Đã chốt', tone: 'success' },
}
export const SOURCE_HINT = {
  holidays: 'Ngày nghỉ lấy từ mục Ngày lễ ở Chấm công.',
  law: 'Mục Ngày lễ năm này chưa khai báo — đang dùng ngày theo Điều 112 Bộ luật Lao động. Khai báo ở Chấm công → Ngày lễ để bảng công khớp thông báo.',
}

export const announceApi = {
  year: (year) => api.get('/announcements/year/', { params: { year } }).then((r) => r.data),
  get: (id) => api.get(`/announcements/${id}/`).then((r) => r.data),
  prefill: (theme, year) => api.get('/announcements/prefill/', { params: { theme, year } }).then((r) => r.data),
  calendar: (params) => api.get('/announcements/calendar/', { params }).then((r) => r.data),
  create: (data) => api.post('/announcements/', data).then((r) => r.data),
  update: (id, data) => api.patch(`/announcements/${id}/`, data).then((r) => r.data),
  remove: (id) => api.delete(`/announcements/${id}/`),
  // GĐ2 — ảnh nền, «Mẫu của công ty»
  uploadBackground: (id, file) => {
    const form = new FormData()
    form.append('image', file)
    return api.post(`/announcements/${id}/background/`, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  },
  clearBackground: (id) => api.delete(`/announcements/${id}/background/`).then((r) => r.data),
  /** Ảnh nền dạng data URL (vẽ trong SVG / canvas). kind = 'announcements' | 'announcement-templates'. */
  backgroundDataUrl: (kind, id) => api.get(`/${kind}/${id}/background-image/`, { responseType: 'blob' })
    .then((r) => new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reject
      reader.readAsDataURL(r.data)
    })),
  saveTemplate: (id, data) => api.post(`/announcements/${id}/save-template/`, data).then((r) => r.data),
  templates: (theme) => api.get('/announcement-templates/', { params: theme ? { theme } : {} }).then((r) => r.data),
  renameTemplate: (id, name) => api.patch(`/announcement-templates/${id}/`, { name }).then((r) => r.data),
  removeTemplate: (id) => api.delete(`/announcement-templates/${id}/`),
  // GĐ3 — ảnh poster đã dựng, link công khai, gửi Telegram
  publish: (id, staffBlob, custBlob) => {
    const form = new FormData()
    form.append('image_staff', staffBlob, 'nhan-vien.jpg')
    form.append('image_cust', custBlob, 'khach-hang.jpg')
    return api.post(`/announcements/${id}/publish/`, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  },
  share: (id, isPublic) => api.post(`/announcements/${id}/share/`, { is_public: isPublic }).then((r) => r.data),
  shareText: (id) => api.get(`/announcements/${id}/share-text/`).then((r) => r.data.text),
  departments: () => api.get('/announcements/departments/').then((r) => r.data.departments),
  sendPlan: (id, data) => api.post(`/announcements/${id}/send-plan/`, data).then((r) => r.data),
  sendTelegram: (id, data) => api.post(`/announcements/${id}/send-telegram/`, data).then((r) => r.data),
  sends: (id) => api.get(`/announcements/${id}/sends/`).then((r) => r.data),
}

export const SEND_STATUS = {
  queued: { label: 'Chờ gửi', tone: 'warning' },
  sending: { label: 'Đang gửi', tone: 'info' },
  sent: { label: 'Đã gửi', tone: 'success' },
  failed: { label: 'Lỗi', tone: 'danger' },
}

/** Khóa nội dung chép từ mẫu / thông báo năm trước — khớp backend announcements.REUSABLE_KEYS. */
export const REUSABLE_KEYS = ['greet_staff', 'greet_cust', 'wish_staff', 'wish_cust', 'note_staff', 'note_cust', 'hotline', 'duty', 'place']

export function reuseContent(base, source) {
  const out = { ...(base || {}) }
  REUSABLE_KEYS.forEach((key) => {
    const v = source?.[key]
    if (v != null && v !== '' && !(Array.isArray(v) && !v.length)) out[key] = v
  })
  return out
}

const PLACEHOLDER = { dm: '--/--', full: '--/--/----', dow: 'Chưa chọn ngày', lunar: '', iso: '' }
const LUNAR_THEMES = new Set(['tet', 'hung'])

export function titleCase(text) {
  return String(text || '').toLocaleLowerCase('vi').replace(/(^|\s)(\S)/g, (_, sp, ch) => sp + ch.toLocaleUpperCase('vi'))
}

function dayCount(start, end) {
  if (!start || !end) return null
  return Math.round((new Date(`${end}T00:00:00`) - new Date(`${start}T00:00:00`)) / 86400000) + 1
}

/** Lịch tuần → ô cho mẫu: số ngày, ghi chú nhỏ (ngày âm / tháng), khoanh ngày nghỉ. */
function calendarCells(theme, weeks) {
  const off = weeks.flat().filter((d) => d.off)
  // Chỉ giữ các tuần có ngày nghỉ (tối thiểu 2 tuần) để lịch không quá dài
  let rows = weeks
  if (off.length) {
    const first = weeks.findIndex((w) => w.some((d) => d.off))
    let last = weeks.length - 1
    while (last > first && !weeks[last].some((d) => d.off || d.return)) last -= 1
    rows = weeks.slice(first, Math.max(last + 1, first + 2))
  }
  rows = rows.slice(0, 3)
  const lunar = LUNAR_THEMES.has(theme)
  const days = rows.flat().map((d, i) => {
    let sub = ''
    if (lunar) sub = d.lunar_day === 1 && d.lunar_month === 1 ? 'Mùng 1' : d.lunar
    else if (i === 0 || d.day === 1) sub = `Th.${d.month}`
    const tetDay = lunar && d.lunar_day === 1 && d.lunar_month === 1
    return { n: String(d.day), sub, off: d.off, fill: d.off && (d.weekday !== 6 || tetDay) }
  })
  // Tiêu đề lịch: «THÁNG 2 · 2027», «THÁNG 4 – 5 · 2027», vắt năm: «THÁNG 12/2026 – 1/2027»
  const keys = [...new Set(rows.flat().map((d) => d.iso.slice(0, 7)))]
  const years = [...new Set(keys.map((k) => k.slice(0, 4)))]
  let calTitle = ''
  if (keys.length && years.length === 1) calTitle = `THÁNG ${keys.map((k) => Number(k.slice(5))).join(' – ')} · ${years[0]}`
  else if (keys.length) calTitle = `THÁNG ${keys.map((k) => `${Number(k.slice(5))}/${k.slice(0, 4)}`).join(' – ')}`
  return { days, rows: rows.length, calTitle }
}

/**
 * Dữ liệu poster. rec = bản ghi đang sửa (content, theme, year, place…), cal = kết quả calendar_info
 * ({weeks, dates}), occasion = nhãn ngày của dịp, company = {name, website, short, logo, logoAspect},
 * photo = ảnh nền riêng (data URL) cho các mẫu «Ảnh nền».
 */
export function posterData(rec, cal, occasion, audience, company, photo = null) {
  const c = rec.content || {}
  const dates = cal?.dates || {}
  const lunar = LUNAR_THEMES.has(rec.theme)
  const label = (d) => (d ? { ...d, x: lunar ? d.lunar : '' } : { ...PLACEHOLDER, x: '' })
  const from = label(dates.start)
  const to = label(dates.end || dates.start)
  const back = dates.return || null
  const hasSpan = Boolean(dates.start)
  const days = dayCount(dates.start?.iso, (dates.end || dates.start)?.iso)
  const duty = (c.duty || []).filter((r) => r.name || r.phone)
  const dutyLine = duty.length ? `Trực sự cố: ${duty.map((r) => [r.name, r.phone].filter(Boolean).join(' · ')).join('; ')}` : ''
  const backText = back ? `${back.dow}, ${back.full}${lunar ? ` (${back.lunar.toLocaleLowerCase('vi')})` : ''}` : ''
  const hotline = c.hotline || ''
  let lines
  let keyRow
  let note
  if (audience === 'staff') {
    lines = [backText && `Đi làm lại: ${backText}`, dutyLine, c.note_staff].filter(Boolean)
    keyRow = back ? ['Đi làm lại', `${back.dow}, ${back.full}`, lunar ? back.lunar : ''] : null
    note = c.note_staff || ''
  } else {
    lines = [hotline && `Hotline trực sự cố 24/7: ${hotline}`, c.note_cust].filter(Boolean)
    keyRow = hotline ? ['Hotline 24/7', hotline, 'Trực sự cố suốt kỳ nghỉ'] : null
    note = c.note_cust || ''
  }
  // Dịp không có ngày nghỉ (tri ân / lời chúc): không ghi ngày đi làm lại, hotline trực kỳ nghỉ
  if (!hasSpan) {
    lines = lines.filter((l) => !l.startsWith('Đi làm lại') && !l.startsWith('Hotline trực'))
    keyRow = null
  }
  const wish = audience === 'staff' ? (c.wish_staff || []) : (c.wish_cust || [])
  const single = hasSpan && days === 1
  const range = !hasSpan ? ''
    : single ? `Nghỉ 1 ngày · ${from.dow}, ${from.full}`
      : `Nghỉ ${days} ngày · ${from.dow} ${from.dm} → hết ${to.dow} ${to.dm}`
  // Dòng ngày cho mẫu dạng bảng: [nhãn, giá trị, ghi chú (âm lịch)]
  const dateRows = !hasSpan ? []
    : single ? [['Nghỉ ngày', `${from.dow}, ${from.full}`, from.x]]
      : [['Nghỉ từ', `${from.dow}, ${from.full}`, from.x], ['Đến hết', `${to.dow}, ${to.full}`, to.x]]
  const cells = calendarCells(rec.theme, cal?.weeks || [])
  return {
    aud: audience,
    theme: rec.theme,
    year: rec.year,
    company: (company.name || '').toLocaleUpperCase('vi'),
    website: company.website || '',
    short: company.short || 'GB',
    logo: company.logo || null,
    logoAspect: company.logoAspect || 1,
    logoScale: (Number(c.logo_size) || 100) / 100,
    photo,
    photoDim: rec.background_dim ?? 45,
    head: c.head || '',
    sub: c.sub || '',
    subTitle: titleCase(c.sub || ''),
    place: c.place || '',
    greet: audience === 'staff' ? c.greet_staff : c.greet_cust,
    lines: lines.slice(0, 3),
    wish: [wish[0] || '', wish[1] || ''],
    from, to, back, days, hasSpan,
    occasion,
    keyRow, dutyLine, note, dateRows,
    rangeText: range,
    cal: cells,
    calTitle: cells.calTitle,
  }
}

export function posterFileName(rec, audience, size) {
  const base = `thong-bao-${rec.theme.replace(/_/g, '-')}-${rec.year}`
  const sz = SIZES.find((s) => s.value === size)?.slug || 'doc'
  return `${base}-${AUDIENCE_SLUG[audience]}-${sz}.jpg`
}
