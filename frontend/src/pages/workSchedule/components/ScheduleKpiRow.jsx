import {
  CalendarOutlined,
  EnvironmentOutlined,
  FieldTimeOutlined,
  TeamOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import { StatCards } from '../../../components/ui'

// Số đếm trung tính; tổng = màu chính; ngoài giờ = cần chú ý
const KPI_ITEMS = [
  { key: 'totalSchedules', label: 'Tổng lịch', tone: 'info', icon: <CalendarOutlined /> },
  { key: 'totalEmployees', label: 'Nhân viên', tone: 'neutral', icon: <TeamOutlined /> },
  { key: 'totalBuildings', label: 'Công trình', tone: 'neutral', icon: <EnvironmentOutlined /> },
  { key: 'totalSystems', label: 'Hệ thống', tone: 'neutral', icon: <ToolOutlined /> },
  { key: 'totalOvertime', label: 'Ngoài giờ', tone: 'warning', icon: <FieldTimeOutlined /> },
]

/** Dải KPI Lịch công tác — dùng thẻ số liệu chung. */
function ScheduleKpiRow({ stats = {} }) {
  return <StatCards items={KPI_ITEMS.map((item) => ({ ...item, value: stats[item.key] ?? 0 }))} />
}

export default ScheduleKpiRow
