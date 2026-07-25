import {
  CalendarOutlined,
  EnvironmentOutlined,
  FieldTimeOutlined,
  TeamOutlined,
  ToolOutlined,
} from '@ant-design/icons'

const KPI_ITEMS = [
  { key: 'totalSchedules', label: 'Tổng lịch', color: '#1677ff', icon: CalendarOutlined },
  { key: 'totalEmployees', label: 'Nhân viên', color: '#237804', icon: TeamOutlined },
  { key: 'totalBuildings', label: 'Công trình', color: '#13c2c2', icon: EnvironmentOutlined },
  { key: 'totalSystems', label: 'Hệ thống', color: '#722ed1', icon: ToolOutlined },
  { key: 'totalOvertime', label: 'Ngoài giờ', color: '#eb2f96', icon: FieldTimeOutlined },
]

/**
 * Compact KPI strip for Lịch công tác — mirrors Tổng quan nhân sự stat cards.
 */
function ScheduleKpiRow({ stats = {}, isMobile = false }) {
  return (
    <div className={`ws-kpi-row${isMobile ? ' is-mobile' : ''}`}>
      {KPI_ITEMS.map(({ key, label, color, icon: Icon }) => (
        <div
          key={key}
          className="ws-kpi-card"
          style={{
            borderTopColor: color,
            background: `linear-gradient(135deg, ${color}12 0%, #fff 100%)`,
          }}
        >
          <div className="ws-kpi-meta">
            <span className="ws-kpi-label">{label}</span>
            <span className="ws-kpi-value" style={{ color }}>
              {stats[key] ?? 0}
            </span>
          </div>
          <span className="ws-kpi-icon" style={{ color, background: `${color}18` }}>
            <Icon />
          </span>
        </div>
      ))}
    </div>
  )
}

export default ScheduleKpiRow
