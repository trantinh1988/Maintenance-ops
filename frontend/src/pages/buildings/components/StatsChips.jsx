/**
 * Compact KPI chips matching BuildingsPage StatsSummary visual language.
 * Presentation only — pass precomputed items.
 */
const StatsChips = ({ items = [], 'aria-label': ariaLabel = 'Thống kê' }) => {
  if (!items.length) return null

  return (
    <div className="buildings-stats-inline" aria-label={ariaLabel}>
      {items.map((stat) => (
        <div
          key={stat.key || stat.label}
          className={`buildings-stats-chip${stat.wide ? ' buildings-stats-chip--wide' : ''}`}
          style={{ '--stat-color': stat.color || '#1677ff' }}
          title={stat.title || `${stat.label}: ${stat.value}${stat.suffix || ''}`}
        >
          {stat.icon != null && (
            <span className="buildings-stats-chip__icon">{stat.icon}</span>
          )}
          <span className="buildings-stats-chip__value">
            {stat.value}
            {stat.suffix != null && stat.suffix !== '' ? (
              <span className="buildings-stats-chip__suffix">{stat.suffix}</span>
            ) : null}
          </span>
          <span className="buildings-stats-chip__label">{stat.label}</span>
        </div>
      ))}
    </div>
  )
}

export default StatsChips
