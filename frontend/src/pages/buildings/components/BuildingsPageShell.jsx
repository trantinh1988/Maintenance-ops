import { Card } from 'antd'

/**
 * Shared page chrome for buildings list + drill-down dashboards.
 * Matches BuildingsPage bleed / glass card layout.
 * `extra` renders outside the glass card (drawers, modals, etc.).
 */
const BuildingsPageShell = ({ children, className = '', extra = null }) => (
  <div className={`buildings-page ${className}`.trim()}>
    <div className="buildings-page__inner">
      <Card className="fade-in glass buildings-page__card">
        {children}
      </Card>
    </div>
    {extra}
  </div>
)

export default BuildingsPageShell
