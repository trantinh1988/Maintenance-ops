import { CONSTRUCTION_STATUS_STATS } from '../../../utils/constructionWorkDisplayUtils'
import DispatchStatusBar from '../../../components/workDispatch/DispatchStatusBar'

const ConstructionWorkStatsBar = ({
  statusCounts = {},
  activeStatus = null,
  onStatusClick,
  isMobile = false,
}) => {
  const items = CONSTRUCTION_STATUS_STATS.map(({ key, label, color, bg }) => ({
    key,
    label,
    color,
    bg,
    borderColor: `${color}33`,
    value: statusCounts[key] || 0,
  }))

  if (isMobile) {
    const total = items.reduce((sum, item) => sum + (Number(item.value) || 0), 0)
    return (
      <div className="cw-compact-stats">
        <span className="cw-compact-stats__total">{total} CT</span>
        {items.map((item) => {
          const active = activeStatus != null && activeStatus === item.key
          return (
            <button
              key={item.key}
              type="button"
              className={`cw-compact-stats__chip${active ? ' is-active' : ''}`}
              style={{
                color: item.color,
                borderColor: active ? item.color : '#e2e8f0',
                background: active ? item.bg : '#fff',
              }}
              onClick={() => onStatusClick?.(item.key)}
            >
              <strong>{item.value}</strong>
              <span>{item.label}</span>
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <DispatchStatusBar
      items={items}
      activeKey={activeStatus}
      onItemClick={onStatusClick}
    />
  )
}

export default ConstructionWorkStatsBar
