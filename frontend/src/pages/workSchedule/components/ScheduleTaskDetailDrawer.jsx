import { Avatar, Button, Descriptions, Divider, Drawer, Space, Spin, Tag, Typography } from 'antd'
import {
  CalendarOutlined,
  HomeOutlined,
  LinkOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import useIsMobile from '../../../hooks/useIsMobile'
import {
  getScheduleTaskStatusDisplay,
  WORK_TYPE_COLORS,
  WORK_TYPE_LABELS,
  INCIDENT_STATUS_COLORS,
} from '../../dashboard/utils/statusLabels'
import {
  INCIDENT_PRIORITY_LABELS,
  INCIDENT_STATUS_LABELS,
} from '../../../constants/incidentRepairLabels'
import { formatNameWithShift } from '../../assignments/staffingUtils'
import { dotsList, systemsList } from '../utils/scheduleDisplayHelpers'

const { Text, Paragraph } = Typography

function fmtDateTime(value) {
  if (!value) return '—'
  const d = dayjs(value)
  if (!d.isValid()) return '—'
  const hasTime = String(value).includes('T') || String(value).includes(' ')
  return hasTime ? d.format('DD/MM/YYYY HH:mm') : d.format('DD/MM/YYYY')
}

function PreBlock({ children }) {
  if (!children) return <Text type="secondary">—</Text>
  return (
    <Paragraph
      style={{
        marginBottom: 0,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        maxHeight: 160,
        overflowY: 'auto',
        background: 'var(--app-fill-quaternary)',
        padding: '8px 10px',
        borderRadius: 6,
      }}
    >
      {children}
    </Paragraph>
  )
}

/**
 * Drawer Chi tiết lịch công tác — tổng hợp thông tin theo loại nguồn (sự cố, bảo trì…).
 */
export default function ScheduleTaskDetailDrawer({
  open,
  record,
  loading = false,
  onClose,
}) {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const r = record || {}
  const workType = r.work_type || 'maintenance'
  const { label: statusLabel, tagColor } = getScheduleTaskStatusDisplay(workType, r.status)
  const systems = systemsList(r)
  const dots = dotsList(r)
  const employees = Array.isArray(r.user_names) ? r.user_names : []
  const taskNames = Array.isArray(r.task_names) ? r.task_names : []

  const openSource = () => {
    onClose?.()
    if (workType === 'incident') {
      // Chỉ dùng Incident id — không fallback task_id khi source là PersonnelTask legacy
      const incidentId = r.incident_id
        || r.source_id
        || (r.source === 'incident' ? r.task_id : null)
      if (incidentId) {
        const params = new URLSearchParams()
        params.set('id', String(incidentId))
        const code = (r.incident_title || '').trim()
        if (code) params.set('search', code)
        navigate(`/incidents?${params.toString()}`)
      }
      return
    }
    if (workType === 'maintenance' && r.task_id) {
      navigate(`/assignments/add?id=${r.task_id}`)
      return
    }
    if (workType === 'repair' && r.task_id) {
      navigate(`/repairs?id=${r.task_id}`)
      return
    }
    if (workType === 'construction' && r.task_id) {
      navigate(`/assignments/construction?id=${r.task_id}`)
      return
    }
    if (workType === 'project' && r.project_id) {
      navigate(`/projects?id=${r.project_id}`)
    }
  }

  const canOpenSource =
    (workType === 'incident' && (r.incident_id || r.source_id || (r.source === 'incident' && r.task_id)))
    || (workType === 'maintenance' && r.task_id)
    || (workType === 'repair' && r.task_id)
    || (workType === 'construction' && r.task_id)
    || (workType === 'project' && r.project_id)

  return (
    <Drawer
      title={
        <Space wrap>
          <CalendarOutlined />
          <span>Chi tiết lịch công tác</span>
          <Tag color={WORK_TYPE_COLORS[workType] || 'blue'}>
            {WORK_TYPE_LABELS[workType] || workType}
          </Tag>
        </Space>
      }
      open={open}
      onClose={onClose}
      className="mnt-form-drawer"
      width={isMobile ? '100%' : 'min(560px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
          {canOpenSource ? (
            <Button type="primary" icon={<LinkOutlined />} onClick={openSource}>
              {workType === 'incident' && 'Mở chi tiết sự cố'}
              {workType === 'maintenance' && 'Mở công việc bảo trì'}
              {workType === 'repair' && 'Mở sửa chữa'}
              {workType === 'construction' && 'Mở hạng mục'}
              {workType === 'project' && 'Mở dự án'}
            </Button>
          ) : null}
        </Space>
      }
    >
      <Spin spinning={loading}>
        {!record && !loading ? (
          <Text type="secondary">Không có dữ liệu chi tiết.</Text>
        ) : (
          <>
            <Descriptions column={1} size="small" bordered labelStyle={{ width: 140 }}>
              <Descriptions.Item label="Thời gian">
                {fmtDateTime(r.incident_execution_datetime || r.execution_date)}
                {r.end_date || r.incident_end_datetime
                  ? ` → ${fmtDateTime(r.incident_end_datetime || r.end_date)}`
                  : ''}
              </Descriptions.Item>
              <Descriptions.Item label="Công trình">
                <Space>
                  <HomeOutlined />
                  {r.building_name || '—'}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="Trạng thái lịch">
                <Tag color={tagColor}>{statusLabel}</Tag>
              </Descriptions.Item>
              {workType === 'maintenance' ? (
                <Descriptions.Item label="Đợt">
                  {dots.length ? (
                    <Space size={[4, 4]} wrap>
                      {dots.map((dot) => (
                        <Tag key={dot} color="geekblue">Đợt {dot}</Tag>
                      ))}
                    </Space>
                  ) : '—'}
                </Descriptions.Item>
              ) : null}
              {workType === 'project' ? (
                <Descriptions.Item label="Công việc">
                  {taskNames.length ? taskNames.join(', ') : '—'}
                </Descriptions.Item>
              ) : (
                <Descriptions.Item label="Hệ thống">
                  {systems.length ? (
                    <Space size={[4, 4]} wrap>
                      {systems.map((name) => (
                        <Tag key={name} color="geekblue" icon={<ToolOutlined />}>{name}</Tag>
                      ))}
                    </Space>
                  ) : '—'}
                </Descriptions.Item>
              )}
              <Descriptions.Item label="Nhân viên">
                {employees.length ? (
                  <Space size={[4, 4]} wrap>
                    {employees.map((u, idx) => {
                      const label = typeof u === 'string'
                        ? u
                        : formatNameWithShift(u?.user_name ?? u, u?.shift)
                      if (!label) return null
                      return (
                        <Tag key={`${u?.user_id || idx}-${label}`} color="green" icon={<UserOutlined />}>
                          {label}
                        </Tag>
                      )
                    })}
                  </Space>
                ) : (
                  <Text type="secondary">Chưa phân công</Text>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Người phụ trách">
                {r.leader_name ? (
                  <Space>
                    <Avatar size="small" icon={<UserOutlined />} />
                    {r.leader_name}
                  </Space>
                ) : '—'}
              </Descriptions.Item>
            </Descriptions>

            {workType === 'incident' ? (
              <>
                <Divider orientation="left" plain style={{ marginTop: 20 }}>
                  Chi tiết sự cố
                </Divider>
                <Descriptions column={1} size="small" bordered labelStyle={{ width: 140 }}>
                  <Descriptions.Item label="Mã sự cố">{r.incident_title || '—'}</Descriptions.Item>
                  <Descriptions.Item label="Ưu tiên">
                    {r.incident_priority
                      ? (INCIDENT_PRIORITY_LABELS[r.incident_priority] || r.incident_priority)
                      : '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Trạng thái SC">
                    {r.incident_status ? (
                      <Tag color={INCIDENT_STATUS_COLORS[r.incident_status] || 'default'}>
                        {INCIDENT_STATUS_LABELS[r.incident_status] || r.incident_status}
                      </Tag>
                    ) : '—'}
                  </Descriptions.Item>
                  <Descriptions.Item label="Báo cáo lúc">{fmtDateTime(r.incident_reported_at)}</Descriptions.Item>
                  <Descriptions.Item label="Xử lý xong">{fmtDateTime(r.incident_resolved_at)}</Descriptions.Item>
                  <Descriptions.Item label="Mô tả lỗi">
                    <PreBlock>{r.incident_error_description}</PreBlock>
                  </Descriptions.Item>
                  <Descriptions.Item label="Mô tả">
                    <PreBlock>{r.incident_description}</PreBlock>
                  </Descriptions.Item>
                  <Descriptions.Item label="Nguyên nhân">
                    <PreBlock>{r.incident_root_cause}</PreBlock>
                  </Descriptions.Item>
                  <Descriptions.Item label="Giải pháp">
                    <PreBlock>{r.incident_solution}</PreBlock>
                  </Descriptions.Item>
                </Descriptions>
              </>
            ) : null}

            {workType === 'maintenance' && r.description ? (
              <>
                <Divider orientation="left" plain style={{ marginTop: 20 }}>
                  Chi tiết bảo trì
                </Divider>
                <Descriptions column={1} size="small" bordered labelStyle={{ width: 140 }}>
                  <Descriptions.Item label="Mô tả">
                    <PreBlock>{r.description}</PreBlock>
                  </Descriptions.Item>
                </Descriptions>
              </>
            ) : null}

            {workType === 'construction' ? (
              <>
                <Divider orientation="left" plain style={{ marginTop: 20 }}>
                  Chi tiết thi công
                </Divider>
                <Descriptions column={1} size="small" bordered labelStyle={{ width: 140 }}>
                  <Descriptions.Item label="Hạng mục">{r.construction_name || '—'}</Descriptions.Item>
                  <Descriptions.Item label="Mô tả">
                    <PreBlock>{r.construction_description}</PreBlock>
                  </Descriptions.Item>
                </Descriptions>
              </>
            ) : null}

            {workType === 'repair' ? (
              <>
                <Divider orientation="left" plain style={{ marginTop: 20 }}>
                  Chi tiết sửa chữa
                </Divider>
                <Descriptions column={1} size="small" bordered labelStyle={{ width: 140 }}>
                  <Descriptions.Item label="Mã / thiết bị">{r.repair_code || r.equipment_name || '—'}</Descriptions.Item>
                  <Descriptions.Item label="Serial">{r.serial_number || '—'}</Descriptions.Item>
                  <Descriptions.Item label="Mô tả">
                    <PreBlock>{r.repair_description}</PreBlock>
                  </Descriptions.Item>
                </Descriptions>
              </>
            ) : null}

            {workType === 'project' ? (
              <>
                <Divider orientation="left" plain style={{ marginTop: 20 }}>
                  Chi tiết dự án
                </Divider>
                <Descriptions column={1} size="small" bordered labelStyle={{ width: 140 }}>
                  <Descriptions.Item label="Mã dự án">{r.project_code || '—'}</Descriptions.Item>
                  <Descriptions.Item label="Tên dự án">{r.project_name || '—'}</Descriptions.Item>
                  <Descriptions.Item label="Mô tả">
                    <PreBlock>{r.project_description}</PreBlock>
                  </Descriptions.Item>
                </Descriptions>
              </>
            ) : null}
          </>
        )}
      </Spin>
    </Drawer>
  )
}
