/**
 * Tính sụt áp trên cáp hạ áp theo cách của TCVN 7447-5-52:2010 (IEC 60364-5-52), phụ lục G.
 *
 *   ΔU = b × (ρ/S × cosφ + x × sinφ) × L × I
 *     b = 2 (một pha, một chiều — dây đi + dây về), √3 (ba pha cân bằng, ΔU dây–dây)
 *     ρ  = điện trở suất ở nhiệt độ làm việc của ruột dẫn:
 *          ρθ = ρ20 × (1 + α × (θ − 20)), θ = 70 °C (cách điện PVC) hoặc 90 °C (XLPE / EPR)
 *          Đồng ρ20 = 0,017241 Ω·mm²/m, α = 0,00393; Nhôm ρ20 = 0,028264 Ω·mm²/m, α = 0,00403
 *          (TCVN 6612:2007 / IEC 60228)
 *     x  = điện kháng 0,08 mΩ/m (giá trị phụ lục G dùng khi không có số của nhà sản xuất).
 *          Một chiều: bỏ x, cosφ = 1.
 *     L  = chiều dài tuyến một chiều (m), I = dòng làm việc (A); n sợi song song chia R và x cho n.
 *   ΔU% = ΔU / U × 100, U = điện áp danh định (ba pha: điện áp dây).
 *
 * Giới hạn (phụ lục G, bảng G.52.1) tính từ điểm đấu nối tới thiết bị:
 *   Nguồn từ lưới hạ áp công cộng: chiếu sáng 3 %, thiết bị khác 5 %.
 *   Nguồn từ trạm biến áp / máy phát riêng: chiếu sáng 6 %, thiết bị khác 8 %.
 *   Tuyến dài hơn 100 m được cộng thêm 0,005 % mỗi mét vượt 100 m, tối đa thêm 0,5 %.
 * Lưới hạ áp Việt Nam: 220 V một pha / 380 V ba pha, 50 Hz (TCVN 7995:2009 chuẩn hóa 230/400 V).
 */

export const CONDUCTORS = {
  cu: { label: 'Đồng (Cu)', rho20: 0.017241, alpha: 0.00393 },
  al: { label: 'Nhôm (Al)', rho20: 0.028264, alpha: 0.00403 },
}

export const INSULATIONS = {
  pvc: { label: 'PVC — ruột 70 °C', temp: 70 },
  xlpe: { label: 'XLPE / EPR — ruột 90 °C', temp: 90 },
}

export const SYSTEMS = {
  ac1: { label: 'Xoay chiều 1 pha', factor: 2, voltages: [220, 230], defaultVoltage: 220 },
  ac3: { label: 'Xoay chiều 3 pha', factor: Math.sqrt(3), voltages: [380, 400], defaultVoltage: 380 },
  dc: { label: 'Một chiều (DC)', factor: 2, voltages: [12, 24, 48, 110], defaultVoltage: 24 },
}

// Tiết diện danh định (mm²) theo TCVN 6612:2007 / IEC 60228.
export const SECTIONS = [0.5, 0.75, 1, 1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300, 400]

export const REACTANCE_OHM_PER_M = 0.00008

export const LIMIT_PRESETS = {
  public: { label: 'Lưới hạ áp công cộng (điện lực)', lighting: 3, other: 5 },
  private: { label: 'Trạm biến áp / máy phát riêng', lighting: 6, other: 8 },
}

export function formatNumber(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return '—'
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: digits }).format(value)
}

export function resistivityAt(material, insulation) {
  const metal = CONDUCTORS[material] || CONDUCTORS.cu
  const temp = (INSULATIONS[insulation] || INSULATIONS.pvc).temp
  return metal.rho20 * (1 + metal.alpha * (temp - 20))
}

/** Giới hạn % theo bảng G.52.1, kể cả phần cộng thêm cho tuyến > 100 m. */
export function allowedPercent({ source, use, length, customLimit }) {
  if (source === 'custom') return Number(customLimit)
  const preset = LIMIT_PRESETS[source] || LIMIT_PRESETS.public
  const base = use === 'lighting' ? preset.lighting : preset.other
  const extra = Math.min(0.5, Math.max(0, (Number(length) - 100) * 0.005))
  return base + extra
}

