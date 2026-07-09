const DispatchStatusBar = ({ items = [] }) => {
  const normalizedItems = (Array.isArray(items) ? items : []).filter((item) => item && item.key)

  if (normalizedItems.length === 0) return null

  return (
    <div className="dispatch-status-grid fade-in">
      {normalizedItems.map((item) => (
        <div
          key={item.key}
          className="dispatch-status-card"
          style={{
            background: item.bg || '#fafafa',
            borderColor: item.borderColor || '#d9d9d9',
          }}
        >
          <div className="dispatch-status-label">{item.label}</div>
          <div className="dispatch-status-value" style={{ color: item.color || '#262626' }}>
            {item.value ?? 0}
          </div>
        </div>
      ))}
    </div>
  )
}

export default DispatchStatusBar
