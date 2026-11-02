import { Card, Empty } from 'antd'
import { toneColor } from '../overviewModel'

/**
 * Bảng gọn (lưới CSS, không dùng antd Table cho nhẹ). columns: [{ key, label, render?, tone?(row) , num? }]
 * Ô số = 0 hiện mờ để mắt dừng ở ô có vấn đề.
 */
const BreakdownTable = ({ title, icon, extra, rows = [], columns, loading, empty, onRowClick, rowKey = 'id' }) => {
  const template = columns.map((c) => c.width || (c.num ? '64px' : 'minmax(0, 1fr)')).join(' ')
  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !rows.length}
      title={
        <span className="cov-card-title">
          {icon} {title}
        </span>
      }
      extra={extra}
    >
      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty || 'Chưa có dữ liệu'} />
      ) : (
        <div className="mo-table" role="table">
          <div className="mo-table-row is-head" role="row" style={{ gridTemplateColumns: template }}>
            {columns.map((c) => (
              <span key={c.key} role="columnheader" className={c.num ? 'is-num' : undefined}>
                {c.label}
              </span>
            ))}
          </div>
          {rows.map((row) => (
            <div
              key={row[rowKey]}
              role="row"
              className={`mo-table-row${onRowClick ? ' is-clickable' : ''}`}
              style={{ gridTemplateColumns: template }}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={
                onRowClick
                  ? (e) => {
                      if (e.key === 'Enter') onRowClick(row)
                    }
                  : undefined
              }
            >
              {columns.map((c) => {
                const value = c.render ? c.render(row) : row[c.key]
                const tone = c.tone ? c.tone(row) : null
                const zero = c.num && (value === 0 || value === '0')
                return (
                  <span
                    key={c.key}
                    role="cell"
                    className={[c.num && 'is-num', zero && 'is-zero'].filter(Boolean).join(' ') || undefined}
                    style={tone && !zero ? { color: toneColor(tone), fontWeight: 600 } : undefined}
                  >
                    {value ?? '—'}
                  </span>
                )
              })}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

export default BreakdownTable
