import { Button, Descriptions, Drawer, Space, Tag } from 'antd'
import {
  CalendarOutlined,
  ExclamationCircleOutlined,
  HomeOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'
import { useMaintenancePage } from '../MaintenancePageContext'
import { TAB_KEYS } from '../constants'
import { formatDueDaysLabel, formatOverdueDaysLabel } from '../utils'

const STATUS_MAP = {
  planned: { color: 'default', text: 'Chưa làm' },
  in_progress: { color: 'processing', text: 'Đang làm' },
  done: { color: 'success', text: 'Đã xong' },
}

const formatDate = (value) => {
  if (!value) return '—'
  const d = dayjs(value)
  return d.isValid() ? d.format('DD/MM/YYYY') : '—'
}

const resolveDueDate = (record) => {
  if (record?.ngay_toi_han) return record.ngay_toi_han
  if (record?.dueDate) return record.dueDate
  if (record?.ngay_du_kien) return record.ngay_du_kien
  if (record?.ngay_bat_dau_dot_cu) {
    const cycleMonths = record.chu_ky_thang || record.cycle_months || 3
    return dayjs(record.ngay_bat_dau_dot_cu).add(cycleMonths, 'month')
  }
  return null
}

export default function DueOverdueDetailDrawer() {
  const isMobile = useIsMobile()
  const {
    activeTab,
    closeDueOverdueDetailDrawer,
    dueOverdueDetailItem,
    dueOverdueDetailVisible,
  } = useMaintenancePage()

  const item = dueOverdueDetailItem
  const isOverdue = activeTab === TAB_KEYS.OVERDUE || (item?.daysOverdue != null && Number(item.daysOverdue) > 0)
  const cycleMonths = item?.chu_ky_thang || item?.cycle_months
  const statusInfo = STATUS_MAP[item?.trang_thai] || null
  const dueDate = resolveDueDate(item)

  return (
    <Drawer
      className="mnt-form-drawer"
      title={
        <Space>
          {isOverdue ? (
            <ExclamationCircleOutlined style={{ color: '#ff4d4f' }} />
          ) : (
            <WarningOutlined style={{ color: '#faad14' }} />
          )}
          <span>{isOverdue ? 'Chi tiết bảo trì quá hạn' : 'Chi tiết bảo trì tới hạn'}</span>
        </Space>
      }
      open={dueOverdueDetailVisible}
      onClose={closeDueOverdueDetailDrawer}
      width={isMobile ? '100%' : 'min(560px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={closeDueOverdueDetailDrawer}>Đóng</Button>
        </Space>
      }
    >
      {item && (
        <>
          <div style={{ marginBottom: 16 }}>
            <Space align="start" size={8}>
              <HomeOutlined style={{ color: '#1677ff', marginTop: 4 }} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 16 }}>{item.building_name || '—'}</div>
                <div style={{ color: '#666', marginTop: 2 }}>
                  {[item.category_name, item.zone_name].filter(Boolean).join(' · ') || '—'}
                </div>
              </div>
            </Space>
          </div>

          <Descriptions bordered size="small" column={1}>
            <Descriptions.Item label="Hệ thống">{item.system_type_name || '—'}</Descriptions.Item>
            <Descriptions.Item label="Đợt">
              {item.so_thu_tu_dot != null && item.so_thu_tu_dot !== ''
                ? `Đợt ${item.so_thu_tu_dot}`
                : '—'}
            </Descriptions.Item>
            <Descriptions.Item label="Chu kỳ">
              {cycleMonths ? `${cycleMonths} tháng` : '—'}
            </Descriptions.Item>
            {item.ngay_bat_dau_dot_cu ? (
              <Descriptions.Item label="Ngày bảo trì (Đợt cũ)">
                <Space size={6}>
                  <CalendarOutlined style={{ color: '#1677ff' }} />
                  {formatDate(item.ngay_bat_dau_dot_cu)}
                </Space>
              </Descriptions.Item>
            ) : null}
            <Descriptions.Item label={isOverdue ? 'Ngày dự kiến' : 'Ngày đến hạn'}>
              <Space size={6}>
                <CalendarOutlined style={{ color: isOverdue ? '#ff4d4f' : '#faad14' }} />
                {formatDate(dueDate)}
              </Space>
            </Descriptions.Item>
            <Descriptions.Item label={isOverdue ? 'Quá hạn' : 'Tới hạn'}>
              {isOverdue ? (
                <Tag color="error">{formatOverdueDaysLabel(item.daysOverdue)}</Tag>
              ) : (
                <Tag
                  color={
                    item.daysUntil <= 7 ? 'error' : item.daysUntil <= 15 ? 'warning' : 'default'
                  }
                >
                  {formatDueDaysLabel(item.daysUntil)}
                </Tag>
              )}
            </Descriptions.Item>
            {statusInfo ? (
              <Descriptions.Item label="Trạng thái">
                <Tag color={statusInfo.color}>{statusInfo.text}</Tag>
              </Descriptions.Item>
            ) : null}
            {(item.start_date_hd || item.end_date_hd) && (
              <Descriptions.Item label="Kỳ hợp đồng">
                {formatDate(item.start_date_hd)} → {formatDate(item.end_date_hd)}
              </Descriptions.Item>
            )}
          </Descriptions>
        </>
      )}
    </Drawer>
  )
}
