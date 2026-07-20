import { Modal, Descriptions, Tag, Space, Avatar, Button } from 'antd'
import { HomeOutlined, ToolOutlined, UserOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import {
  getScheduleTaskStatusDisplay,
  WORK_TYPE_COLORS,
  WORK_TYPE_LABELS,
} from '../utils/statusLabels'

const ScheduleDetailModal = ({ open, record, onClose }) => {
  const navigate = useNavigate()

  if (!record) {
    return (
      <Modal title="Bảng chi tiết phân công" open={open} onCancel={onClose} footer={null} width={720} destroyOnClose>
        {null}
      </Modal>
    )
  }

  const r = record
  const startDt = r.incident_execution_datetime || r.execution_date
  const endDt = r.incident_end_datetime || r.end_date
  const hasTime = startDt && String(startDt).includes('T')
  const dateDisplay = hasTime && startDt
    ? `${dayjs(startDt).format('DD/MM/YYYY')} | ${dayjs(startDt).format('HH:mm')}${endDt ? `-${dayjs(endDt).format('HH:mm')}` : ''}`
    : (r.execution_date ? dayjs(r.execution_date).format('DD/MM/YYYY') : '-')

  const { label: scheduleStatusLabel, tagColor: scheduleStatusTagColor } =
    getScheduleTaskStatusDisplay(r.work_type, r.status)

  const systems = Array.isArray(r.system_type_names) ? r.system_type_names : []
  const taskNames = Array.isArray(r.task_names) && r.task_names.length
    ? r.task_names
    : (r.task_name ? [r.task_name] : [])
  const employees = Array.isArray(r.user_names) ? r.user_names : []
  const isProject = r.work_type === 'project'

  return (
    <Modal
      title="Bảng chi tiết phân công"
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
      destroyOnClose
    >
      <Descriptions bordered column={1} size="small" style={{ marginBottom: 12 }}>
        <Descriptions.Item label="Ngày">{dateDisplay}</Descriptions.Item>
        <Descriptions.Item label="Công trình">
          <Space>
            <HomeOutlined />
            {r.building_name || '-'}
          </Space>
        </Descriptions.Item>
        <Descriptions.Item label="Loại thực hiện">
          <Tag color={WORK_TYPE_COLORS[r.work_type] || 'blue'}>
            {WORK_TYPE_LABELS[r.work_type] || r.work_type || '-'}
          </Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Trạng thái">
          <Tag color={scheduleStatusTagColor}>{scheduleStatusLabel}</Tag>
        </Descriptions.Item>
        {r.work_type === 'incident' ? (
          <Descriptions.Item label="Mô tả lỗi">
            {r.incident_error_description ? (
              <div
                style={{
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  padding: 8,
                  background: '#f5f5f5',
                  borderRadius: 4,
                  maxHeight: 120,
                  overflowY: 'auto',
                }}
              >
                {r.incident_error_description}
              </div>
            ) : (
              '-'
            )}
          </Descriptions.Item>
        ) : r.work_type === 'repair' ? (
          <Descriptions.Item label="Mô tả">
            {r.repair_description ? (
              <div
                style={{
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  padding: 8,
                  background: '#f5f5f5',
                  borderRadius: 4,
                  maxHeight: 120,
                  overflowY: 'auto',
                }}
              >
                {r.repair_description}
              </div>
            ) : (
              '-'
            )}
          </Descriptions.Item>
        ) : r.work_type === 'construction' ? (
          <Descriptions.Item label="Mô tả">
            {r.construction_description ? (
              <div
                style={{
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  padding: 8,
                  background: '#f5f5f5',
                  borderRadius: 4,
                  maxHeight: 120,
                  overflowY: 'auto',
                }}
              >
                {r.construction_description}
              </div>
            ) : (
              '-'
            )}
          </Descriptions.Item>
        ) : !isProject ? (
          <Descriptions.Item label="Đợt">
            {r.so_thu_tu_dot ? <Tag color="geekblue">Đợt {r.so_thu_tu_dot}</Tag> : '-'}
          </Descriptions.Item>
        ) : null}
        {isProject ? (
          <Descriptions.Item label="Công việc">
            {taskNames.length > 0 ? taskNames.join(', ') : '-'}
          </Descriptions.Item>
        ) : (
          <Descriptions.Item label="Hệ thống">
            {systems.length > 0 ? (
              <Space size={[4, 4]} wrap>
                {systems.map((name) => (
                  <Tag key={`${r.id}-${name}`} color="geekblue" icon={<ToolOutlined />}>
                    {name}
                  </Tag>
                ))}
              </Space>
            ) : (
              '-'
            )}
          </Descriptions.Item>
        )}
        <Descriptions.Item label="Nhân viên">
          {employees.length > 0 ? (
            <Space size={[4, 4]} wrap>
              {employees.map((u, idx) => (
                <Tag key={`${r.id}-emp-${idx}`} color="green" icon={<UserOutlined />}>
                  {u.user_name || u}
                </Tag>
              ))}
            </Space>
          ) : (
            <span style={{ color: '#999' }}>Chưa phân công</span>
          )}
        </Descriptions.Item>
        <Descriptions.Item label="Người phụ trách">
          {r.leader_name ? (
            <Space>
              <Avatar size="small" icon={<UserOutlined />} />
              <span>{r.leader_name}</span>
            </Space>
          ) : (
            '-'
          )}
        </Descriptions.Item>
      </Descriptions>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
        <Button
          type="primary"
          onClick={() => {
            onClose?.()
            navigate('/reports/employee')
          }}
        >
          Mở Lịch công tác
        </Button>
      </div>
    </Modal>
  )
}

export default ScheduleDetailModal
