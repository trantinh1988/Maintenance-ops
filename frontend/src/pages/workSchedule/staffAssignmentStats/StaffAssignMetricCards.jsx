import {
  CalendarOutlined,
  CrownOutlined,
  EnvironmentOutlined,
  RiseOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import { StatCard } from '../../../components/ui'
import { fmtKpi } from './kpiModel'

const gradeHint = (counts) => {
  if (!counts) return null
  return ['A', 'B', 'C', 'D'].map((g) => `${g}: ${counts[g] ?? 0}`).join(' · ')
}

/** Thẻ có `role` bấm được để lọc theo vai trò; còn lại chỉ hiển thị */
export default function StaffAssignMetricCards({ metrics = {}, loading = false, onMetricClick }) {
  const items = [
    { key: 'total_assignments', label: 'Tổng việc', tone: 'info', icon: <CalendarOutlined />, hint: 'Cộng các dòng của bảng' },
    { key: 'lead_count', label: 'Việc phụ trách', tone: 'neutral', icon: <CrownOutlined />, role: 'lead', hint: 'Bấm để xem danh sách' },
    { key: 'worker_count', label: 'Việc thực hiện', tone: 'neutral', icon: <TeamOutlined />, role: 'worker', hint: 'Bấm để xem danh sách' },
    { key: 'distinct_sites', label: 'Công trình', tone: 'neutral', icon: <EnvironmentOutlined /> },
    {
      key: 'avg_kpi',
      label: 'KPI trung bình',
      tone: 'info',
      icon: <RiseOutlined />,
      format: fmtKpi,
      suffix: '/100',
      hint: [gradeHint(metrics.grade_counts), metrics.manager_count ? `không tính ${metrics.manager_count} quản lý` : null]
        .filter(Boolean).join(' · '),
    },
  ]
  return (
    <div className="ui-stat-cards">
      {items.map(({ key, label, tone, icon, role, format, suffix, hint }) => (
        <StatCard
          key={key}
          label={label}
          tone={tone}
          icon={icon}
          loading={loading}
          suffix={suffix}
          hint={hint}
          value={format ? format(metrics[key]) : (metrics[key] ?? 0)}
          onClick={role && typeof onMetricClick === 'function' ? () => onMetricClick(role) : undefined}
        />
      ))}
    </div>
  )
}
