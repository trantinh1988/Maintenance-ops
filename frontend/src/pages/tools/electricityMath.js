/**
 * Tính điện năng tiêu thụ và tiền điện theo biểu giá bán lẻ điện của Việt Nam.
 *
 * Điện năng: kWh / tháng = số lượng × công suất (W) × giờ dùng / ngày × ngày dùng / tháng ÷ 1000.
 *
 * Biểu giá (đ/kWh, chưa VAT): Quyết định 2892/QĐ-BCT ngày 31/10/2026, áp dụng từ 01/11/2026
 * (giá bán lẻ bình quân 2.159,9037 đ/kWh — QĐ 1305/QĐ-EVN). Sinh hoạt rút từ 6 bậc xuống 5 bậc.
 * Khung giờ: QĐ 963/QĐ-BCT (22/04/2026) — Thứ 2 – Thứ 7: bình thường 06:00–17:30 và 22:30–24:00,
 * cao điểm 17:30–22:30, thấp điểm 00:00–06:00; Chủ nhật không có cao điểm.
 * Đổi biểu giá: sửa TIERS / TARIFFS và TARIFF_SOURCE bên dưới.
 *
 * Sinh hoạt: tính lũy tiến theo bậc; nhiều hộ dùng chung một công tơ (hoặc người thuê nhà, sinh viên:
 * 4 người = 1 hộ) thì định mức mỗi bậc nhân với số hộ.
 * Kinh doanh, sản xuất: giá theo 3 khung giờ. Hành chính sự nghiệp: một giá.
 * Thuế GTGT: 8 % (giảm 2 % theo Nghị quyết 204/2025/QH15, tới 31/12/2026) hoặc 10 %.
 */

export const TARIFF_SOURCE = 'QĐ 2892/QĐ-BCT, áp dụng từ 01/11/2026'

// [số kWh của bậc, đơn giá]. Bậc cuối không giới hạn.
export const TIERS = [
  [100, 1901],
  [100, 2289],
  [200, 2894],
  [300, 3456],
  [Infinity, 3844],
]

const tou = (normal, low, peak) => ({ type: 'tou', prices: { normal, low, peak } })
const flat = (price) => ({ type: 'flat', price })

export const TARIFFS = [
  { key: 'domestic', group: 'Sinh hoạt', label: 'Sinh hoạt — bậc thang 5 bậc', type: 'tier' },
  { key: 'biz_lv', group: 'Kinh doanh', label: 'Kinh doanh — hạ áp (≤ 1 kV)', ...tou(3089, 1880, 5313) },
  { key: 'biz_mv', group: 'Kinh doanh', label: 'Kinh doanh — trung áp trở lên', ...tou(2829, 1577, 4924) },
  { key: 'hotel_lv', group: 'Kinh doanh', label: 'Lưu trú du lịch — hạ áp', ...tou(1966, 1274, 3586) },
  { key: 'hotel_mv', group: 'Kinh doanh', label: 'Lưu trú du lịch — trung áp trở lên', ...tou(1814, 1166, 3348) },
  { key: 'ev_lv', group: 'Kinh doanh', label: 'Trạm sạc xe điện — hạ áp', ...tou(2700, 1620, 4212) },
  { key: 'ev_mv', group: 'Kinh doanh', label: 'Trạm sạc xe điện — trung áp trở lên', ...tou(2549, 1534, 3758) },
  { key: 'mfg_lv', group: 'Sản xuất', label: 'Sản xuất — hạ áp (≤ 1 kV)', ...tou(1966, 1274, 3586) },
  { key: 'mfg_mv', group: 'Sản xuất', label: 'Sản xuất — trên 1 kV đến 35 kV', ...tou(1814, 1166, 3348) },
  { key: 'mfg_hv', group: 'Sản xuất', label: 'Sản xuất — trên 35 kV đến dưới 220 kV', ...tou(1792, 1123, 3218) },
  { key: 'mfg_ehv', group: 'Sản xuất', label: 'Sản xuất — từ 220 kV', ...tou(1771, 1101, 3110) },
  { key: 'care_lv', group: 'Hành chính sự nghiệp', label: 'Bệnh viện, trường học — hạ áp', ...flat(2030) },
  { key: 'care_mv', group: 'Hành chính sự nghiệp', label: 'Bệnh viện, trường học — trung áp trở lên', ...flat(1901) },
  { key: 'public_lv', group: 'Hành chính sự nghiệp', label: 'Chiếu sáng công cộng, HCSN — hạ áp', ...flat(2181) },
  { key: 'public_mv', group: 'Hành chính sự nghiệp', label: 'Chiếu sáng công cộng, HCSN — trung áp trở lên', ...flat(2095) },
  { key: 'custom', group: 'Khác', label: 'Tự nhập đơn giá', type: 'custom' },
]

