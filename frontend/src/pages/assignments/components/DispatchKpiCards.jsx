import {
  CalendarOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  FieldTimeOutlined,
  ScheduleOutlined,
  SyncOutlined,
  UserDeleteOutlined,
} from '@ant-design/icons'
import { StatCards } from '../../../components/ui'

/**
 * Thẻ trang Điều phối bảo trì.
 * - need:* — đợt Quá hạn / Tới hạn chưa có việc (mở bảng "Cần điều phối");
 * - attention:* — việc đã điều phối (lọc danh sách theo `?attention=` backend, không theo khoảng ngày).
 * Bấm lại thẻ đang chọn để bỏ lọc.
 */
const DispatchKpiCards = ({ data, loading, activeKey, onSelect }) => {
  const rounds = data?.rounds
  const t = data?.tasks || {}
  const items = [
    // Ba thẻ đầu = đúng số Tổng quan và tab Quá hạn / Tới hạn của Kế hoạch (đếm công trình)
    rounds && {
      key: 'need:overdue',
      label: 'Bảo trì quá hạn',
      value: rounds.overdue_buildings,
      suffix: 'CT',
      tone: rounds.overdue_buildings ? 'danger' : 'neutral',
      icon: <ExclamationCircleOutlined />,
      hint: `${rounds.overdue_unplanned_buildings} chưa điều phối · ${rounds.overdue_scheduled_buildings} đã lên lịch trễ`,
    },
    rounds && {
      key: 'need:due',
      label: `Bảo trì tới hạn ≤ ${data.due_days} ngày`,
      value: rounds.due_buildings,
      suffix: 'CT',
      tone: rounds.due_buildings ? 'warning' : 'neutral',
      icon: <ScheduleOutlined />,
      hint: `${rounds.need_due_buildings} chưa điều phối · ${rounds.due_systems} hệ thống`,
    },
    rounds && {
      key: 'attention:active',
      label: 'Bảo trì đang làm',
      value: rounds.in_progress_buildings,
      suffix: 'CT',
      tone: 'info',
      icon: <SyncOutlined />,
      hint: `${t.active ?? 0} việc đang thực hiện trên Điều phối`,
    },
    {
      key: 'attention:today',
      label: 'Làm hôm nay',
      value: t.today,
      suffix: 'việc',
      tone: 'info',
      icon: <CalendarOutlined />,
    },
    {
      key: 'attention:upcoming',
      label: `Sắp bắt đầu (${data?.upcoming_days ?? 7} ngày)`,
      value: t.upcoming,
      suffix: 'việc',
      tone: 'neutral',
      icon: <ClockCircleOutlined />,
    },
    {
      key: 'attention:late',
      label: 'Quá ngày kết thúc',
      value: t.late,
      suffix: 'việc',
      tone: t.late ? 'danger' : 'neutral',
      icon: <FieldTimeOutlined />,
      hint: 'Hết ngày làm, chưa xác nhận Hoàn thành',
    },
    {
      key: 'attention:no_staff',
      label: 'Chưa có nhân sự',
      value: t.no_staff,
      suffix: 'việc',
      tone: t.no_staff ? 'warning' : 'neutral',
      icon: <UserDeleteOutlined />,
      hint: 'Lưới phân công theo ngày còn trống',
    },
  ].filter(Boolean)

  return (
    <StatCards
      className="dispatch-kpi-cards"
      items={items}
      loading={loading && !data}
      activeKey={activeKey}
      onItemClick={onSelect}
    />
  )
}

export default DispatchKpiCards
