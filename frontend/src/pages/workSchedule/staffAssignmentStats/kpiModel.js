/**
 * Trình bày KPI 0–100 của tab Thống kê KPI. Công thức ở backend (services/staff_kpi.py) —
 * giữ các con số dưới đây khớp với file đó.
 */
export const KPI_PARTS = [
  {
    key: 'utilization',
    label: 'Ngày công',
    max: 30,
    explain: 'Ngày có việc (cột Ngày PC) ÷ ngày công khả dụng (Thứ 2 – Thứ 7 đã qua, trừ ngày lễ và ngày nghỉ phép). Mỗi ngày tối đa 1, ca sáng/chiều 0,5.',
  },
  {
    key: 'output',
    label: 'Khối lượng thực hiện',
    max: 40,
    explain: 'Công TH ÷ chuẩn 1 công mỗi ngày công khả dụng. Công TH = Σ việc có thực hiện: số ngày làm (tối thiểu 1 ca = 0,5) × hệ số loại việc.',
  },
  {
    key: 'lead',
    label: 'Trách nhiệm phụ trách',
    max: 10,
    explain: 'Công PT ÷ chuẩn 0,5 công mỗi ngày công khả dụng. Công PT = Σ việc phụ trách có người khác cùng làm: số ngày × hệ số phụ trách × 50%. Vừa phụ trách vừa làm một mình không có công PT. Người chỉ thực hiện tối đa 90 điểm (vẫn loại A).',
  },
  {
    key: 'completion',
    label: 'Hoàn thành việc đến hạn',
    max: 20,
    explain: 'Từng phiếu / Công việc có hạn trong kỳ (tới hôm nay) đã hoàn thành chưa. Dự án tính từng Công việc theo hạn của Công việc — việc dài chưa tới hạn không bị trừ. Tỉ lệ có trọng số theo ngày công. Không có việc đến hạn thì đủ điểm.',
  },
]

// Khớp backend services/staff_kpi.py — hệ số cho MỘT NGÀY CÔNG; việc ngắn tính tối thiểu 1 ca (0,5)
export const WORKER_WEIGHTS = [
  ['Sự cố', 1.3], ['Sửa chữa', 1.15], ['Dự án', 1.1], ['Hạng mục nhỏ', 1.0], ['Bảo trì', 0.9],
]
export const LEAD_WEIGHTS = [
  ['Dự án', 2.0], ['Hạng mục nhỏ', 1.5], ['Bảo trì', 1.0], ['Sửa chữa', 0.8], ['Sự cố', 0.8],
]

export const GRADE_TONE = { A: 'success', B: 'info', C: 'warning', D: 'danger' }
export const GRADE_LABEL = { A: 'Xuất sắc (≥ 85)', B: 'Tốt (70–84)', C: 'Đạt (50–69)', D: 'Cần cải thiện (< 50)' }

export const MIN_KPI_DAYS = 5

export const fmtKpi = (score) => (score == null ? '—' : Number(score).toFixed(1))

/** Dòng giải thích ngắn cho tooltip / file xuất */
export const kpiBreakdownLines = (detail) => {
  if (detail?.too_short) {
    return [
      `Kỳ chỉ có ${detail.available_days} ngày công — cần ≥ ${detail.min_days || MIN_KPI_DAYS} ngày để chấm KPI (chọn Tháng này / Tháng trước)`,
      `Công quy đổi ${detail.output_points}/${detail.output_target} · ${detail.field_days} ngày có việc`,
    ]
  }
  if (!detail || detail.score == null) return ['Kỳ chưa có ngày công khả dụng (chưa diễn ra hoặc nghỉ cả kỳ)']
  const p = detail.parts || {}
  return [
    `Ngày công ${p.utilization}/30 — ${detail.field_days}/${detail.available_days} ngày (${detail.utilization}%)${detail.leave_days ? `, đã trừ ${detail.leave_days} ngày phép` : ''}`,
    `Khối lượng thực hiện ${p.output}/40 — ${detail.worker_points}/${detail.output_target} công TH (${detail.output_rate ?? 0}% chuẩn)`,
    `Trách nhiệm phụ trách ${p.lead}/10 — ${detail.lead_points}/${detail.lead_target} công PT${detail.lead_points ? ` (${detail.lead_rate ?? 0}% chuẩn)` : ' (không phụ trách việc có đội)'}`,
    detail.due_total
      ? `Hoàn thành ${p.completion}/20 — ${detail.due_done}/${detail.due_total} phiếu đến hạn đã xong (${detail.completion_rate}% theo ngày công)`
      : 'Hoàn thành 20/20 — không có việc đến hạn trong kỳ',
  ]
}
