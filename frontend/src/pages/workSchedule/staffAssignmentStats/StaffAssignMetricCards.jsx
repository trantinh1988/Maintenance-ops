import {
  CalendarOutlined,
  CrownOutlined,
  EnvironmentOutlined,
  RiseOutlined,
  TeamOutlined,
} from '@ant-design/icons'

const METRIC_ITEMS = [
  {
    key: 'total_assignments',
    label: 'Tổng lượt công việc',
    color: '#1677ff',
    icon: CalendarOutlined,
    clickable: false,
  },
  {
    key: 'lead_count',
    label: 'Người phụ trách',
    color: '#d48806',
    icon: CrownOutlined,
    clickable: true,
    role: 'lead',
  },
  {
    key: 'worker_count',
    label: 'Nhân sự thực hiện',
    color: '#237804',
    icon: TeamOutlined,
    clickable: true,
    role: 'worker',
  },
  {
    key: 'distinct_sites',
    label: 'Site / Công trình',
    color: '#13c2c2',
    icon: EnvironmentOutlined,
    clickable: false,
  },
  {
    key: 'total_kpi',
    label: 'Tổng điểm KPI',
    color: '#2f54eb',
    icon: RiseOutlined,
    clickable: false,
    format: 'kpi',
  },
]

export default function StaffAssignMetricCards({
  metrics = {},
  loading = false,
  onMetricClick,
  isMobile = false,
}) {
  return (
    <div className={`ws-kpi-row sas-metric-row${isMobile ? ' is-mobile' : ''}`}>
      {METRIC_ITEMS.map(({ key, label, color, icon: Icon, clickable, role, format }) => {
        const clickableCard = clickable && typeof onMetricClick === 'function'
        const raw = metrics[key] ?? 0
        const display = format === 'kpi' ? Number(raw || 0).toFixed(2) : raw
        return (
          <div
            key={key}
            className={`ws-kpi-card${clickableCard ? ' sas-metric-clickable' : ''}`}
            role={clickableCard ? 'button' : undefined}
            tabIndex={clickableCard ? 0 : undefined}
            onClick={clickableCard ? () => onMetricClick(role) : undefined}
            onKeyDown={
              clickableCard
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onMetricClick(role)
                    }
                  }
                : undefined
            }
            style={{
              borderTopColor: color,
              background: `linear-gradient(135deg, ${color}12 0%, #fff 100%)`,
              opacity: loading ? 0.65 : 1,
              cursor: clickableCard ? 'pointer' : 'default',
            }}
          >
            <div className="ws-kpi-meta">
              <span className="ws-kpi-label">{label}</span>
              <span className="ws-kpi-value" style={{ color }}>
                {display}
              </span>
            </div>
            <span className="ws-kpi-icon" style={{ color, background: `${color}18` }}>
              <Icon />
            </span>
          </div>
        )
      })}
    </div>
  )
}
