import { STAFF_STATS_SOURCES } from './constants'

/**
 * Trình bày KPI của tab Thống kê KPI. Công thức ở backend (services/staff_kpi.py) —
 * giữ các con số dưới đây khớp với file đó.
 *
 * 4 phần chính = 100 điểm + điểm cộng Tăng ca (tối đa +10, tổng không quá 100).
 */
export const KPI_PARTS = [
  {
    key: 'attendance',
    label: 'Chuyên cần',
    max: 20,
    short: 'Đi làm đủ ngày',
    explain: 'Tính từng ngày phải đi làm (Thứ 2 – Thứ 7 đã qua, trừ lễ). Bảng công cho biết phải có mặt bao nhiêu: N = 1 ngày, nghỉ phép / nghỉ bù nửa buổi = 0,5, nghỉ cả ngày thì bỏ ngày đó (nghỉ phép không bị trừ), vắng X = có mặt 0. Lưới phân công cho biết có mặt thật: ca N = 1, S / C = 0,5 (ngày đội làm việc mình phụ trách cũng tính). Chuyên cần = tổng có mặt ÷ tổng phải có mặt. Ngày bảng công N mà không có việc trên lưới tính 0. Người chưa có bảng công thì mọi ngày phải có mặt 1.',
  },
  {
    key: 'output',
    label: 'Khối lượng việc',
    max: 50,
    short: 'Làm được bao nhiêu công',
    explain: 'Công làm ÷ chuẩn 1 công mỗi ngày phải đi làm. Công làm = Σ mỗi việc có tên trên lưới: phần ngày làm × hệ số loại việc × hệ số tiến độ (việc đã xong, trừ Sự cố: số ngày dự kiến ÷ số ngày làm thật, từ 0,8 đến 1,25 — vượt tiến độ không bị thiệt công, làm kéo dài không được tính đủ). Mỗi người mỗi ngày tối đa 1 ngày làm: có tên ở nhiều việc cùng ngày thì ngày đó chia cho các việc (vd. cả ngày Dự án + cả ngày Hạng mục nhỏ = 0,5 + 0,5).',
  },
  {
    key: 'lead',
    label: 'Phụ trách',
    max: 10,
    short: 'Điều phối đội',
    explain: 'Công phụ trách ÷ chuẩn 0,5 công mỗi ngày phải đi làm. Công phụ trách = Σ mỗi ngày có người khác làm việc mình phụ trách: phần ngày × hệ số quy mô đội (1 người 0,5 · 2–3 người 1 · từ 4 người 1,5) × hệ số loại việc × 50%. Phụ trách nhiều việc cùng ngày thì ngày đó chia cho các việc. Không cần có tên trên lưới. Phụ trách mà làm một mình thì chỉ tính công làm.',
  },
  {
    key: 'completion',
    label: 'Tiến độ',
    max: 20,
    short: 'Xong đúng kế hoạch',
    explain: 'Việc có hạn trong kỳ (tới hôm nay), tính theo số ngày công của việc. Việc bắt đầu từ ngày áp dụng: so số ngày làm thật (từ ngày đầu có người trên lưới tới ngày xong) với số ngày dự kiến — bằng hoặc ít hơn 100% · chậm ≤ 1 ngày hoặc ≤ 10% 80% · ≤ 30% 50% · hơn nữa hoặc quá số ngày mà chưa xong 0%; bắt đầu trễ không bị trừ; Sự cố theo giờ so hạn xử lý (trễ ≤ 50% thời lượng: 50%). Trễ có lý do khách quan không bị trừ. Việc cũ: xong = 100%. Không có việc đến hạn thì đủ điểm.',
  },
  {
    key: 'ot',
    label: 'Tăng ca',
    max: 10,
    bonus: true,
    short: 'Điểm cộng',
    explain: 'Điểm cộng từ giờ OT đã duyệt trên Bảng OT. OT đột xuất (xử lý ngay / ở lại xử lý phát sinh) mỗi giờ tính 1,5; OT có kế hoạch (lập trên lưới, quản lý yêu cầu) tính 1. Điểm = 10 × √(giờ quy đổi ÷ 40 giờ/tháng): giờ đầu được nhiều điểm, càng nhiều càng chậm lại, đủ 10 ở mức trần luật 40 giờ/tháng. Không làm OT không bị trừ. Tổng KPI không quá 100.',
  },
]

