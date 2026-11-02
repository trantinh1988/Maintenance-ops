/**
 * Tính cỡ UPS và thời gian chạy khi mất điện.
 *
 * VA thiết bị = W / hệ số công suất thiết bị.
 * Cỡ UPS = số lớn nhất của: tổng VA · tổng W / hệ số của UPS · đỉnh lúc motor khởi động / khả năng quá tải;
 * rồi cộng % chừa thêm và làm tròn lên cỡ máy bán trên thị trường.
 *
 * Giờ chạy theo định luật Peukert: dung lượng Ah ghi trên bình đo ở chế độ xả 20 giờ (C20).
 * Xả nhanh (vài chục phút) thì bình cho ít Ah hơn nhiều, nên không chia thẳng Wh cho W.
 *   I mỗi dãy = W / (điện áp dãy × hiệu suất × số dãy)
 *   t = 20 × (C / (I × 20))^k,   C = Ah × % dung lượng còn lại
 * Một dãy = các bình nối tiếp: cộng điện áp, Ah giữ nguyên. Thêm dãy song song thì chia dòng.
 */

export const RATED_HOURS = 20
// UPS online chịu quá tải khoảng 125–150% trong vài giây; lấy 130% cho an toàn khi motor khởi động.
export const OVERLOAD_RATIO = 1.3
export const STANDARD_KVA = [0.6, 1, 1.5, 2, 3, 6, 10, 15, 20, 30, 40, 60, 80, 100, 120, 160, 200]

export const BATTERY_TYPES = [
  { value: 'vrla', label: 'Ắc quy kín khí AGM / VRLA (phổ biến)', peukert: 1.2 },
  { value: 'gel', label: 'Ắc quy GEL', peukert: 1.15 },
  { value: 'lithium', label: 'Pin Lithium LiFePO4', peukert: 1.05 },
]

