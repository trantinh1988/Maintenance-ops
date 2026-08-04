/**
 * Tooltip header cột bảng WBS — dùng chung UI.
 * Chi tiết đầy đủ: docs/HUONG_DAN_BANG_TIEN_DO.docx
 */

export const WBS_COLUMN_TOOLTIPS = {
  name: 'Cây WBS: Dự án → Giai đoạn → Hạng mục → Công việc / công việc con. Số thứ tự (1, 1.1, …) tự sinh theo cấu trúc.',

  staffing:
    'Số nhân sự/ngày theo lịch phân công. Một số = cố định; min–max = thay đổi theo ngày. Bấm để mở tab Phân công.',

  startDate:
    'Ngày bắt đầu. Công việc: chỉnh trực tiếp (hoặc kéo thanh Gantt). Cấp trên thường lấy sớm nhất từ cấp dưới khi lịch tự động.',

  finishDate:
    'Ngày kết thúc / hạn hoàn thành. Không được nhỏ hơn ngày bắt đầu. Cấp trên thường lấy muộn nhất từ cấp dưới khi lịch tự động.',

  durationDays:
    'Số ngày lịch (bao gồm cả ngày bắt đầu và kết thúc). Ví dụ 01/08 → 03/08 = 3 ngày. Tự tính từ Bắt đầu / Kết thúc.',

  progressPercent:
    '% hoàn thành thực tế (% HT).\n• Công việc: nhập 0–100%.\n• Hạng mục / Giai đoạn / Dự án: tổng hợp có trọng số từ cấp dưới (trọng số thủ công → nỗ lực KH → số ngày → trung bình).\nDấu ↑ = giá trị tổng hợp, không sửa trực tiếp.',

  plannedProgress:
    '% kế hoạch theo thời gian (% KH).\nCông thức công việc: làm tròn(ngày đã qua ÷ tổng số ngày × 100), tính đến hôm nay (gồm ngày bắt đầu).\n• Chưa tới ngày bắt đầu → 0%\n• Đã tới/qua ngày kết thúc → 100%\nCấp trên: trung bình có trọng số theo số ngày của cấp dưới.',

  scheduleVariance:
    'Lệch so với kế hoạch (= % HT − % KH), viết bằng lời.\n• Đúng KH: lệch trong khoảng ±5%\n• Chậm X%: thực tế thấp hơn kế hoạch X điểm %\n• Vượt X%: thực tế cao hơn kế hoạch X điểm %\nBật «Chỉ số kỹ thuật» để xem số Δ gốc.',

  criticalPath:
    'Đường găng — công việc then chốt của dự án.\n• Có: trì hoãn sẽ kéo dài ngày kết thúc dự án (float ≤ 0)\n• Còn N ngày: còn dư địa N ngày trước khi ảnh hưởng cả dự án\n• —: không áp dụng (giai đoạn / hạng mục)\nBật «Chỉ số kỹ thuật» để xem FT / FTD chi tiết.',

  variancePercent:
    'Δ = % HT − % KH (chỉ số kỹ thuật).\n• Dương (+): vượt kế hoạch\n• Âm (−): chậm hơn kế hoạch\n• 0: đúng kế hoạch\nNgưỡng «Đúng KH» ở chế độ đơn giản: ±5%.',

  spi:
    'CTP (chỉ số tiến độ lịch) = % HT ÷ % KH (chỉ số kỹ thuật).\n• < 1: chậm\n• = 1: đúng kế hoạch\n• > 1: vượt kế hoạch\nKhông tính (—) khi % KH = 0.',

  totalFloat:
    'FT — Float tổng (ngày, chỉ số kỹ thuật).\nSố ngày có thể trì hoãn mà không làm trễ ngày kết thúc dự án.\nFT = LS − ES. FT ≤ 0 → đường găng. Chỉ cấp công việc.',

  freeFloat:
    'FTD — Float tự do (ngày, chỉ số kỹ thuật).\nSố ngày có thể trì hoãn mà không làm trễ công việc kế tiếp.\nFTD ≤ FT. Chỉ cấp công việc.',

  remainingDays:
    'Số ngày lịch còn lại đến hạn (tổng ngày − ngày đã qua). Hiển thị «Quá hạn» nếu đã qua ngày kết thúc mà chưa hoàn thành 100%. Khi % HT = 100% → 0.',

  status:
    'Trạng thái công việc / giai đoạn. Có thể gắn với % HT (ví dụ hoàn thành → 100%). Cấp tổng hợp suy ra từ tiến độ cấp dưới.',
}
