import {
  CalendarOutlined,
  CrownOutlined,
  EnvironmentOutlined,
  RiseOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import { StatCard } from '../../../components/ui'

// Thẻ có `role` bấm được để lọc theo vai trò; còn lại chỉ hiển thị
const METRIC_ITEMS = [
  { key: 'total_assignments', label: 'Tổng lượt công việc', tone: 'info', icon: <CalendarOutlined /> },
  { key: 'lead_count', label: 'Người phụ trách', tone: 'neutral', icon: <CrownOutlined />, role: 'lead' },
  { key: 'worker_count', label: 'Nhân sự thực hiện', tone: 'neutral', icon: <TeamOutlined />, role: 'worker' },
  { key: 'distinct_sites', label: 'Site / Công trình', tone: 'neutral', icon: <EnvironmentOutlined /> },
  { key: 'total_kpi', label: 'Tổng điểm KPI', tone: 'info', icon: <RiseOutlined />, format: 'kpi' },
]

export default function StaffAssignMetricCards({ metrics = {}, loading = false, onMetricClick }) {
  return (
    <div className="ui-stat-cards">
      {METRIC_ITEMS.map(({ key, label, tone, icon, role, format }) => {
        const raw = metrics[key] ?? 0
        return (
          <StatCard
            key={key}
            label={label}
            tone={tone}
            icon={icon}
            loading={loading}
            value={format === 'kpi' ? Number(raw || 0).toFixed(2) : raw}
            onClick={role && typeof onMetricClick === 'function' ? () => onMetricClick(role) : undefined}
          />
        )
      })}
    </div>
  )
}
