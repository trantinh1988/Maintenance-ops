import { Button, Empty, Popconfirm, Tag } from 'antd'
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  HomeOutlined,
  TeamOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const STATUS_META = {
  pending: { color: 'default', border: '#bfbfbf', label: 'Chờ' },
  in_progress: { color: 'processing', border: '#1677ff', label: 'Đang làm' },
  active: { color: 'processing', border: '#1677ff', label: 'Đang làm' },
  completed: { color: 'success', border: '#52c41a', label: 'Hoàn thành' },
  cancelled: { color: 'default', border: '#d9d9d9', label: 'Hủy' },
}

const statusLabelForMode = (status, mode) => {
  if (status === 'in_progress' || status === 'active') {
    return mode === 'incident' ? 'Đang sửa chữa' : 'Đang bảo trì'
  }
  return (STATUS_META[status] || STATUS_META.pending).label
}

const AssignmentsMobileList = ({
  items = [],
  mode = 'maintenance',
  canEdit,
  canDelete,
  onView,
  onEdit,
  onComplete,
  onDelete,
}) => {
  if (!items.length) {
    return (
      <Empty
        description={
          mode === 'incident' ? 'Chưa có công việc sự cố' : 'Chưa có công việc bảo trì'
        }
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
    )
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const rawStatus = record.status === 'active' ? 'in_progress' : record.status || 'pending'
        const meta = STATUS_META[rawStatus] || STATUS_META.pending
        const canComplete = canEdit && (rawStatus === 'in_progress' || record.status === 'active')

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={meta.border}
            onClick={() => onView?.(record)}
            actions={
              <>
                <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onView?.(record)}>
                  Chi tiết
                </Button>
                {canComplete && (
                  <Popconfirm title="Đánh dấu hoàn thành?" onConfirm={() => onComplete?.(record)}>
                    <Button type="text" size="small" icon={<CheckOutlined />} style={{ color: '#52c41a' }}>
                      Xong
                    </Button>
                  </Popconfirm>
                )}
                {canEdit && (
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                    Sửa
                  </Button>
                )}
                {canDelete && (
                  <Popconfirm title="Xóa phân công này?" onConfirm={() => onDelete?.(record.id)} okType="danger">
                    <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                      Xóa
                    </Button>
                  </Popconfirm>
                )}
              </>
            }
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <HomeOutlined /> {record.building_name || '—'}
              </span>
              <Tag color={meta.color} style={{ margin: 0 }}>
                {statusLabelForMode(rawStatus, mode)}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">
              <ToolOutlined /> {record.system_type_name || '—'}
              {mode === 'maintenance' && record.so_thu_tu_dot != null ? (
                <Tag style={{ marginLeft: 6 }}>Đợt {record.so_thu_tu_dot}</Tag>
              ) : null}
            </div>
            <div className="mnt-m-card-meta">
              {record.zone_name && <span>{record.zone_name}</span>}
              <span>
                {record.execution_date || record.start_date
                  ? dayjs(record.execution_date || record.start_date).format('DD/MM/YYYY')
                  : '—'}
                {' → '}
                {record.end_date ? dayjs(record.end_date).format('DD/MM/YYYY') : '—'}
              </span>
              {(record.leader_name || record.personnel_count) && (
                <span>
                  <TeamOutlined /> {record.leader_name || '—'}
                  {record.personnel_count ? ` · ${record.personnel_count} NV` : ''}
                </span>
              )}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default AssignmentsMobileList
