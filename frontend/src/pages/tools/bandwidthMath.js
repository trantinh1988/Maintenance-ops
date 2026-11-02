/**
 * Băng thông và dung lượng.
 * Hệ thập phân (nhà mạng, hãng ổ cứng): 1 KB = 1.000 byte. Hệ nhị phân (Windows, đầu ghi): 1 KiB = 1.024 byte.
 * 1 byte = 8 bit, một tháng = 365,25 / 12 ngày.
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
  KiB: 8 * 1024,
  MiB: 8 * 1024 ** 2,
  GiB: 8 * 1024 ** 3,
  TiB: 8 * 1024 ** 4,
}

// Đường truyền thật chỉ đạt khoảng 90% tốc độ danh định (TCP/IP, mã hóa, chia sẻ đường truyền).
export const LINE_EFFICIENCY = 0.9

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
  { value: 'KiB', label: 'Kibibyte (KiB = 1.024 B)' },
  { value: 'MiB', label: 'Mebibyte (MiB)' },
  { value: 'GiB', label: 'Gibibyte (GiB — Windows ghi "GB")' },
  { value: 'TiB', label: 'Tebibyte (TiB)' },
]

export const BYTE_UNITS = DATA_UNITS.filter((unit) => !['b', 'kb', 'mb', 'gb', 'tb'].includes(unit.value))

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
  const realSeconds = seconds / LINE_EFFICIENCY
  return {
    ok: true,
    kind: 'download',
    seconds,
    duration: formatDuration(seconds),
    realDuration: formatDuration(realSeconds),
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

/**
 * Camera: gợi ý bitrate luồng chính (Mbps) ở 25 khung/giây, cảnh bình thường.
 * H.265 tiết kiệm khoảng một nửa so với H.264. Cảnh đông người / ban đêm nhiều nhiễu thì bitrate cao hơn.
 *
 * H.265+ (mã hóa thông minh — Hikvision H.265+, Dahua Smart H.265+…) là bitrate thay đổi:
 *  - cảnh tĩnh nén rất sâu → bitrate TRUNG BÌNH chỉ khoảng một nửa H.265 → dùng để tính ổ cứng;
 *  - khi cảnh chuyển động, bitrate vọt lên gần mức trần H.265 → dùng mức ĐỈNH này để tính mạng
 *    (uplink, băng thông vào đầu ghi), nếu không sẽ rớt hình đúng lúc có sự việc.
 */
export const CAMERA_RESOLUTIONS = [
  { value: '1mp', label: '1 MP (720p)', h264: 2, h265: 1, h265plus: 0.5 },
  { value: '2mp', label: '2 MP (1080p)', h264: 4, h265: 2, h265plus: 1 },
  { value: '4mp', label: '4 MP (2K)', h264: 6, h265: 3, h265plus: 1.5 },
  { value: '5mp', label: '5 MP', h264: 8, h265: 4, h265plus: 2 },
  { value: '8mp', label: '8 MP (4K)', h264: 12, h265: 6, h265plus: 3 },
]

export const CAMERA_CODECS = [
  { value: 'h265plus', label: 'H.265+' },
  { value: 'h265', label: 'H.265' },
  { value: 'h264', label: 'H.264' },
]

export function codecLabel(codec) {
  return CAMERA_CODECS.find((item) => item.value === codec)?.label || 'H.265'
}

export const DISK_SIZES_TB = [1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20]
// Chừa 10% cho hệ thống file của đầu ghi và để ghi đè vòng không bị hụt ngày.
export const STORAGE_RESERVE = 0.1

/** Bitrate trung bình gợi ý (Mbps) — với H.264 / H.265 cũng là mức đỉnh. */
export function suggestedBitrate(resolution, codec) {
  const preset = CAMERA_RESOLUTIONS.find((item) => item.value === resolution)
  if (!preset) return null
  if (codec === 'h264') return preset.h264
  if (codec === 'h265plus') return preset.h265plus
  return preset.h265
}

