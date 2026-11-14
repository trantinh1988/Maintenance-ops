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
import { StatusTag } from '../../../../components/ui'
import { maintenanceListRow } from '../../maintenanceQueueModel'
import PeopleCell from '../../../../components/people/PeopleCell'

// Viền trái theo tông bước (cùng maintenanceListRow với bảng desktop)
const TONE_BORDER = {
  danger: 'var(--app-danger)',
  warning: 'var(--app-warning)',
  info: 'var(--app-primary)',
  success: 'var(--app-success)',
  neutral: 'var(--app-border)',
}

const AssignmentsMobileList = ({
  items = [],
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
        description="Chưa có công việc bảo trì"
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
    )
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const info = maintenanceListRow(record)
        const canComplete = canEdit && info.canComplete
        const start = record.execution_date || record.start_date

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={TONE_BORDER[info.stepTone] || TONE_BORDER.neutral}
            onClick={() => onView?.(record)}
            actions={
              <>
                <Button type="text" size="small" icon={<EyeOutlined />} onClick={() => onView?.(record)}>
                  Chi tiết
                </Button>
                {canComplete && (
                  <Button
                    type="text"
                    size="small"
                    icon={<CheckOutlined />}
                    style={{ color: 'var(--app-success)' }}
                    onClick={() => onComplete?.(record)}
                  >
                    Xong
                  </Button>
                )}
                {canEdit && (
                  <Button
                    type="text"
                    size="small"
                    icon={info.primary === 'staff' ? <TeamOutlined /> : <EditOutlined />}
                    style={info.primary === 'staff' ? { color: 'var(--app-warning)' } : undefined}
                    onClick={() => onEdit?.(record)}
                  >
                    {info.primary === 'staff' ? 'Xếp người' : 'Sửa'}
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
              <StatusTag tone={info.stepTone} style={{ margin: 0 }}>{info.stepLabel}</StatusTag>
            </div>
            <div className="mnt-m-card-subtitle">
              <ToolOutlined /> {record.system_type_name || '—'}
              {record.so_thu_tu_dot != null ? (
                <Tag style={{ marginLeft: 6 }}>Đợt {record.so_thu_tu_dot}</Tag>
              ) : null}
            </div>
            <div className="mnt-m-card-meta">
              {record.zone_name && <span>{record.zone_name}</span>}
              <span>
                {start ? dayjs(start).format('DD/MM/YYYY') : '—'}
                {' → '}
                {record.end_date ? dayjs(record.end_date).format('DD/MM/YYYY') : '—'}
              </span>
              {info.due && info.due.tone !== 'neutral' && (
                <span style={{ color: info.due.tone === 'danger' ? 'var(--app-danger)' : 'var(--app-warning)', fontWeight: 600 }}>
                  {info.due.text}
                </span>
              )}
              <div className="pc-mobile">
                <PeopleCell
                  size={24}
                  leaderId={info.leaderId}
                  leaderName={info.leader}
                  staff={info.others}
                  unassignedLabel="Chưa có phụ trách"
                  emptyStaff={info.noStaff ? { text: 'Chưa có nhân sự', tone: 'warning' } : null}
                />
              </div>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default AssignmentsMobileList
