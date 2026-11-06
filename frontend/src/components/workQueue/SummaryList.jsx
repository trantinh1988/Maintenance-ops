import { TONE } from '../../theme'
import './workQueuePage.css'

/**
 * Dòng số liệu phụ dưới thẻ KPI (vd. "Năm 2026: 185 phát sinh · 180 hoàn thành · Lặp lại 90 ngày →").
 *   items: [{ key, label (node), tone?, chip?, static? }] — chip = nút nhấn dạng nhãn màu
 * Có `onSelect` thì mỗi mục là một nút lọc (cùng khóa với thẻ KPI); `static` = chỉ hiển thị.
 */
const SummaryList = ({ items = [], activeKey = null, onSelect }) => (
  <div className="wqp-summary">
    {items.map((item) => {
      const t = TONE[item.tone] || TONE.neutral
      const active = activeKey != null && activeKey === item.key
      const style = item.chip
        ? { color: t.color, background: t.bg }
        : { '--wqp-sum-tone': item.tone ? t.color : 'var(--app-text)' }
      const className = `${item.chip ? 'wqp-sum-chip' : 'wqp-sum-item'}${active ? ' is-active' : ''}`
      if (!onSelect || item.static) return <span key={item.key} className={className} style={style}>{item.label}</span>
      return (
        <button
          key={item.key}
          type="button"
          className={className}
          style={style}
          aria-pressed={active}
          onClick={() => onSelect(item.key)}
        >
          {item.label}
        </button>
      )
    })}
  </div>
)

export default SummaryList
