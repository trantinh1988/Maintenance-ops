/**
 * Tooltip header cột bảng WBS — dùng chung UI.
 * Chi tiết đầy đủ: docs/HUONG_DAN_BANG_TIEN_DO.docx
 */

export const WBS_COLUMN_TOOLTIPS = {
  name: 'Cây WBS: Dự án → Giai đoạn → Hạng mục → Công việc. Số thứ tự (I., 1., 1.1, …) tự sinh theo cấu trúc. Công việc con chỉ thêm khi bật «Chỉ số nâng cao».',

  staffing:
    'Số người / ngày theo lưới Phân công (chỉ dòng công việc). Một số = mỗi ngày như nhau; 2–4 = thay đổi theo ngày. Số trên thanh Gantt = số người từng ngày. Bấm để mở tab Phân công.',

  startDate:
    'Ngày bắt đầu. Công việc: chỉnh trực tiếp (hoặc kéo thanh Gantt). Cấp trên thường lấy sớm nhất từ cấp dưới khi lịch tự động.',

  finishDate:
    'Ngày kết thúc / hạn hoàn thành. Không được nhỏ hơn ngày bắt đầu. Cấp trên thường lấy muộn nhất từ cấp dưới khi lịch tự động.',

  durationDays:
    'Số ngày lịch (bao gồm cả ngày bắt đầu và kết thúc). Ví dụ 01/08 → 03/08 = 3 ngày. Tự tính từ Bắt đầu / Kết thúc.',

  progressPercent:
    'Đã xong — hoàn thành thực tế.\n• Công việc: nhập 0–100%.\n• Hạng mục / Giai đoạn / Dự án: tổng hợp từ cấp dưới theo trọng số. Trọng số công việc tự tính theo nỗ lực KH (khi mọi việc đều có), không thì theo số ngày; có thể khóa tay.\nMàu: xanh lá = xong · cam = chậm hơn kế hoạch tới hôm nay > 5 điểm · đỏ = quá hạn kết thúc · mờ = 0%. Rê chuột xem kế hoạch tới hôm nay. Dòng in đậm (cấp trên) = tổng hợp, không sửa trực tiếp.',

  plannedProgress:
    'Theo lịch — % nên hoàn thành đến hôm nay theo thời gian.\nCông thức công việc: làm tròn(ngày đã qua ÷ tổng số ngày × 100).\n• Chưa tới ngày bắt đầu → 0%\n• Đã tới/qua ngày kết thúc → 100%\nCấp trên: cùng trọng số với cột «Đã xong», nên «Lệch» so đúng hai số cùng gốc.\nChỉ hiện khi bật «Chỉ số nâng cao» (trong cột «So với lịch»).',

  scheduleVariance:
    'So với lịch — Đã xong so với tiến độ theo lịch đến hôm nay (chỉ số kỹ thuật).\n• Đúng lịch: lệch trong khoảng ±5 điểm\n• Chậm X điểm: thực tế thấp hơn theo lịch X điểm phần trăm\n• Vượt X điểm: thực tế cao hơn theo lịch X điểm phần trăm\nTooltip ô có «Theo lịch» (đến hôm nay).',

  criticalPath:
    'Đường găng — công việc then chốt của dự án (chỉ số kỹ thuật).\n• Có: trì hoãn sẽ kéo dài ngày kết thúc dự án (float ≤ 0)\n• Còn N ngày: còn dư địa N ngày trước khi ảnh hưởng cả dự án\n• —: không áp dụng (giai đoạn / hạng mục)',

  variancePercent:
    'Δ = Đã xong − Theo lịch (chỉ số kỹ thuật).\n• Dương (+): vượt lịch\n• Âm (−): chậm hơn lịch\n• 0: đúng lịch\nNgưỡng «Đúng lịch» ở cột So với lịch: ±5 điểm.',

  spi:
    'CTP (chỉ số tiến độ lịch) = Đã xong ÷ Theo lịch (chỉ số kỹ thuật).\n• < 1: chậm\n• = 1: đúng lịch\n• > 1: vượt lịch\nKhông tính (—) khi Theo lịch = 0.',

  totalFloat:
    'FT — Float tổng (ngày, chỉ số kỹ thuật).\nSố ngày có thể trì hoãn mà không làm trễ ngày kết thúc dự án.\nFT = LS − ES. FT ≤ 0 → đường găng. Chỉ cấp công việc.',

  freeFloat:
    'FTD — Float tự do (ngày, chỉ số kỹ thuật).\nSố ngày có thể trì hoãn mà không làm trễ công việc kế tiếp.\nFTD ≤ FT. Chỉ cấp công việc.',

  remainingDays:
    'Số ngày lịch còn lại đến hạn (tổng ngày − ngày đã qua). Hiển thị «Quá hạn» nếu đã qua ngày kết thúc mà chưa hoàn thành 100%. Khi Đã xong = 100% → 0.',

  status:
    'Trạng thái công việc / giai đoạn. Công việc theo % Đã xong (0% = Chưa bắt đầu, 100% = Hoàn thành; có người làm ở hiện trường = Đang thực hiện). Cấp trên suy ra từ cấp dưới. Màu: xanh lá = xong · xanh = đang làm · đỏ = quá hạn · cam = tạm dừng.',
}
