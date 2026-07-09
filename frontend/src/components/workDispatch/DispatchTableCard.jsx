import { Card } from 'antd'

const DispatchTableCard = ({
  title,
  subtitle,
  summaryItems = [],
  toolbarRight,
  children,
}) => {
  const normalizedItems = (Array.isArray(summaryItems) ? summaryItems : []).filter((item) => item && item.label)

  return (
    <Card className="dispatch-table-shell fade-in glass" style={{ borderRadius: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}>
      <div className="dispatch-table-toolbar">
        <div className="dispatch-table-heading">
          <h3 className="dispatch-table-title">{title}</h3>
          {subtitle ? <p className="dispatch-table-subtitle">{subtitle}</p> : null}
        </div>
        {toolbarRight ? <div className="dispatch-table-toolbar-right">{toolbarRight}</div> : null}
      </div>

      {normalizedItems.length > 0 ? (
        <div className="dispatch-table-sticky-summary">
          {normalizedItems.map((item) => (
            <div key={item.key || item.label} className="dispatch-table-summary-chip">
              <span className="dispatch-table-summary-label">{item.label}</span>
              <span className="dispatch-table-summary-value">{item.value ?? 0}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="dispatch-table-content">{children}</div>
    </Card>
  )
}

export default DispatchTableCard