// Khớp backend services/staff_kpi.py
export const OT_MONTH_HOURS = 40
export const OT_NATURE_WEIGHTS = [['Đột xuất (B1 xử lý ngay, B2 ở lại)', 1.5], ['Có kế hoạch (A lưới, B3 yêu cầu)', 1.0]]
/** Ví dụ tháng đủ 26 ngày, OT có kế hoạch: giờ → điểm */
export const OT_EXAMPLES = [2, 5, 10, 20, 30, 40].map((h) => [h, Math.round(10 * Math.sqrt(Math.min(1, h / OT_MONTH_HOURS)) * 10) / 10])

/** Tháng vượt trần 40 giờ OT thực tế → chuỗi cảnh báo, rỗng nếu không có */
export const otOverLimitText = (detail) => (detail?.ot_over_limit || [])
  .map(({ month, hours }) => `${month.slice(5)}/${month.slice(0, 4)}: ${String(hours).replace('.', ',')} giờ`)
  .join(' · ')

// Khớp backend services/staff_kpi.py — hệ số cho MỘT NGÀY CÔNG; việc ngắn tính tối thiểu 1 ca (0,5)
export const WORKER_WEIGHTS = [
  ['Sự cố', 1.3], ['Sửa chữa', 1.15], ['Dự án', 1.1], ['Hạng mục nhỏ', 1.0], ['Bảo trì', 0.9],
]
export const LEAD_WEIGHTS = [
  ['Dự án', 1.2], ['Hạng mục nhỏ', 1.1], ['Sự cố', 1.1], ['Sửa chữa', 1.0], ['Bảo trì', 0.9],
]
/** Hệ số quy mô đội khi phụ trách — số người khác có tên trên lưới hôm đó */
export const TEAM_SIZE_WEIGHTS = [['1 người', 0.5], ['2–3 người', 1.0], ['Từ 4 người', 1.5]]

export const GRADE_TONE = { A: 'success', B: 'info', C: 'warning', D: 'danger' }
export const GRADE_LABEL = { A: 'Xuất sắc (≥ 85)', B: 'Tốt (70–84)', C: 'Đạt (50–69)', D: 'Cần cải thiện (< 50)' }

export const MIN_KPI_DAYS = 5

export const fmtKpi = (score) => (score == null ? '—' : Number(score).toFixed(1))

const num = (v, digits = 1) => {
  const n = Number(v) || 0
  return Number.isInteger(n) ? String(n) : n.toFixed(digits).replace(/\.0+$/, '').replace('.', ',')
}

/**
 * Chuyên cần bằng lời, ghi rõ phép tính:
 * "Có mặt 81,5/86 ngày · 86 = 102 ngày công − 16 nghỉ phép · thiếu 4,5: không có việc 4, thiếu ca 0,5"
 * Dữ liệu cũ (không có attendance_need) → số ngày có việc.
 */
export function attendanceFigure(detail) {
  if (!detail) return '—'
  if (detail.attendance_need == null) {
    return `${num(detail.field_days)}/${num(detail.available_days)} ngày có việc`
  }
  const need = Number(detail.attendance_need) || 0
  const parts = [`Có mặt ${num(detail.attendance_present)}/${num(need)} ngày`]
  if (detail.leave_days && detail.workdays) {
    parts.push(`${num(need)} = ${num(detail.workdays)} ngày công − ${num(detail.leave_days)} nghỉ phép`)
  }
  const missing = [
    detail.idle_days ? `không có việc ${num(detail.idle_days)}` : null,
    detail.short_days ? `thiếu ca ${num(detail.short_days)}` : null,
    detail.absent_days ? `vắng ${num(detail.absent_days)}` : null,
  ].filter(Boolean)
  if (missing.length) {
    const gap = need - (Number(detail.attendance_present) || 0)
    parts.push(`thiếu ${num(gap)}: ${missing.join(', ')}`)
  }
  if (detail.attendance_source !== 'timesheet') parts.push('chưa có bảng công')
  return parts.join(' · ')
}

/** Tiến độ bằng lời: "5 việc đến hạn: 2 sớm · 2 đúng hạn · 1 trễ" (+ việc tính theo luật cũ) */
export function progressFigure(detail) {
  if (!detail?.due_total) return 'Không có việc đến hạn'
  const p = detail.progress || {}
  const parts = [
    p.early ? `${p.early} vượt tiến độ` : null,
    p.on_time ? `${p.on_time} đúng số ngày` : null,
    p.late ? `${p.late} chậm` : null,
    p.overdue ? `${p.overdue} quá số ngày chưa xong` : null,
    p.excused ? `${p.excused} chậm khách quan` : null,
  ].filter(Boolean)
  const legacy = detail.due_total - (p.planned || 0)
  if (legacy > 0) parts.push(`${legacy} việc cũ (${p.done || 0} xong)`)
  return `${detail.due_total} việc đến hạn: ${parts.join(' · ')} — ${detail.completion_rate ?? 0}% theo ngày công`
}