export const BANDS = {
  normal: 'Giờ bình thường',
  peak: 'Giờ cao điểm',
  low: 'Giờ thấp điểm',
}

// Khung giờ trong ngày (phút từ 00:00).
const DAY_BANDS = [
  { band: 'low', from: 0, to: 360 },
  { band: 'normal', from: 360, to: 1050 },
  { band: 'peak', from: 1050, to: 1350 },
  { band: 'normal', from: 1350, to: 1440 },
]

// Khung dùng điện của thiết bị (phút, có thể qua nửa đêm).
export const USAGE_WINDOWS = {
  spread: { label: 'Rải đều cả ngày', ranges: [[0, 1440]] },
  office: { label: 'Giờ hành chính 08:00 – 17:00', ranges: [[480, 1020]] },
  evening: { label: 'Buổi tối 17:30 – 22:30', ranges: [[1050, 1350]] },
  night: { label: 'Ban đêm 22:00 – 06:00', ranges: [[1320, 1440], [0, 360]] },
}

export function formatNumber(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits }).format(value)
}

export function formatVnd(value) {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(value))} đ`
}

export function tariffOf(key) {
  return TARIFFS.find((item) => item.key === key) || TARIFFS[0]
}

/** Tỉ lệ điện năng rơi vào từng khung giờ, trung bình 6 ngày thường + Chủ nhật (không cao điểm). */
export function bandShares(windowKey) {
  const ranges = (USAGE_WINDOWS[windowKey] || USAGE_WINDOWS.spread).ranges
  const total = ranges.reduce((sum, [a, b]) => sum + (b - a), 0)
  const weekday = { normal: 0, peak: 0, low: 0 }
  ranges.forEach(([a, b]) => {
    DAY_BANDS.forEach(({ band, from, to }) => {
      const overlap = Math.min(b, to) - Math.max(a, from)
      if (overlap > 0) weekday[band] += overlap / total
    })
  })
  const sunday = { normal: weekday.normal + weekday.peak, peak: 0, low: weekday.low }
  return {
    normal: (weekday.normal * 6 + sunday.normal) / 7,
    peak: (weekday.peak * 6) / 7,
    low: (weekday.low * 6 + sunday.low) / 7,
  }
}

export function applianceEnergy(row) {
  const qty = Number(row.qty)
  const watts = Number(row.watts)
  const hours = Number(row.hours)
  const days = Number(row.days)
  if (!(qty > 0) || !(watts > 0) || !(hours > 0) || !(days > 0) || hours > 24 || days > 31) return null
  const perDay = (qty * watts * hours) / 1000
  return { perDay, perMonth: perDay * days }
}

/** Tiền điện sinh hoạt bậc thang; định mức mỗi bậc × số hộ. */
export function tierBill(kwh, households = 1) {
  let rest = kwh
  const rows = []
  TIERS.forEach(([size, price], index) => {
    const width = size === Infinity ? Infinity : size * households
    const used = Math.max(0, Math.min(rest, width))
    rest -= used
    const start = TIERS.slice(0, index).reduce((sum, [s]) => sum + s * households, 0)
    rows.push({
      key: `tier${index + 1}`,
      label: `Bậc ${index + 1}`,
      range: size === Infinity ? `từ ${formatNumber(start + 1, 0)} kWh` : `${formatNumber(start + 1, 0)} – ${formatNumber(start + width, 0)} kWh`,
      kwh: used,
      price,
      amount: used * price,
    })
  })
  return rows
}

function invalid(error) {
  return { ok: false, error }
}

/**
 * input: { source: 'devices' | 'meter', devices: [{qty, watts, hours, days, window}],
 *          kwh, kwhBands: {normal, peak, low}, tariff, households, customPrice, vat }
 */
export function calcElectricity(input) {
  const tariff = tariffOf(input.tariff)
  const vatRate = Number(input.vat)
  if (!(vatRate >= 0 && vatRate <= 20)) return invalid('Thuế GTGT phải trong khoảng 0 – 20 %.')
  const households = Number(input.households) || 1
  if (tariff.type === 'tier' && !(households >= 1 && households <= 50)) return invalid('Số hộ dùng chung từ 1 đến 50.')
  if (tariff.type === 'custom' && !(Number(input.customPrice) > 0)) return invalid('Nhập đơn giá điện (đ/kWh).')

  let devices = []
  let bands = { normal: 0, peak: 0, low: 0 }
  let monthKwh = 0
  let dayKwh = null

  if (input.source === 'meter') {
    if (tariff.type === 'tou') {
      bands = {
        normal: Number(input.kwhBands?.normal) || 0,
        peak: Number(input.kwhBands?.peak) || 0,
        low: Number(input.kwhBands?.low) || 0,
      }
      monthKwh = bands.normal + bands.peak + bands.low
    } else {
      monthKwh = Number(input.kwh) || 0
    }
    if (!(monthKwh > 0)) return invalid('Nhập số kWh tiêu thụ trong tháng.')
  } else {
    devices = (input.devices || []).map((row) => {
      const energy = applianceEnergy(row)
      if (!energy) return { ...row, energy: null }
      const shares = bandShares(row.window)
      return { ...row, energy, shares }
    })
    const valid = devices.filter((row) => row.energy)
    if (!valid.length) return invalid('Nhập ít nhất một thiết bị có số lượng, công suất, giờ dùng (≤ 24) và ngày dùng (≤ 31).')
    valid.forEach((row) => {
      monthKwh += row.energy.perMonth
      Object.keys(bands).forEach((band) => { bands[band] += row.energy.perMonth * row.shares[band] })
    })
    dayKwh = valid.reduce((sum, row) => sum + row.energy.perDay, 0)
  }

  let lines
  if (tariff.type === 'tier') {
    lines = tierBill(monthKwh, households)
  } else if (tariff.type === 'tou') {
    lines = ['normal', 'peak', 'low'].map((band) => ({
      key: band,
      label: BANDS[band],
      kwh: bands[band],
      price: tariff.prices[band],
      amount: bands[band] * tariff.prices[band],
    }))
  } else {
    const price = tariff.type === 'flat' ? tariff.price : Number(input.customPrice)
    lines = [{ key: 'flat', label: 'Một giá', kwh: monthKwh, price, amount: monthKwh * price }]
  }

  const beforeVat = Math.round(lines.reduce((sum, line) => sum + line.amount, 0))
  const vat = Math.round(beforeVat * vatRate / 100)
  const total = beforeVat + vat
  const avgPrice = monthKwh > 0 ? total / monthKwh : null

  // Phần tiền ước theo thiết bị = điện năng × giá bình quân (gồm VAT) của cả hóa đơn.
  const shares = devices.filter((row) => row.energy).map((row) => ({
    id: row.id,
    name: row.name,
    perDay: row.energy.perDay,
    perMonth: row.energy.perMonth,
    percent: (row.energy.perMonth / monthKwh) * 100,
    cost: row.energy.perMonth * avgPrice,
  }))

  return {
    ok: true,
    tariff,
    households,
    vatRate,
    dayKwh,
    monthKwh,
    yearKwh: monthKwh * 12,
    lines: tariff.type === 'tier' ? lines : lines.filter((line) => line.kwh > 0 || tariff.type !== 'tou'),
    beforeVat,
    vat,
    total,
    yearTotal: total * 12,
    avgPrice,
    devices: shares,
  }
}
