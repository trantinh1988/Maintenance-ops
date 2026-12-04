import { Skeleton } from 'antd'
import { TONE } from '../../theme'
import HintIcon from './HintIcon'

/**
 * Một thẻ số liệu (KPI). Dùng riêng khi trang tự xếp lưới; thường dùng <StatCards>.
 *   tone: neutral | info | success | warning | danger | accent (src/theme TONE) — màu theo ý nghĩa
 *   color: mã màu riêng (chỉ cho màu phân loại, vd. NODE_TYPE_COLOR) — ưu tiên hơn tone
 *   onClick: thẻ thành bộ lọc nhanh; active: đang lọc theo thẻ này
 */
export const StatCard = ({ label, value, tone, color, icon, hint, suffix, loading = false, onClick, active = false }) => {
  const t = TONE[tone] || TONE.neutral
  const toneColor = color || t.color
  const toneBg = color ? `color-mix(in srgb, ${color} 10%, var(--app-surface))` : t.bg
  const clickable = typeof onClick === 'function'
  // Dòng mô tả ẩn sau dấu «?» cạnh tên thẻ (bấm / rê để xem) — cả máy tính lẫn điện thoại
  const hintAsIcon = Boolean(hint)
  const classes = ['ui-stat-card', clickable && 'is-clickable', active && 'is-active'].filter(Boolean).join(' ')
  return (
    <div
      className={classes}
      style={{ '--tone': toneColor, '--tone-bg': toneBg }}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      aria-pressed={clickable ? active : undefined}
      onClick={onClick}
      onKeyDown={
        clickable
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onClick()
              }
            }
          : undefined
      }
    >
      {icon && <span className="ui-stat-card-icon">{icon}</span>}
      <div className="ui-stat-card-body">
        {hintAsIcon ? (
          <div className="ui-stat-card-label has-hint">
            <span>{label}</span>
            <HintIcon text={hint} title={typeof label === 'string' ? label : undefined} />
          </div>
        ) : (
          <div className="ui-stat-card-label">{label}</div>
        )}
        {loading ? (
          <Skeleton.Button active size="small" style={{ width: 48, height: 22 }} />
        ) : (
          <div className="ui-stat-card-value">
            {value ?? 0}
            {suffix && <span className="ui-stat-card-suffix">{suffix}</span>}
          </div>
        )}
        {hint && !hintAsIcon && <div className="ui-stat-card-hint">{hint}</div>}
      </div>
    </div>
  )
}

/**
 * Hàng thẻ số liệu (KPI). Có `onItemClick` thì thẻ thành bộ lọc nhanh:
 * bấm để lọc danh sách, bấm lại thẻ đang chọn để bỏ lọc (trang tự xử lý).
 *
 * items: [{ key, label, value, tone?, color?, icon?, hint?, suffix? }]
 * Điện thoại + hơn 4 thẻ: một dải cuộn ngang (`is-many`) thay vì nhiều hàng.
 */
const StatCards = ({ items = [], activeKey = null, onItemClick, loading = false, className = '' }) => {
  const list = (Array.isArray(items) ? items : []).filter((item) => item && item.key)
  if (list.length === 0) return null
  const clickable = typeof onItemClick === 'function'

  return (
    <div className={`ui-stat-cards${list.length > 4 ? ' is-many' : ''} ${className}`.trim()}>
      {list.map(({ key, ...item }) => (
        <StatCard
          key={key}
          {...item}
          loading={loading}
          active={activeKey != null && activeKey === key}
          onClick={clickable ? () => onItemClick(key) : undefined}
        />
      ))}
    </div>
  )
}

export default StatCards