/** Dòng làm việc từ công suất tác dụng P (kW). */
export function currentFromPower({ system, powerKw, voltage, cosPhi }) {
  const watts = Number(powerKw) * 1000
  if (system === 'dc') return watts / voltage
  if (system === 'ac3') return watts / (Math.sqrt(3) * voltage * cosPhi)
  return watts / (voltage * cosPhi)
}

function dropFor({ system, section, parallel, length, current, cosPhi, rho }) {
  const sys = SYSTEMS[system] || SYSTEMS.ac1
  const r = rho / section / parallel
  const x = system === 'dc' ? 0 : REACTANCE_OHM_PER_M / parallel
  const cos = system === 'dc' ? 1 : cosPhi
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos))
  const perMeterPerAmp = sys.factor * (r * cos + x * sin)
  return {
    r,
    x,
    perMeterPerAmp,
    volts: perMeterPerAmp * length * current,
    // Tổn hao trên cáp: 1 pha / DC = 2·I²·R·L, 3 pha = 3·I²·R·L.
    lossWatts: (system === 'ac3' ? 3 : 2) * current * current * r * length,
  }
}

function invalid(error) {
  return { ok: false, error }
}

export function calcVoltageDrop(input) {
  const system = SYSTEMS[input.system] ? input.system : 'ac1'
  const voltage = Number(input.voltage)
  const length = Number(input.length)
  const section = Number(input.section)
  const parallel = Number(input.parallel) || 1
  const cosPhi = system === 'dc' ? 1 : Number(input.cosPhi)

  if (!(voltage > 0)) return invalid('Nhập điện áp danh định lớn hơn 0.')
  if (system !== 'dc' && !(cosPhi > 0 && cosPhi <= 1)) return invalid('Hệ số công suất cosφ phải trong khoảng 0 – 1.')
  if (!(length > 0)) return invalid('Nhập chiều dài tuyến cáp lớn hơn 0 m.')
  if (!(section > 0)) return invalid('Chọn tiết diện ruột dẫn.')
  if (!Number.isInteger(parallel) || parallel < 1 || parallel > 12) return invalid('Số sợi song song mỗi pha từ 1 đến 12.')

  let current
  if (input.loadBy === 'power') {
    const power = Number(input.powerKw)
    if (!(power > 0)) return invalid('Nhập công suất tải lớn hơn 0 kW.')
    current = currentFromPower({ system, powerKw: power, voltage, cosPhi })
  } else {
    current = Number(input.current)
    if (!(current > 0)) return invalid('Nhập dòng điện tải lớn hơn 0 A.')
  }

  const limit = allowedPercent({ source: input.source, use: input.use, length, customLimit: input.customLimit })
  if (!(limit > 0 && limit < 100)) return invalid('Giới hạn sụt áp cho phép phải trong khoảng 0 – 100 %.')

  const rho = resistivityAt(input.material, input.insulation)
  const base = { system, section, parallel, length, current, cosPhi, rho }
  const drop = dropFor(base)
  const percent = (drop.volts / voltage) * 100
  const loadWatts = system === 'dc'
    ? voltage * current
    : (system === 'ac3' ? Math.sqrt(3) : 1) * voltage * current * cosPhi

  const table = SECTIONS.map((size) => {
    const row = dropFor({ ...base, section: size })
    const pct = (row.volts / voltage) * 100
    return { section: size, volts: row.volts, percent: pct, pass: pct <= limit, lossWatts: row.lossWatts }
  })
  const minPass = table.find((row) => row.pass) || null
  const maxLength = (limit / 100) * voltage / (drop.perMeterPerAmp * current)

  return {
    ok: true,
    system,
    voltage,
    current,
    cosPhi,
    length,
    section,
    parallel,
    rho,
    rOhmPerKm: drop.r * 1000,
    xOhmPerKm: drop.x * 1000,
    volts: drop.volts,
    percent,
    endVoltage: voltage - drop.volts,
    limit,
    pass: percent <= limit,
    lossWatts: drop.lossWatts,
    lossPercent: loadWatts > 0 ? (drop.lossWatts / loadWatts) * 100 : null,
    loadWatts,
    maxLength,
    minPass,
    table,
  }
}
