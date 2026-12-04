import { Skeleton } from 'antd'
import { TONE } from '../../theme'
import HintIcon from '../ui/HintIcon'
import './workQueuePage.css'

/**
 * Thẻ KPI bấm để lọc (trang tự xử lý `onSelect`, bấm lại thẻ đang chọn để bỏ lọc).
 *   items: [{ key, label, value, suffix?, tone?, hint? }] — tone tô màu con số (neutral = màu chữ thường), suffix = đơn vị
 * Mobile (< 768px) xếp 2 cột. Mô tả (`hint`) ẩn sau dấu «?» cạnh tên thẻ.
 */
const toneColor = (tone) => (tone && tone !== 'neutral' && TONE[tone] ? TONE[tone].color : 'var(--app-text)')

const KpiFilterCards = ({ items = [], activeKey = null, onSelect, loading = false, label = 'Cần xử lý' }) => {
  return (
  <section className="wqp-kpis" aria-label={label}>
    {items.map((item) => {
      const active = activeKey != null && activeKey === item.key
      return (
        <button
          key={item.key}
          type="button"
          className={`wqp-kpi${active ? ' is-active' : ''}`}
          aria-pressed={active}
          onClick={() => onSelect?.(item.key)}
        >
          <span className="wqp-kpi-label">
            {item.label}
            {item.hint ? <HintIcon text={item.hint} title={typeof item.label === 'string' ? item.label : undefined} /> : null}
          </span>
          {loading ? (
            <Skeleton.Button active size="small" style={{ width: 48, height: 30 }} />
          ) : (
            <span className="wqp-kpi-value" style={{ color: toneColor(item.tone) }}>
              {item.value ?? 0}
              {item.suffix && <span className="wqp-kpi-suffix">{item.suffix}</span>}
            </span>
          )}
        </button>
      )
    })}
  </section>
  )
}

export default KpiFilterCards
