export const WARRANTY_OPTIONS = [
  { value: 6, label: '6 Tháng' },
  { value: 12, label: '12 Tháng' },
  { value: 18, label: '18 Tháng' },
  { value: 24, label: '24 Tháng' },
  { value: 30, label: '30 Tháng' },
  { value: 36, label: '36 Tháng' },
]

/** Giá trị Select đặc biệt — mở ô nhập số tháng tùy ý */
export const WARRANTY_CUSTOM_VALUE = 'custom'

export const WARRANTY_SELECT_OPTIONS = [
  ...WARRANTY_OPTIONS,
  { value: WARRANTY_CUSTOM_VALUE, label: 'Khác...' },
]

export const WARRANTY_MONTHS_MIN = 1
export const WARRANTY_MONTHS_MAX = 120

export const EXPIRING_SOON_DAYS = 30

export const WARRANTY_STATUS_FILTER_OPTIONS = [
  { value: 'in_warranty', label: 'Còn bảo hành' },
  { value: 'expired', label: 'Hết bảo hành' },
]

export const KPI_FILTER_KEYS = {
  ALL: 'all',
  IN_WARRANTY: 'in_warranty',
  EXPIRING_SOON: 'expiring_soon',
  EXPIRED: 'expired',
  NOT_STARTED: 'not_started',
}