/** Bitrate đỉnh (Mbps) để tính mạng. H.265+ lấy trần H.265 của độ phân giải đó. */
export function peakBitrate(resolution, codec, average) {
  if (codec !== 'h265plus') return average
  const preset = CAMERA_RESOLUTIONS.find((item) => item.value === resolution)
  return Math.max(average, preset?.h265 ?? average)
}

export function calcCamera({ groups, days, hoursPerDay, motionPercent, diskTb }) {
  const rows = []
  for (const group of groups || []) {
    const count = Number(group.count)
    if (!Number.isFinite(count) || count <= 0) continue
    const bitrate = Number(group.bitrate ?? suggestedBitrate(group.resolution, group.codec))
    if (!Number.isFinite(bitrate) || bitrate <= 0) {
      return { ok: false, error: 'Nhập bitrate (Mbps) cho từng nhóm camera.' }
    }
    const preset = CAMERA_RESOLUTIONS.find((item) => item.value === group.resolution)
    const peak = peakBitrate(group.resolution, group.codec, bitrate)
    rows.push({
      name: String(group.name || '').trim() || `Nhóm ${rows.length + 1}`,
      count,
      bitrate,
      peak,
      resolution: preset?.label || '—',
      codec: codecLabel(group.codec),
      smart: group.codec === 'h265plus',
      mbps: count * bitrate,
      peakMbps: count * peak,
    })
  }
  if (!rows.length) return { ok: false, error: 'Nhập số lượng camera cho ít nhất một nhóm.' }
  const keepDays = Number(days)
  if (!Number.isFinite(keepDays) || keepDays <= 0) return { ok: false, error: 'Nhập số ngày cần lưu.' }
  const hours = hoursPerDay == null || hoursPerDay === '' ? 24 : Number(hoursPerDay)
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24) return { ok: false, error: 'Số giờ ghi mỗi ngày từ 1 đến 24.' }
  const motion = motionPercent == null || motionPercent === '' ? 100 : Number(motionPercent)
  if (!Number.isFinite(motion) || motion <= 0 || motion > 100) {
    return { ok: false, error: 'Tỉ lệ thời gian có ghi từ 1% đến 100% (ghi liên tục = 100%).' }
  }

  // Ổ cứng tính theo bitrate trung bình; mạng tính theo bitrate đỉnh.
  const avgMbps = rows.reduce((sum, row) => sum + row.mbps, 0)
  const totalMbps = rows.reduce((sum, row) => sum + row.peakMbps, 0)
  const cameraCount = rows.reduce((sum, row) => sum + row.count, 0)
  const dutyRatio = (hours / 24) * (motion / 100)
  const bytesPerDay = ((avgMbps * 1e6) / 8) * 86400 * dutyRatio
  const storageTb = (bytesPerDay * keepDays) / 1e12
  const neededTb = storageTb * (1 + STORAGE_RESERVE)
  const disk = Number(diskTb)
  const diskCount = Number.isFinite(disk) && disk > 0 ? Math.ceil(neededTb / disk) : null
  // Link 100 Mbps chỉ nên chạy tới khoảng 70% để không rớt hình.
  const uplink = totalMbps <= 70 ? '100 Mbps là đủ' : (totalMbps <= 700 ? 'Cần cổng Gigabit (1 Gbps)' : 'Cần uplink 10 Gbps hoặc chia nhiều đầu ghi')

  return {
    ok: true,
    kind: 'camera',
    rows,
    cameraCount,
    avgMbps,
    totalMbps,
    hasSmart: rows.some((row) => row.smart),
    perDayGb: bytesPerDay / 1e9,
    storageTb,
    neededTb,
    diskTb: Number.isFinite(disk) && disk > 0 ? disk : null,
    diskCount,
    days: keepDays,
    hours,
    motion,
    uplink,
  }
}
