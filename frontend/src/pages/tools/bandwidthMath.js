/**
 * Băng thông theo hệ thập phân của calculator.net:
 * 1 KB = 1.000 byte, 1 byte = 8 bit, một tháng = 365,25 / 12 ngày.
 */

export const MONTH_SECONDS = (365.25 / 12) * 86400
export const YEAR_SECONDS = 365.25 * 86400

const BIT_FACTOR = {
  b: 1,
  kb: 1e3,
  mb: 1e6,
  gb: 1e9,
  tb: 1e12,
  B: 8,
  KB: 8e3,
  MB: 8e6,
  GB: 8e9,
  TB: 8e12,
}

export const DATA_UNITS = [
  { value: 'b', label: 'bit (b)' },
  { value: 'kb', label: 'kilobit (kb)' },
  { value: 'mb', label: 'megabit (mb)' },
  { value: 'gb', label: 'gigabit (gb)' },
  { value: 'tb', label: 'terabit (tb)' },
  { value: 'B', label: 'Byte (B)' },
  { value: 'KB', label: 'Kilobyte (KB)' },
  { value: 'MB', label: 'Megabyte (MB)' },
  { value: 'GB', label: 'Gigabyte (GB)' },
  { value: 'TB', label: 'Terabyte (TB)' },
]

export const BYTE_UNITS = DATA_UNITS.filter((unit) => ['B', 'KB', 'MB', 'GB', 'TB'].includes(unit.value))

export const RATE_UNITS = [
  { value: 'b', label: 'bit/s' },
  { value: 'kb', label: 'Kbit/s' },
  { value: 'mb', label: 'Mbit/s' },
  { value: 'gb', label: 'Gbit/s' },
  { value: 'tb', label: 'Tbit/s' },
]

export const VIEW_PERIODS = [
  { value: 'second', label: 'Mỗi giây', seconds: 1 },
  { value: 'minute', label: 'Mỗi phút', seconds: 60 },
  { value: 'hour', label: 'Mỗi giờ', seconds: 3600 },
  { value: 'day', label: 'Mỗi ngày', seconds: 86400 },
  { value: 'week', label: 'Mỗi tuần', seconds: 604800 },
  { value: 'month', label: 'Mỗi tháng', seconds: MONTH_SECONDS },
  { value: 'year', label: 'Mỗi năm', seconds: YEAR_SECONDS },
]

export function unitLabel(list, value) {
  return list.find((item) => item.value === value)?.label || value
}

export function formatQuantity(value) {
  if (!Number.isFinite(value)) return '—'
  if (value === 0) return '0'
  const abs = Math.abs(value)
  if (abs >= 1e15 || abs < 1e-6) {
    const exp = Math.floor(Math.log10(abs))
    const mantissa = value / 10 ** exp
    const text = new Intl.NumberFormat('vi-VN', { maximumSignificantDigits: 4 }).format(mantissa)
    return `${text} × 10^${exp}`
  }
  if (Number.isInteger(value)) {
    return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value)
  }
  return new Intl.NumberFormat('vi-VN', { maximumSignificantDigits: 10 }).format(value)
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  if (seconds < 1) return `~${formatQuantity(seconds)} giây`
  let rest = Math.round(seconds)
  const days = Math.floor(rest / 86400)
  rest %= 86400
  const hours = Math.floor(rest / 3600)
  rest %= 3600
  const minutes = Math.floor(rest / 60)
  rest %= 60
  const parts = []
  if (days) parts.push(`${formatQuantity(days)} ngày`)
  if (hours) parts.push(`${formatQuantity(hours)} giờ`)
  if (minutes) parts.push(`${formatQuantity(minutes)} phút`)
  if (rest || !parts.length) parts.push(`${formatQuantity(rest)} giây`)
  return `~${parts.join(' ')}`
}

function finiteAmount(value, label) {
  if (value == null || value === '') return { ok: false, error: `Nhập ${label}.` }
  const number = Number(value)
  if (!Number.isFinite(number)) return { ok: false, error: `Nhập ${label}.` }
  if (number < 0) return { ok: false, error: `${label} không được âm.` }
  return { ok: true, number }
}

function bitsOf(amount, unit) {
  const factor = BIT_FACTOR[unit]
  if (factor == null) return null
  return amount * factor
}

export function calcConvert(amount, unit) {
  const parsed = finiteAmount(amount, 'số lượng')
  if (!parsed.ok) return parsed
  if (!BIT_FACTOR[unit]) return { ok: false, error: 'Chọn đơn vị.' }
  const bits = bitsOf(parsed.number, unit)
  const rows = DATA_UNITS
    .filter((item) => item.value !== unit)
    .map((item) => ({
      unit: item.value,
      label: item.label,
      value: bits / BIT_FACTOR[item.value],
    }))
  return {
    ok: true,
    kind: 'convert',
    bits,
    entered: `${formatQuantity(parsed.number)} ${unitLabel(DATA_UNITS, unit)}`,
    rows,
  }
}

