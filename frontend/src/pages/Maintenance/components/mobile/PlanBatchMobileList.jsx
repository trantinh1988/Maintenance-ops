import { Empty, Spin, Tag } from 'antd'
import {
  CalendarOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from './MaintenanceMobileCard'

const STATUS_MAP = {
  planned: { color: 'default', text: 'Chưa làm', border: 'var(--c-bd-bfbfbf)' },
  in_progress: { color: 'processing', text: 'Đang làm', border: '#faad14' },
  done: { color: 'success', text: 'Đã xong', border: '#52c41a' },
}

const PlanBatchMobileList = ({
  items = [],
  loading = false,
  emptyDescription = 'Chưa có công trình nào',
  showDot = false,
}) => {
  if (loading && items.length === 0) {
    return (
      <div className="mnt-m-loading">
        <Spin />
      </div>
    )
  }

  if (!items.length) {
    return <Empty description={emptyDescription} image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const statusKey = record.trang_thai || 'planned'
        const statusInfo = STATUS_MAP[statusKey] || { color: 'default', text: statusKey, border: 'var(--app-border-strong)' }
        const key = `${record.schedule_id}-${record.so_thu_tu_dot}-${record.system_type_id || ''}`
        // Chưa làm mà đã qua Ngày bắt đầu đợt (ngày đến hạn) → quá hạn (cùng luật tab Quá hạn)
        const start = record.ngay_bat_dau ? dayjs(record.ngay_bat_dau) : null
        const lateDays = statusKey === 'planned' && start?.isValid() ? dayjs().startOf('day').diff(start, 'day') : 0

        return (
          <MaintenanceMobileCard key={key} borderColor={statusInfo.border}>
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <HomeOutlined /> {record.building_name || '—'}
              </span>
              <span>
                <Tag color={statusInfo.color} style={{ margin: 0 }}>
                  {statusInfo.text}
                </Tag>
                {lateDays > 0 && (
                  <Tag color="error" style={{ margin: '0 0 0 4px' }}>
                    Quá {lateDays} ngày
                  </Tag>
                )}
              </span>
            </div>
            <div className="mnt-m-card-subtitle">
              <ToolOutlined /> {record.system_type_name || '—'}
              {showDot && record.so_thu_tu_dot != null ? (
                <Tag style={{ marginLeft: 6 }}>Đợt {record.so_thu_tu_dot}</Tag>
              ) : null}
            </div>
            <div className="mnt-m-card-meta">
              {(record.category_name || record.zone_name) && (
                <span>
                  {record.category_name || '—'}
                  {record.zone_name ? (
                    <>
                      {' · '}
                      <EnvironmentOutlined /> {record.zone_name}
                    </>
                  ) : null}
                </span>
              )}
              {(record.ngay_bat_dau || record.ngay_ket_thuc) && (
                <span>
                  <CalendarOutlined />{' '}
                  {record.ngay_bat_dau ? dayjs(record.ngay_bat_dau).format('DD/MM/YYYY') : '—'}
                  {' → '}
                  {record.ngay_ket_thuc ? dayjs(record.ngay_ket_thuc).format('DD/MM/YYYY') : '—'}
                </span>
              )}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default PlanBatchMobileList
