import { Button } from 'antd'
import { ArrowLeftOutlined } from '@ant-design/icons'

/**
 * Flat toolbar for building drill-down pages (dashboard / system details).
 * Presentation only — callers own back/navigation handlers.
 */
const DrilldownToolbar = ({
  backLabel = 'Quay lại',
  onBack,
  title,
  subtitle,
  breadcrumb = [],
  actions,
}) => (
  <div className="buildings-page__toolbar buildings-drilldown__toolbar">
    <div className="buildings-drilldown__heading">
      {onBack && (
        <Button
          type="default"
          size="small"
          icon={<ArrowLeftOutlined />}
          onClick={onBack}
          className="buildings-drilldown__back"
        >
          {backLabel}
        </Button>
      )}
      {breadcrumb.length > 0 && (
        <nav className="buildings-drilldown__breadcrumb" aria-label="Đường dẫn">
          {breadcrumb.map((crumb, index) => {
            const isLast = index === breadcrumb.length - 1
            return (
              <span key={`${crumb.label}-${index}`} className="buildings-drilldown__crumb">
                {index > 0 && <span className="buildings-drilldown__crumb-sep">›</span>}
                {crumb.onClick && !isLast ? (
                  <button
                    type="button"
                    className="buildings-drilldown__crumb-link"
                    onClick={crumb.onClick}
                  >
                    {crumb.label}
                  </button>
                ) : (
                  <span className={isLast ? 'buildings-drilldown__crumb-current' : undefined}>
                    {crumb.label}
                  </span>
                )}
              </span>
            )
          })}
        </nav>
      )}
      {title && <h1 className="buildings-drilldown__title">{title}</h1>}
      {subtitle && <p className="buildings-drilldown__subtitle">{subtitle}</p>}
    </div>
    {actions && <div className="buildings-drilldown__actions">{actions}</div>}
  </div>
)

export default DrilldownToolbar
