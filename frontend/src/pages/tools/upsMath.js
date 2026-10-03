/**
 * Tính cỡ UPS và thời gian chạy khi mất điện.
 *
 * VA thiết bị = W / hệ số công suất thiết bị.
 * Cỡ UPS lấy theo số lớn hơn giữa tổng VA và (tổng W / hệ số của UPS), rồi cộng % dự phòng.
 * Giờ chạy = (điện áp một dãy × Ah mỗi bình × số dãy × hiệu suất) / tổng W.
 * Một dãy = các bình nối tiếp. Điện áp dãy = điện áp mỗi bình × số bình. Ah không cộng khi nối tiếp.
 */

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
      detail: 'Tải dưới 30% công suất máy. UPS lớn hơn nhu cầu hiện tại.',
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
    const wattsTotal = qty * watts
    rows.push({
      name: String(load.name || '').trim() || `Thiết bị ${rows.length + 1}`,
      kind: load.kind || '',
      qty,
      watts,
      pf,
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
    return { ok: false, error: 'Chưa rõ UPS nuôi được bao nhiêu Watt. Không thấy trên nhãn thì chọn 1.000 W mỗi kVA.' }
  }

  const totalW = rows.reduce((sum, row) => sum + row.wattsTotal, 0)
  const totalVA = rows.reduce((sum, row) => sum + row.va, 0)
  const wattLimitedVA = totalW / upsPf
  const sizingVA = Math.max(totalVA, wattLimitedVA)
  const sizingBy = wattLimitedVA > totalVA ? 'watt' : 'va'
  const recommendedVA = sizingVA * (1 + margin / 100)
  const recommendedKVA = recommendedVA / 1000

  const existingKva = positive(upsKva)
  let loadPercent = null
  let vaPercent = null
  let wattPercent = null
  let vaLimit = null
  let wattLimit = null
  let verdict = null
  if (existingKva != null) {
    vaLimit = existingKva * 1000
    wattLimit = vaLimit * upsPf
    vaPercent = (totalVA / vaLimit) * 100
    wattPercent = (totalW / wattLimit) * 100
    loadPercent = Math.max(vaPercent, wattPercent)
    verdict = verdictFor(loadPercent)
  }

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

  const bankVoltage = cellVoltage && seriesCount ? cellVoltage * seriesCount : null
  const batteryReady = Boolean(bankVoltage && cellAmpHours && parallelCount && eff && totalW > 0)

  let runtimeHours = null
  let usableWh = null
  if (batteryReady) {
    usableWh = bankVoltage * cellAmpHours * parallelCount * eff
    runtimeHours = usableWh / totalW
  }

  const minutes = positive(runtimeMinutes)
  let requiredAh = null
  if (minutes && bankVoltage && parallelCount && eff && totalW > 0) {
    requiredAh = (totalW * (minutes / 60)) / (bankVoltage * parallelCount * eff)
  }

  return {
    ok: true,
    rows,
    totalW,
    totalVA,
    margin,
    upsPf,
    wattLimitedVA,
    sizingVA,
    sizingBy,
    recommendedVA,
    recommendedKVA,
    existingKva,
    vaLimit,
    wattLimit,
    vaPercent,
    wattPercent,
    loadPercent,
    verdict,
    cellVoltage,
    cellAmpHours,
    seriesCount,
    parallelCount,
    bankVoltage,
    efficiencyPercent: Number.isFinite(efficiency) ? efficiency : null,
    usableWh,
    runtimeHours,
    requiredAh,
    minutes,
    batteryReady,
  }
}
