import { Button, Empty, Popconfirm, Tag } from 'antd'
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  HomeOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import {
  colorIncidentPriority,
  colorIncidentStatus,
  labelIncidentPriority,
  labelIncidentStatus,
} from '../../../../constants/incidentRepairLabels'
import { TONE } from '../../../../theme'
import { describeIncidentDeadline } from '../../incidentBoardModel'

const IncidentsMobileList = ({
  items = [],
  canEdit,
  canDelete,
  onView,
  onEdit,
  onDelete,
  onQuickResolve,
}) => {
  if (!items.length) {
    return <Empty description="Không có dữ liệu sự cố" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const status = record.status
        const priority = record.priority
        const due = describeIncidentDeadline(record)
        const closed = status === 'closed' || status === 'resolved'
        const borderTone = due?.tone === 'danger' ? 'danger' : closed ? 'success' : 'warning'
        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={TONE[borderTone].color}
            onClick={() => onView?.(record)}
            actions={
              <>
                {canEdit && status === 'in_progress' && (
                  <Popconfirm
                    title="Xác nhận hoàn thành?"
                    description="Trạng thái → Hoàn thành. Thời gian kết thúc = lúc xác nhận."
                    onConfirm={() => onQuickResolve?.(record)}
                    okText="Xác nhận"
                    cancelText="Hủy"
                  >
                    <Button
                      type="text"
                      size="small"
                      icon={<CheckOutlined />}
                      style={{ color: TONE.success.color }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      Hoàn thành
                    </Button>
                  </Popconfirm>
                )}
                {canEdit && (
                  <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit?.(record)}>
                    Sửa
                  </Button>
                )}
                {canDelete && (
                  <Popconfirm title="Xóa sự cố này?" onConfirm={() => onDelete?.(record.id)} okType="danger">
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
                <WarningOutlined /> {record.code || record.title || 'Sự cố'}
              </span>
              <Tag color={colorIncidentStatus(status)} style={{ margin: 0 }}>
                {labelIncidentStatus(status)}
              </Tag>
            </div>
            <div className="mnt-m-card-subtitle">
              <HomeOutlined /> {record.building_name || '—'}
            </div>
            <div className="mnt-m-card-meta">
              <span>{record.system_type_name || '—'}</span>
              <span>
                {record.reported_at || record.created_at
                  ? dayjs(record.reported_at || record.created_at).format('DD/MM/YYYY HH:mm')
                  : '—'}
                {priority ? (
                  <>
                    {' · '}
                    <Tag color={colorIncidentPriority(priority)} style={{ margin: 0 }}>
                      {labelIncidentPriority(priority)}
                    </Tag>
                  </>
                ) : null}
              </span>
              {due ? (
                <span style={{ color: TONE[due.tone]?.color, fontWeight: 600 }} title={due.title}>{due.text}</span>
              ) : null}
              {record.leader_name || record.current_handler_name || record.handler_name || record.assigned_to_name ? (
                <span>
                  PT: {record.leader_name || record.current_handler_name || record.handler_name || record.assigned_to_name}
                </span>
              ) : null}
              {Array.isArray(record.assignee_names) && record.assignee_names.filter(Boolean).length ? (
                <span>NV: {record.assignee_names.filter(Boolean).join(', ')}</span>
              ) : null}
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default IncidentsMobileList