/** Tỉ lệ 0–100 → tông màu: ≥ 90 tốt · ≥ 60 bình thường · < 60 thấp */
export const rateTone = (pct) => (pct == null ? 'neutral' : pct >= 90 ? 'good' : pct >= 60 ? 'neutral' : 'low')

/**
 * Bảng điểm từng phần của một người: [{key, label, max, bonus, score, figure, rate}]
 * figure = số liệu thật bằng lời (vd. "23/24 ngày, vắng 1").
 */
export function kpiPartRows(detail) {
  if (!detail) return []
  const p = detail.parts || {}
  const figures = {
    attendance: () => attendanceFigure(detail),
    output: () => `${num(detail.worker_points, 2)}/${num(detail.output_target, 2)} công (chuẩn 1 công × ${num(detail.available_days)} ngày phải có mặt)`,
    lead: () => (detail.lead_points
      ? `${num(detail.lead_points, 2)}/${num(detail.lead_target, 2)} công phụ trách`
      : 'Không phụ trách việc có đội'),
    completion: () => progressFigure(detail),
    ot: () => (detail.ot_hours
      ? [
        `${num(detail.ot_hours, 2)} giờ`,
        detail.ot_urgent_hours ? `(đột xuất ${num(detail.ot_urgent_hours, 2)})` : null,
        `= ${num(detail.ot_weighted, 2)} giờ quy đổi / mốc ${num(detail.ot_target)}`,
        otOverLimitText(detail) ? `· vượt 40 giờ: ${otOverLimitText(detail)}` : null,
      ].filter(Boolean).join(' ')
      : 'Không có giờ OT'),
  }
  const rates = {
    attendance: detail.attendance,
    output: detail.output_rate,
    lead: detail.lead_rate,
    completion: detail.completion_rate,
    ot: detail.ot_rate,
  }
  return KPI_PARTS.map((part) => ({
    ...part,
    score: p[part.key] ?? null,
    figure: figures[part.key](),
    rate: rates[part.key] ?? null,
  }))
}

/** Dòng giải thích ngắn cho tooltip / file xuất */
export const kpiBreakdownLines = (detail) => {
  if (detail?.too_short) {
    return [
      `Kỳ chỉ có ${detail.available_days} ngày công — cần ≥ ${detail.min_days || MIN_KPI_DAYS} ngày để chấm KPI (chọn Tháng này / Tháng trước)`,
      `Công làm ${detail.worker_points}/${detail.output_target} · ${detail.field_days} ngày có việc`,
    ]
  }
  if (!detail || detail.score == null) return ['Kỳ chưa có ngày công khả dụng (chưa diễn ra hoặc nghỉ cả kỳ)']
  const lines = kpiPartRows(detail).map((row) => (
    `${row.label} ${row.bonus ? '+' : ''}${row.score ?? 0}/${row.max} — ${row.figure}`
  ))
  if (detail.raw_score != null && detail.raw_score > detail.score) {
    lines.push(`Tổng ${detail.raw_score} → giới hạn 100`)
  }
  return lines
}

const hasRole = (row, role) => {
  const roles = Array.isArray(row.roles) && row.roles.length ? row.roles : [row.role]
  return roles.includes(role) || row.role === 'both'
}

/** Gom danh sách việc theo loại việc → bảng tóm tắt (dòng cuối = Tổng). */
export function summarizeBySource(items = []) {
  const blank = () => ({ jobs: 0, lead: 0, worker: 0, days: 0, workerPts: 0, leadPts: 0, due: 0, dueDone: 0, done: 0 })
  const by = {}
  const total = blank()
  items.forEach((row) => {
    const acc = by[row.source] || (by[row.source] = blank())
    ;[acc, total].forEach((t) => {
      t.jobs += 1
      if (hasRole(row, 'lead')) t.lead += 1
      if (hasRole(row, 'worker')) t.worker += 1
      t.days += Number(row.worker_days ?? (hasRole(row, 'worker') ? row.work_days : 0)) || 0
      t.workerPts += Number(row.kpi_points_worker) || 0
      t.leadPts += Number(row.kpi_points_lead) || 0
      t.due += Number(row.due_total) || 0
      t.dueDone += Number(row.due_done) || 0
      if (row.status_bucket === 'completed') t.done += 1
    })
  })
  const rows = STAFF_STATS_SOURCES
    .filter(({ value }) => by[value])
    .map(({ value, label }) => ({ key: value, label, ...by[value] }))
  if (rows.length > 1) rows.push({ key: '_total', label: 'Tổng', isTotal: true, ...total })
  return rows
}