export function formatNumber(value, digits = 0) {
  if (value == null || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('vi-VN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  }).format(value)
}

export function formatDuration(hours) {
  if (hours == null || !Number.isFinite(hours) || hours < 0) return '—'
  const totalMinutes = Math.round(hours * 60)
  if (totalMinutes < 1) return 'dưới 1 phút'
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  if (h === 0) return `${m} phút`
  if (m === 0) return `${h} giờ`
  return `${h} giờ ${m} phút`
}

function positive(value) {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

export function standardKvaFor(kva) {
  if (!(kva > 0)) return null
  return STANDARD_KVA.find((size) => size + 1e-9 >= kva) ?? null
}

/** Giờ chạy (Peukert) của một dãy bình với dòng xả I. */
export function peukertHours(capacityAh, currentA, k) {
  if (!(capacityAh > 0) || !(currentA > 0) || !(k > 0)) return null
  return RATED_HOURS * ((capacityAh / (currentA * RATED_HOURS)) ** k)
}

/** Ah mỗi bình (trước khi trừ hao mòn) để chạy đủ `hours` với dòng xả I. */
export function peukertCapacity(hours, currentA, k) {
  if (!(hours > 0) || !(currentA > 0) || !(k > 0)) return null
  return currentA * RATED_HOURS * ((hours / RATED_HOURS) ** (1 / k))
}

function verdictFor(loadPercent) {
  if (loadPercent > 100) {
    return {
      key: 'short',
      alert: 'error',
      label: 'UPS hiện tại không đủ',
      detail: 'Tải đã vượt mức UPS đang lắp chịu được. Cần máy lớn hơn hoặc bớt thiết bị.',
    }
  }
  if (loadPercent >= 80) {
    return {
      key: 'tight',
      alert: 'warning',
      label: 'Gần đầy tải',
      detail: 'UPS đang chạy từ 80% công suất trở lên. Nên chừa chỗ trước khi gắn thêm thiết bị.',
    }
  }
  if (loadPercent < 30) {
    return {
      key: 'spare',
      alert: 'info',
      label: 'UPS đang dư',
      detail: 'Tải dưới 30% công suất máy. UPS lớn hơn nhu cầu hiện tại; thời gian chạy ắc quy sẽ dài hơn.',
    }
  }
  return {
    key: 'ok',
    alert: 'success',
    label: 'UPS hiện tại đủ dùng',
    detail: 'Tải nằm trong khoảng thường dùng, từ 30% đến 80% công suất máy.',
  }
}

export function calcUps({
  loads,
  marginPercent,
  upsKva,
  upsPowerFactor = 1,
  runtimeMinutes,
  battery,
}) {
  const rows = []
  for (const load of loads || []) {
    const qty = positive(load.qty)
    const watts = positive(load.watts)
    const pf = positive(load.pf)
    if (qty == null || watts == null) continue
    if (pf == null || pf > 1) {
      return {
        ok: false,
        error: 'Chọn loại thiết bị. Nếu không thấy hệ phù hợp, chọn Hệ khác và nhập phần trăm UPS phải chịu thêm.',
      }
    }
    const surge = positive(load.surge) ?? 1
    const wattsTotal = qty * watts
    rows.push({
      name: String(load.name || '').trim() || `Thiết bị ${rows.length + 1}`,
      kind: load.kind || '',
      qty,
      watts,
      pf,
      surge,
      wattsTotal,
      va: wattsTotal / pf,
    })
  }

  if (!rows.length) {
    return { ok: false, error: 'Thêm ít nhất một thiết bị có số lượng và công suất Watt lớn hơn 0.' }
  }

  if (marginPercent == null || marginPercent === '') {
    return { ok: false, error: 'Nhập phần trăm chừa thêm. Không cần chừa thì nhập 0.' }
  }
  const margin = Number(marginPercent)
  if (!Number.isFinite(margin) || margin < 0 || margin > 100) {
    return { ok: false, error: 'Phần trăm chừa thêm phải từ 0 đến 100.' }
  }

  const upsPf = positive(upsPowerFactor)
  if (upsPf == null || upsPf > 1) {
    return { ok: false, error: 'Chưa rõ UPS nuôi được bao nhiêu Watt. Không thấy trên nhãn thì chọn 900 W mỗi kVA.' }
  }

  const totalW = rows.reduce((sum, row) => sum + row.wattsTotal, 0)
  const totalVA = rows.reduce((sum, row) => sum + row.va, 0)
  const wattLimitedVA = totalW / upsPf

  // Đỉnh khởi động: nhóm motor lớn nhất khởi động cùng lúc, các tải khác đang chạy.
  const surgeRow = rows
    .filter((row) => row.surge > 1)
    .reduce((best, row) => {
      const extra = row.va * (row.surge - 1)
      return !best || extra > best.extra ? { row, extra } : best
    }, null)
  const peakVA = surgeRow ? totalVA + surgeRow.extra : totalVA
  const surgeVA = surgeRow ? peakVA / OVERLOAD_RATIO : 0

  const sizingVA = Math.max(totalVA, wattLimitedVA, surgeVA)
  let sizingBy = 'va'
  if (sizingVA === surgeVA && surgeVA > Math.max(totalVA, wattLimitedVA)) sizingBy = 'surge'
  else if (wattLimitedVA > totalVA) sizingBy = 'watt'
  const recommendedVA = sizingVA * (1 + margin / 100)
  const recommendedKVA = recommendedVA / 1000
  const standardKVA = standardKvaFor(recommendedKVA)

  const existingKva = positive(upsKva)
  let loadPercent = null
  let vaPercent = null
  let wattPercent = null
  let vaLimit = null
  let wattLimit = null
  let verdict = null
  let surgeOk = null
  if (existingKva != null) {
    vaLimit = existingKva * 1000
    wattLimit = vaLimit * upsPf
    vaPercent = (totalVA / vaLimit) * 100
    wattPercent = (totalW / wattLimit) * 100
    loadPercent = Math.max(vaPercent, wattPercent)
    verdict = verdictFor(loadPercent)
    if (surgeRow) surgeOk = peakVA <= vaLimit * OVERLOAD_RATIO
  }

  const type = BATTERY_TYPES.find((item) => item.value === battery?.type) || BATTERY_TYPES[0]
  const cellVoltage = positive(battery?.cellVoltage)
  const cellAmpHours = positive(battery?.cellAmpHours)
  const seriesCount = positive(battery?.seriesCount)
  const parallelCount = positive(battery?.parallelCount)
  const efficiencyRaw = battery?.efficiencyPercent
  const efficiency = efficiencyRaw == null || efficiencyRaw === '' ? null : Number(efficiencyRaw)
  const eff = efficiency != null && Number.isFinite(efficiency) ? efficiency / 100 : null
  if (efficiency != null && (eff == null || eff <= 0 || eff > 1)) {
    return { ok: false, error: 'Hiệu suất UPS phải từ 1% đến 100%.' }
  }
  const healthRaw = battery?.healthPercent
  const health = healthRaw == null || healthRaw === '' ? 100 : Number(healthRaw)
  if (!Number.isFinite(health) || health < 10 || health > 100) {
    return { ok: false, error: 'Dung lượng còn lại của bình phải từ 10% đến 100%.' }
  }
  const healthRatio = health / 100

  const bankVoltage = cellVoltage && seriesCount ? cellVoltage * seriesCount : null
  const currentReady = Boolean(bankVoltage && parallelCount && eff && totalW > 0)
  const stringCurrent = currentReady ? totalW / (bankVoltage * eff * parallelCount) : null
  const batteryReady = Boolean(currentReady && cellAmpHours)

  let runtimeHours = null
  let linearHours = null
  let cRate = null
  if (batteryReady) {
    const capacity = cellAmpHours * healthRatio
    runtimeHours = peukertHours(capacity, stringCurrent, type.peukert)
    linearHours = (bankVoltage * capacity * parallelCount * eff) / totalW
    cRate = stringCurrent / cellAmpHours
  }

  const minutes = positive(runtimeMinutes)
  let requiredAh = null
  if (minutes && currentReady) {
    requiredAh = peukertCapacity(minutes / 60, stringCurrent, type.peukert) / healthRatio
  }

  return {
    ok: true,
    rows,
    totalW,
    totalVA,
    margin,
    upsPf,
    wattLimitedVA,
    surgeRow: surgeRow?.row || null,
    peakVA,
    surgeVA,
    sizingVA,
    sizingBy,
    recommendedVA,
    recommendedKVA,
    standardKVA,
    existingKva,
    vaLimit,
    wattLimit,
    vaPercent,
    wattPercent,
    loadPercent,
    verdict,
    surgeOk,
    batteryType: type,
    cellVoltage,
    cellAmpHours,
    seriesCount,
    parallelCount,
    bankVoltage,
    efficiencyPercent: Number.isFinite(efficiency) ? efficiency : null,
    healthPercent: health,
    stringCurrent,
    cRate,
    runtimeHours,
    linearHours,
    requiredAh,
    minutes,
    batteryReady,
  }
}
