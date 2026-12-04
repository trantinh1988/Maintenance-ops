// Logic thuần của tab Thiệp chúc mừng (nhãn theo từng loại, trạng thái, ngày giờ).
import dayjs from 'dayjs'

export const KIND_ORDER = ['birthday', 'anniversary', 'welcome', 'commend']

/** Chữ dùng cho từng loại thiệp — mỗi loại một cách gọi đúng nghĩa. */
export const KIND_META = {
  birthday: {
    label: 'Sinh nhật', icon: '🎂', create: 'Tạo thiệp sinh nhật', date: 'Ngày sinh nhật',
    headline: 'Tiêu đề', repeat: true, repeatHint: 'Năm sau tự gửi lại đúng ngày sinh nhật — chỉ cần tạo một lần.',
    hint: 'Gửi riêng cho nhân viên đúng ngày sinh (theo hồ sơ nhân sự).',
  },
  anniversary: {
    label: 'Kỷ niệm năm làm việc', icon: '🏅', create: 'Tạo thiệp kỷ niệm năm làm việc', date: 'Ngày kỷ niệm',
    headline: 'Tiêu đề', repeat: true, repeatHint: 'Năm sau tự gửi lại cùng ngày, số năm tự tăng thêm 1.',
    hint: 'Gửi vào ngày tròn năm kể từ ngày bắt đầu hợp đồng (ngày vào làm) — từ năm thứ 1.',
  },
  welcome: {
    label: 'Chào mừng nhân viên mới', icon: '👋', create: 'Tạo thiệp chào mừng nhân viên mới', date: 'Ngày bắt đầu làm việc',
    headline: 'Tiêu đề', repeat: false,
    hint: 'Gửi đúng ngày bắt đầu hợp đồng đầu tiên (ngày vào làm). Chỉ gửi một lần.',
  },
  commend: {
    label: 'Tuyên dương / khen thưởng', icon: '🏆', create: 'Tạo thiệp tuyên dương / khen thưởng', date: 'Ngày tuyên dương',
    headline: 'Nội dung tuyên dương', repeat: true, repeatHint: 'Dùng cho giải thưởng định kỳ — năm sau tự gửi lại cùng ngày.',
    hint: 'Thiệp do quản lý tạo khi có thành tích cần ghi nhận.',
  },
}

/** Lặp hằng năm bật sẵn khi tạo thiệp loại này. */
export const REPEAT_DEFAULT = { birthday: true, anniversary: true, welcome: false, commend: false }

export const STATUS_META = {
  planned: { label: 'Sẽ gửi', tone: 'info' },
  scheduled: { label: 'Sẽ gửi', tone: 'info' },
  off: { label: 'Loại thiệp đang tắt', tone: 'neutral' },
  sending: { label: 'Đang gửi', tone: 'info' },
  sent: { label: 'Đã gửi', tone: 'success' },
  failed: { label: 'Lỗi', tone: 'danger' },
  skipped: { label: 'Bỏ qua', tone: 'neutral' },
}

export const CHANNEL_LABEL = { telegram: 'Telegram', zalo: 'Zalo' }

export const PLACEHOLDER_HELP = 'Chèn {ten} = họ tên, {ten_goi} = tên gọi, {so_nam} = số năm làm việc, {cong_ty} = tên công ty.'

export const fmtDay = (iso) => (iso ? dayjs(iso).format('DD/MM/YYYY') : '')
export const fmtSendAt = (iso) => (iso ? dayjs(iso).format('HH:mm · DD/MM') : '')

/** Thiệp còn sửa / bỏ qua / gửi ngay được (chưa gửi xong). */
export const isOpen = (item) => !['sent', 'sending'].includes(item.status)

export const kindLabel = (item) => {
  const meta = KIND_META[item.kind] || { label: item.kind, icon: '' }
  if (item.kind === 'anniversary' && item.years) return `${meta.icon} ${item.years} năm làm việc`
  return `${meta.icon} ${meta.label}`
}

/** Lựa chọn của thanh lọc loại thiệp, kèm số thiệp mỗi loại. */
export const kindFilterOptions = (items) => {
  const count = (k) => (items || []).filter((it) => it.kind === k).length
  return [
    { value: 'all', label: `Tất cả · ${(items || []).length}` },
    ...KIND_ORDER.map((k) => ({ value: k, label: `${KIND_META[k].icon} ${KIND_META[k].label} · ${count(k)}` })),
  ]
}

export const filterByKind = (items, kind) => (kind && kind !== 'all' ? (items || []).filter((it) => it.kind === kind) : items || [])

/** Lời chúc gợi ý của một loại: lời chúc riêng của công ty trước, rồi gợi ý có sẵn (bỏ trùng). */
export const wishOptions = (settings, kind) => {
  const own = settings?.types?.[kind]?.wishes || []
  const bank = settings?.wish_bank?.[kind] || []
  const seen = new Set()
  const pick = (list, group) => list.filter((t) => t && !seen.has(t) && seen.add(t)).map((t) => ({ value: t, label: t, group }))
  return [...pick(own, 'own'), ...pick(bank, 'bank')]
}

/** Ghép ngày dịp + giờ (dayjs) → ISO; không có giờ = theo giờ gửi của loại (null). */
export const combineSendAt = (day, time) => {
  if (!day || !time) return null
  return day.hour(time.hour()).minute(time.minute()).second(0).millisecond(0).toISOString()
}
