import { Empty } from 'antd'

/**
 * Compact clickable stats strip by system type.
 * Presentation only — onChipClick receives system type name (same as old card click).
 */
const EquipmentStatsStrip = ({ items = [], onChipClick, emptyDescription = 'Chưa có thiết bị nào' }) => {
  if (!items.length) {
    return (
      <div className="equipment-stats-strip equipment-stats-strip--empty">
        <Empty description={emptyDescription} image={Empty.PRESENTED_IMAGE_SIMPLE} />
      </div>
    )
  }

  return (
    <div className="equipment-stats-strip" aria-label="Thống kê theo hệ thống">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className="equipment-stats-chip"
          style={{ '--stat-color': item.color || '#1677ff' }}
          title={`${item.label}: ${item.total} thiết bị`}
          onClick={() => onChipClick?.(item.label)}
        >
          <span className="equipment-stats-chip__total">{item.total}</span>
          <span className="equipment-stats-chip__label">{item.label}</span>
          {(item.active != null || item.error != null) && (
            <span className="equipment-stats-chip__meta">
              {item.active != null && <span className="is-active">{item.active} HĐ</span>}
              {item.error != null && item.error > 0 && (
                <span className="is-error">{item.error} lỗi</span>
              )}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}

export default EquipmentStatsStrip
