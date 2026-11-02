import './workQueuePage.css'

/**
 * Thanh tiến độ theo bước — chỉ hiển thị. Trang tự tính `current` (0 … steps.length − 1)
 * bằng hàm thuần từ trạng thái phiếu; bước cuối = đã xong cả quy trình (mọi đoạn xanh lá).
 *   showLabels: hiện tên bước dưới thanh; ngược lại hiện `caption` (vd. "Bước 2/4 · Chờ thực hiện")
 */
const StepProgress = ({ steps = [], current = 0, caption, showLabels = false }) => {
  const last = steps.length - 1
  return (
    <div className="wqp-steps">
      <div className="wqp-steps-bar" role="img" aria-label={caption || `Bước ${current + 1}/${steps.length}`}>
        {steps.map((s, i) => {
          const cls = i < current || current === last ? ' is-done' : i === current ? ' is-current' : ''
          return <span key={s} className={`wqp-step${cls}`} />
        })}
      </div>
      {showLabels ? (
        <div className="wqp-steps-labels" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
          {steps.map((s) => <span key={s}>{s}</span>)}
        </div>
      ) : caption && <div className="wqp-muted wqp-steps-caption">{caption}</div>}
    </div>
  )
}

export default StepProgress
