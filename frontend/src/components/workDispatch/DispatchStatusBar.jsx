const DispatchStatusBar = ({ items = [], activeKey = null, onItemClick }) => {
  const normalizedItems = (Array.isArray(items) ? items : []).filter((item) => item && item.key)
  const clickable = typeof onItemClick === 'function'

  if (normalizedItems.length === 0) return null

  return (
    <div className="dispatch-status-grid fade-in">
      {normalizedItems.map((item) => {
        const isActive = activeKey != null && activeKey === item.key
        const className = [
          'dispatch-status-card',
          clickable ? 'dispatch-status-card-clickable' : '',
          isActive ? 'is-active' : '',
        ]
          .filter(Boolean)
          .join(' ')

        return (
          <div
            key={item.key}
            role={clickable ? 'button' : undefined}
            tabIndex={clickable ? 0 : undefined}
            className={className}
            style={{
              background: item.bg || 'var(--app-fill-quaternary)',
              borderColor: isActive ? item.color || '#1677ff' : item.borderColor || 'var(--c-bg-d9d9d9)',
              boxShadow: isActive ? `0 0 0 1px ${item.color || '#1677ff'}` : undefined,
            }}
            onClick={clickable ? () => onItemClick(item.key) : undefined}
            onKeyDown={
              clickable
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onItemClick(item.key)
                    }
                  }
                : undefined
            }
          >
            <div className="dispatch-status-label">{item.label}</div>
            <div className="dispatch-status-value" style={{ color: item.color || 'var(--c-tx-262626)' }}>
              {item.value ?? 0}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default DispatchStatusBar