export function calcDownload(size, sizeUnit, rate, rateUnit) {
  const file = finiteAmount(size, 'dung lượng tệp')
  if (!file.ok) return file
  const speed = finiteAmount(rate, 'băng thông')
  if (!speed.ok) return speed
  if (!BIT_FACTOR[sizeUnit] || !BIT_FACTOR[rateUnit]) return { ok: false, error: 'Chọn đơn vị.' }
  if (speed.number === 0) return { ok: false, error: 'Băng thông phải lớn hơn 0.' }
  const bits = bitsOf(file.number, sizeUnit)
  const bitsPerSecond = bitsOf(speed.number, rateUnit)
  const seconds = bits / bitsPerSecond
  return {
    ok: true,
    kind: 'download',
    seconds,
    duration: formatDuration(seconds),
    file: `${formatQuantity(file.number)} ${unitLabel(BYTE_UNITS, sizeUnit)}`,
    rate: `${formatQuantity(speed.number)} ${unitLabel(RATE_UNITS, rateUnit)}`,
    bits,
  }
}

export function calcWebsite(views, period, pageSize, pageUnit, factor) {
  const viewCount = finiteAmount(views, 'số lượt xem')
  if (!viewCount.ok) return viewCount
  const size = finiteAmount(pageSize, 'dung lượng trung bình mỗi trang')
  if (!size.ok) return size
  const redundancy = finiteAmount(factor, 'hệ số dự phòng')
  if (!redundancy.ok) return redundancy
  if (redundancy.number === 0) return { ok: false, error: 'Hệ số dự phòng phải lớn hơn 0.' }
  const periodInfo = VIEW_PERIODS.find((item) => item.value === period)
  if (!periodInfo || !BIT_FACTOR[pageUnit]) return { ok: false, error: 'Chọn đơn vị.' }
  const bitsPerView = bitsOf(size.number, pageUnit)
  const bitsPerSecond = (viewCount.number / periodInfo.seconds) * bitsPerView
  const actual = usageFromRate(bitsPerSecond)
  const reserved = usageFromRate(bitsPerSecond * redundancy.number)
  return {
    ok: true,
    kind: 'website',
    factor: redundancy.number,
    showReserved: redundancy.number !== 1,
    actual,
    reserved,
    views: `${formatQuantity(viewCount.number)} ${periodInfo.label.toLowerCase()}`,
    page: `${formatQuantity(size.number)} ${unitLabel(BYTE_UNITS, pageUnit)}`,
  }
}

function usageFromRate(bitsPerSecond) {
  const bytesPerMonth = (bitsPerSecond * MONTH_SECONDS) / 8
  return {
    mbit: bitsPerSecond / 1e6,
    gbMonth: bytesPerMonth / 1e9,
  }
}

export function calcHosting({ usage, usageUnit, rate, rateUnit, source }) {
  const useRate = source === 'rate'
  if (useRate) {
    const speed = finiteAmount(rate, 'băng thông')
    if (!speed.ok) return speed
    if (!BIT_FACTOR[rateUnit] || !BIT_FACTOR[usageUnit]) return { ok: false, error: 'Chọn đơn vị.' }
    const bitsPerSecond = bitsOf(speed.number, rateUnit)
    const bytesPerMonth = (bitsPerSecond * MONTH_SECONDS) / 8
    const monthly = bytesPerMonth / (BIT_FACTOR[usageUnit] / 8)
    return {
      ok: true,
      kind: 'hosting',
      source: 'rate',
      headline: `${formatQuantity(monthly)} ${unitLabel(BYTE_UNITS, usageUnit)} mỗi tháng`,
      detail: `${formatQuantity(speed.number)} ${unitLabel(RATE_UNITS, rateUnit)} tương đương ${formatQuantity(monthly)} ${unitLabel(BYTE_UNITS, usageUnit)} mỗi tháng.`,
    }
  }
  const amount = finiteAmount(usage, 'lượng dùng trong tháng')
  if (!amount.ok) return amount
  if (!BIT_FACTOR[usageUnit] || !BIT_FACTOR[rateUnit]) return { ok: false, error: 'Chọn đơn vị.' }
  const bits = bitsOf(amount.number, usageUnit)
  const bitsPerSecond = bits / MONTH_SECONDS
  const speed = bitsPerSecond / BIT_FACTOR[rateUnit]
  return {
    ok: true,
    kind: 'hosting',
    source: 'usage',
    headline: `${formatQuantity(speed)} ${unitLabel(RATE_UNITS, rateUnit)}`,
    detail: `${formatQuantity(amount.number)} ${unitLabel(BYTE_UNITS, usageUnit)} mỗi tháng tương đương ${formatQuantity(speed)} ${unitLabel(RATE_UNITS, rateUnit)}.`,
  }
}
