import { Tooltip } from 'antd'
import WorkProgressLine from './WorkProgressLine'
import { CONSTRUCTION_STEPS } from '../../../utils/constructionWorkDisplayUtils'

/**
 * Ô «Tiến độ» gọn của danh sách Hạng mục nhỏ (bảng + mobile; chủ app chốt 2026-12-09):
 * mỗi dòng tối đa MỘT thanh.
 * - Lên lịch / Có người làm: chỉ nhãn chữ, không thanh.
 * - Đang thi công: thanh % do người phụ trách cập nhật (vạch KH, cam khi chậm);
 *   chưa ai nhập % → «Chưa cập nhật %».
 * - Hoàn thành: nhãn xanh lá. Đã hủy: xử lý ở nơi gọi (step < 0).
 * Thanh 4 bước (`StepProgress`) chỉ còn ở Xem chi tiết và đầu form Thêm / Sửa.
 */
export default function WorkProgressCell({ step, progress, tooltip }) {
  const text = CONSTRUCTION_STEPS[step] || ''
  const tone = step === 2 ? 'is-active' : step === 3 ? 'is-done' : 'is-wait'
  // Tooltip thời gian thi công chỉ gắn vào nhãn (thanh % có tooltip riêng)
  const label = (
    <Tooltip title={tooltip || null}>
      <span className={`cw-progress-cell__label ${tone}`}>{text}</span>
    </Tooltip>
  )
  if (step !== 2) return <div className="cw-progress-cell">{label}</div>
  return (
    <div className="cw-progress-cell">
      {label}
      {progress && progress.percent != null ? (
        <WorkProgressLine progress={progress} />
      ) : (
        <span className="cw-progress-cell__empty">Chưa cập nhật %</span>
      )}
    </div>
  )
}
