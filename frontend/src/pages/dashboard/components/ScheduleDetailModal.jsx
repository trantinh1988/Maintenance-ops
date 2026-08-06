import { Tag, Button, Space, Avatar } from 'antd'
import {
  CalendarOutlined,
  HomeOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import {
  getScheduleTaskStatusDisplay,
  WORK_TYPE_COLORS,
  WORK_TYPE_LABELS,
} from '../utils/statusLabels'
import { getScheduleAssignmentNav } from '../utils/scheduleAssignmentNav'
import DashboardDetailModalShell from './detailModal/DashboardDetailModalShell'
import DetailFields, { DetailSection, DetailNote, DetailPeople } from './detailModal/DetailFields'
import { formatScheduleDateDisplay } from './detailModal/formatters'
import { dotsList, systemsList } from '../../workSchedule/utils/scheduleDisplayHelpers'

const ScheduleDetailModal = ({ open, record, onClose }) => {
  const navigate = useNavigate()

  if (!record) {
    return (
      <DashboardDetailModalShell
        open={open}
        onClose={onClose}
        title={
          <Space size={8}>
            <CalendarOutlined />
            <span>Bảng chi tiết phân công</span>
          </Space>
        }
        empty
        emptyDescription="Không có phân công"
      />
    )
  }

  const r = record
  const dateDisplay = formatScheduleDateDisplay(r)
  const { label: statusLabel, tagColor: statusColor } = getScheduleTaskStatusDisplay(
    r.work_type,
    r.status,
  )
  const systems = systemsList(r)
  const dots = dotsList(r)
  const taskNames =
    Array.isArray(r.task_names) && r.task_names.length
      ? r.task_names
      : r.task_name
        ? [r.task_name]
        : []
  const employees = Array.isArray(r.user_names) ? r.user_names : []
  const isProject = r.work_type === 'project'
  const isMaintenance = r.work_type === 'maintenance'
  const workTypeLabel = WORK_TYPE_LABELS[r.work_type] || r.work_type || '-'
  const assignmentNav = getScheduleAssignmentNav(r)

  const descriptionText =
    r.work_type === 'incident'
      ? r.incident_error_description
      : r.work_type === 'repair'
        ? r.repair_description
        : r.work_type === 'construction'
          ? r.construction_description
          : null

  const descriptionLabel =
    r.work_type === 'incident' ? 'Mô tả lỗi' : descriptionText != null ? 'Mô tả' : null

  const fields = [
    { key: 'date', label: 'Thời gian', value: dateDisplay },
    {
      key: 'building',
      label: 'Công trình',
      value: (
        <span className="dashboard-detail-inline">
          <HomeOutlined />
          {r.building_name || '-'}
        </span>
      ),
    },
    {
      key: 'dot',
      label: 'Đợt',
      // Bảo trì: luôn hiện đợt (kể cả khi có mô tả). Loại khác: giữ hành vi cũ.
      show: isMaintenance || (!isProject && !descriptionLabel),
      value: dots.length ? (
        <Space size={[4, 4]} wrap>
          {dots.map((dot) => (
            <Tag key={`${r.id}-dot-${dot}`} color="geekblue" style={{ margin: 0 }}>
              Đợt {dot}
            </Tag>
          ))}
        </Space>
      ) : (
        '-'
      ),
    },
    {
      key: 'tasks',
      label: 'Công việc',
      show: isProject,
      span: 2,
      value: taskNames.length ? taskNames.join(', ') : '-',
    },
    {
      key: 'systems',
      label: 'Hệ thống',
      show: !isProject,
      span: 2,
      value: systems.length ? (
        <Space size={[4, 4]} wrap>
          {systems.map((name) => (
            <Tag key={`${r.id}-${name}`} color="geekblue" icon={<ToolOutlined />} style={{ margin: 0 }}>
              {name}
            </Tag>
          ))}
        </Space>
      ) : (
        '-'
      ),
    },
    {
      key: 'leader',
      label: 'Người phụ trách',
      value: r.leader_name ? (
        <span className="dashboard-detail-inline">
          <Avatar size={20} icon={<UserOutlined />} />
          {r.leader_name}
        </span>
      ) : (
        '-'
      ),
    },
    {
      key: 'staff',
      label: 'Nhân viên',
      value: <DetailPeople names={employees} />,
    },
  ]

  return (
    <DashboardDetailModalShell
      open={open}
      onClose={onClose}
      title={
        <Space size={8}>
          <CalendarOutlined />
          <span>Bảng chi tiết phân công</span>
        </Space>
      }
      subtitle={r.building_name || workTypeLabel}
      headerExtra={
        <Space size={6} wrap>
          <Tag color={WORK_TYPE_COLORS[r.work_type] || 'blue'} style={{ margin: 0 }}>
            {workTypeLabel}
          </Tag>
          <Tag color={statusColor} style={{ margin: 0 }}>
            {statusLabel}
          </Tag>
        </Space>
      }
      footerExtra={
        assignmentNav ? (
          <Button
            type="primary"
            onClick={() => {
              onClose?.()
              navigate(assignmentNav.path)
            }}
          >
            {assignmentNav.label}
          </Button>
        ) : null
      }
    >
      <DetailFields items={fields} />

      {descriptionLabel ? (
        <DetailSection title={descriptionLabel}>
          <DetailNote>{descriptionText}</DetailNote>
        </DetailSection>
      ) : null}
    </DashboardDetailModalShell>
  )
}

export default ScheduleDetailModal
