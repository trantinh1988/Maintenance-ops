import dayjs from 'dayjs'

/** Logic thuần của trang Cài đặt OT: chuyển dữ liệu API ↔ form. */

const time = (value) => (value ? dayjs(value, 'HH:mm') : null)
const hm = (value) => (value ? value.format('HH:mm') : null)

const MINUTE_FIELDS = [
  'remind_planned_minutes', 'b2_remind_minutes', 'missing_end_photo_minutes',
  'b2_threshold_minutes', 'callout_minimum_minutes', 'callout_merge_minutes', 'planned_tolerance_minutes',
  'rounding_minutes', 'pending_start_after_minutes',
  'staff_auto_agree_hours', 'review_remind_hours', 'escalate_hours', 'gps_radius_m',
  'weekday_break_minutes', 'weekday_break_after_minutes', 'offday_break_minutes', 'offday_break_after_minutes',
  'open_end_flag_minutes',
]
const BOOL_FIELDS = ['deduct_lunch_off_days', 'auto_approve', 'gps_required', 'allow_gallery']
// escalate_user_ids sửa ở tab Bật & phạm vi (cùng Người duyệt OT) — form Quy định không gửi để khỏi ghi đè
const LIST_FIELDS = ['weekly_off_days', 'b2_kinds', 'quick_hours']

export const ROUNDING_OPTIONS = [
  { value: 0, label: 'Không làm tròn' },
  { value: 5, label: '5 phút' },
  { value: 10, label: '10 phút' },
  { value: 15, label: '15 phút' },
  { value: 30, label: '30 phút' },
]

/** Loại OT (OvertimeSession.SOURCE_CHOICES_OT) — nhãn khớp backend, mô tả cho trang Cài đặt. */
export const OT_SOURCES = {
  A: { label: 'Có kế hoạch', desc: 'lập trước bằng ô Tăng ca trên lưới phân công; được duyệt sẵn.' },
  B1: { label: 'Xử lý ngay ngoài giờ', desc: 'sự cố / sửa chữa chọn «Xử lý ngay» khi đang ngoài giờ hành chính; duyệt sau.' },
  B2: { label: 'Làm ngoài giờ', desc: 'việc đang dở cuối ngày, người phụ trách bấm «Cần ở lại»; sự cố duyệt sau, loại khác chờ duyệt.' },
  B3: { label: 'Quản lý yêu cầu', desc: 'quản lý bấm «Yêu cầu tăng ca» trên chi tiết việc; được duyệt sẵn.' },
}

export const HOUR_OPTIONS =Array.from({ length: 24 }, (_, hour) => ({ value: hour, label: `${hour}h` }))

export function policyToForm(policy) {
  if (!policy) return {}
  const values = {
    weekday_hours: (policy.weekday_hours || []).map(([a, b]) => [time(a), time(b)]),
    saturday_hours: (policy.saturday_hours || []).map(([a, b]) => [time(a), time(b)]),
    lunch: [time(policy.lunch_start), time(policy.lunch_end)],
    night_start: time(policy.night_start),
    night_end: time(policy.night_end),
    unknown_time_prompt: time(policy.unknown_time_prompt),
    end_photo_deadline: time(policy.end_photo_deadline),
  }
  MINUTE_FIELDS.concat(BOOL_FIELDS, LIST_FIELDS).forEach((key) => { values[key] = policy[key] })
  return values
}

const windows = (list) => (list || [])
  .filter((range) => range && range[0] && range[1])
  .map(([a, b]) => [hm(a), hm(b)])

export function formToPolicy(values) {
  const payload = {
    weekday_hours: windows(values.weekday_hours),
    saturday_hours: windows(values.saturday_hours),
    lunch_start: hm(values.lunch?.[0]),
    lunch_end: hm(values.lunch?.[1]),
    night_start: hm(values.night_start),
    night_end: hm(values.night_end),
    unknown_time_prompt: hm(values.unknown_time_prompt) || '',
    end_photo_deadline: hm(values.end_photo_deadline),
  }
  MINUTE_FIELDS.concat(BOOL_FIELDS, LIST_FIELDS).forEach((key) => { payload[key] = values[key] })
  return payload
}

export const PAY_FIELDS = [
  'weekday_rate', 'rest_day_rate', 'holiday_rate', 'night_allowance_percent', 'convert_enabled', 'convert_threshold_minutes',
]

/** Form dùng giờ cho tỉ lệ quy đổi (7,5 giờ = 1 công); API lưu phút. */
export function payToForm(pay) {
  const values = Object.fromEntries(PAY_FIELDS.map((key) => [key, pay?.[key] ?? null]))
  values.convert_enabled = Boolean(pay?.convert_enabled)
  values.convert_threshold_minutes = (pay?.convert_threshold_minutes || 450) / 60
  return values
}

export function payFromForm(values) {
  return { ...values, convert_threshold_minutes: Math.round(Number(values.convert_threshold_minutes || 7.5) * 60) }
}

export const formatDay = (iso) => (iso ? dayjs(iso).format('DD/MM/YYYY') : '—')

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']
export const formatHoliday = (iso) => `${WEEKDAYS[dayjs(iso).day()]} ${dayjs(iso).format('DD/MM/YYYY')}`

/** Ngày áp dụng mặc định: hôm nay; chọn được hôm nay trở đi (phiếu đã qua giữ cài đặt cũ). */
export const defaultEffective = () => dayjs().startOf('day')
export const disablePastDays = (current) => current && current < dayjs().startOf('day')
