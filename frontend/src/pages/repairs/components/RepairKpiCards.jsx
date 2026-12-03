import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  DollarOutlined,
  ExportOutlined,
  InboxOutlined,
  SyncOutlined,
  UserDeleteOutlined,
} from '@ant-design/icons'
import { StatCards } from '../../../components/ui'

/**
 * Thẻ KPI trang Sửa chữa. Tồn đọng (mọi thời điểm, khớp `?attention=` backend): Chờ, Đang làm, Quá hẹn,
 * Chưa giao người, Chờ trả khách, Thu phí chưa nhập giá. Theo kỳ: Hoàn thành.
 * Bấm thẻ = lọc danh sách; bấm lại thẻ đang chọn để bỏ lọc.
 */
export const repairKpiKey = (filters) => {
  if (filters?.attention) return `attention:${filters.attention}`
  if (filters?.status) return `status:${filters.status}`
  return null
}

const RepairKpiCards = ({ kpi, loading, periodLabel, activeKey, onSelect }) => {
  const a = kpi?.attention || {}
  const byStatus = kpi?.by_status || {}
  const items = [
    {
      key: 'attention:received',
      label: 'Chờ thực hiện',
      value: a.received,
      tone: a.received ? 'warning' : 'neutral',
      icon: <InboxOutlined />,
      hint: a.no_due ? `${a.no_due} phiếu mở chưa hẹn ngày xong` : 'Đã nhận, chưa bắt đầu sửa',
    },
    {
      key: 'attention:in_progress',
      label: 'Đang sửa',
      value: a.in_progress,
      tone: 'info',
      icon: <SyncOutlined />,
    },
    {
      key: 'attention:overdue',
      label: 'Quá ngày hẹn',
      value: a.overdue,
      tone: a.overdue ? 'danger' : 'neutral',
      icon: <ClockCircleOutlined />,
      hint: 'Đang mở, đã qua ngày dự kiến kết thúc',
    },
    {
      key: 'attention:unassigned',
      label: 'Chưa giao người',
      value: a.unassigned,
      tone: a.unassigned ? 'warning' : 'neutral',
      icon: <UserDeleteOutlined />,
    },
    {
      key: 'attention:not_returned',
      label: 'Chờ trả khách',
      value: a.not_returned,
      tone: a.not_returned ? 'warning' : 'neutral',
      icon: <ExportOutlined />,
      hint: a.not_returned_overdue ? `${a.not_returned_overdue} phiếu quá 3 ngày` : 'Sửa tại công ty, đã xong, chưa trả',
    },
    {
      key: 'attention:no_cost',
      label: 'Thu phí chưa nhập giá',
      value: a.no_cost,
      tone: a.no_cost ? 'warning' : 'neutral',
      icon: <DollarOutlined />,
      hint: 'Chưa tính vào doanh thu',
    },
    {
      key: 'status:completed',
      label: `Hoàn thành ${periodLabel}`,
      value: (byStatus.completed || 0) + (byStatus.returned || 0),
      tone: 'success',
      icon: <CheckCircleOutlined />,
      hint: `${kpi?.total ?? 0} phiếu nhận trong kỳ`,
    },
  ]
  return (
    <StatCards
      className="repairs-kpi-cards"
      items={items}
      loading={loading && !kpi}
      activeKey={activeKey}
      onItemClick={onSelect}
    />
  )
}

export default RepairKpiCards
