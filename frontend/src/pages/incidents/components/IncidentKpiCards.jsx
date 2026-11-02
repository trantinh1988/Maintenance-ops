import {
  AlertOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FireOutlined,
  RetweetOutlined,
  UserDeleteOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons'
import { StatCards } from '../../../components/ui'

/**
 * Thẻ KPI trang Sự cố. Hai nhóm:
 * - Tồn đọng (mọi thời điểm, khớp `?attention=` của backend): Đang mở, Chưa phân công, Quá hạn, Mức cao, Lặp lại.
 * - Theo kỳ đang lọc (năm / tháng): Phát sinh, Hoàn thành.
 * Bấm thẻ = lọc danh sách; bấm lại thẻ đang chọn để bỏ lọc.
 */
export const incidentKpiKey = (filters) => {
  if (filters?.attention) return `attention:${filters.attention}`
  if (filters?.status === 'resolved') return 'status:resolved'
  return null
}

const IncidentKpiCards = ({ kpi, loading, periodLabel, activeKey, onSelect }) => {
  const a = kpi?.attention || {}
  const byStatus = kpi?.by_status || {}
  const items = [
    {
      key: 'attention:open',
      label: 'Đang mở',
      value: a.open,
      tone: a.open ? 'warning' : 'neutral',
      icon: <AlertOutlined />,
      hint: `${a.pending ?? 0} chờ · ${a.in_progress ?? 0} đang làm`,
    },
    {
      key: 'attention:unassigned',
      label: 'Chưa phân công',
      value: a.unassigned,
      tone: a.unassigned ? 'danger' : 'neutral',
      icon: <UserDeleteOutlined />,
      hint: 'Chưa có người phụ trách',
    },
    {
      key: 'attention:overdue',
      label: 'Quá hạn',
      value: a.overdue,
      tone: a.overdue ? 'danger' : 'neutral',
      icon: <ClockCircleOutlined />,
      hint: 'Quá giờ hẹn / thời hạn theo mức độ',
    },
    {
      key: 'attention:urgent',
      label: 'Mức cao / khẩn',
      value: a.urgent,
      tone: a.urgent ? 'warning' : 'neutral',
      icon: <FireOutlined />,
      hint: 'Đang mở, mức Cao hoặc Khẩn cấp',
    },
    {
      key: 'attention:repeat',
      label: 'Lặp lại 90 ngày',
      value: a.repeat_pairs,
      suffix: 'hệ thống',
      tone: a.repeat_pairs ? 'warning' : 'neutral',
      icon: <RetweetOutlined />,
      hint: `${a.repeat ?? 0} sự cố cùng công trình + hệ thống`,
    },
    {
      key: 'period:all',
      label: `Phát sinh ${periodLabel}`,
      value: kpi?.total,
      tone: 'info',
      icon: <UnorderedListOutlined />,
      hint: 'Bấm để xem tất cả trong kỳ',
    },
    {
      key: 'status:resolved',
      label: `Hoàn thành ${periodLabel}`,
      value: (byStatus.resolved || 0) + (byStatus.closed || 0),
      tone: 'success',
      icon: <CheckCircleOutlined />,
    },
  ]
  return (
    <StatCards
      className="incidents-kpi-cards"
      items={items}
      loading={loading && !kpi}
      activeKey={activeKey}
      onItemClick={onSelect}
    />
  )
}

export default IncidentKpiCards
