import { useEffect, useState } from 'react'
import { Tag, Space, Timeline, Button } from 'antd'
import { AlertOutlined, UserOutlined } from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import api from '../../../utils/api'
import {
  INCIDENT_STATUS_COLORS,
  INCIDENT_PRIORITY_COLORS,
  getIncidentStatusLabel,
  getIncidentPriorityLabel,
} from '../utils/statusLabels'
import { getIncidentScheduleTaskNav } from '../utils/scheduleAssignmentNav'
import DashboardDetailModalShell from './detailModal/DashboardDetailModalShell'
import DetailFields, { DetailSection, DetailNote } from './detailModal/DetailFields'
import { formatDateTime } from './detailModal/formatters'

const assignmentStatusMeta = (status) => {
  if (status === 'completed') return { label: 'Hoàn thành', color: 'green', timeline: 'green' }
  if (status === 'in_progress') return { label: 'Đang xử lý', color: 'blue', timeline: 'blue' }
  return { label: 'Đã phân công', color: 'default', timeline: 'gray' }
}

const IncidentDetailModal = ({ open, incidentId, onClose }) => {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!open || !incidentId) {
      setData(null)
      return
    }
    let cancelled = false
    setLoading(true)
    setData(null)
    api
      .get(`/incidents/${incidentId}/`)
      .then((res) => {
        if (!cancelled) setData(res.data)
      })
      .catch((err) => {
        console.error('Error fetching incident detail:', err)
        if (!cancelled) setData(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, incidentId])

  const assignments = Array.isArray(data?.assignments) ? data.assignments : []
  const handlerName =
    data?.current_handler_name ||
    assignments.find((a) => a.status === 'assigned' || a.status === 'in_progress')?.user_name ||
    assignments.find((a) => a.status === 'completed')?.user_name ||
    null
  const isCompleted =
    ['resolved', 'closed'].includes(data?.status) || data?.urgent_work_status === 'completed'

  const fields = data
    ? [
        { key: 'code', label: 'Mã sự cố', value: data.title || '-', span: 2 },
        { key: 'building', label: 'Công trình', value: data.building_name || '-' },
        { key: 'system', label: 'Hệ thống', value: data.system_type_name || '-' },
        {
          key: 'handler',
          label: isCompleted ? 'Người xử lý' : 'Người đang xử lý',
          value: handlerName ? (
            <span className="dashboard-detail-inline">
              <UserOutlined />
              {handlerName}
            </span>
          ) : (
            <span className="dashboard-detail-muted">Chưa phân công</span>
          ),
        },
        { key: 'reported', label: 'Thời gian báo', value: formatDateTime(data.reported_at) },
      ]
    : []

  const scheduleTaskNav = data ? getIncidentScheduleTaskNav(data) : null

  return (
    <DashboardDetailModalShell
      open={open}
      onClose={onClose}
      title={
        <Space size={8}>
          <AlertOutlined />
          <span>Chi tiết sự cố</span>
        </Space>
      }
      subtitle={data?.title || undefined}
      headerExtra={
        data ? (
          <Space size={6} wrap>
            <Tag color={INCIDENT_STATUS_COLORS[data.status] || 'default'} style={{ margin: 0 }}>
              {getIncidentStatusLabel(data.status)}
            </Tag>
            <Tag color={INCIDENT_PRIORITY_COLORS[data.priority] || 'default'} style={{ margin: 0 }}>
              {getIncidentPriorityLabel(data.priority)}
            </Tag>
          </Space>
        ) : null
      }
      loading={loading && !data}
      empty={!loading && !data && open && !!incidentId}
      emptyDescription="Không tải được chi tiết sự cố"
      footerExtra={
        scheduleTaskNav ? (
          <Button
            type="primary"
            onClick={() => {
              onClose?.()
              navigate(scheduleTaskNav.path)
            }}
          >
            {scheduleTaskNav.label}
          </Button>
        ) : null
      }
    >
      {data ? (
        <>
          <DetailFields items={fields} />

          <DetailSection title="Mô tả lỗi">
            <DetailNote>{data.error_description}</DetailNote>
          </DetailSection>

          {data.assignments?.length > 0 ? (
            <DetailSection title="Lịch sử phân công">
              <Timeline
                className="dashboard-detail-timeline"
                items={data.assignments.map((a) => {
                  const meta = assignmentStatusMeta(a.status)
                  return {
                    color: meta.timeline,
                    children: (
                      <div className="dashboard-detail-timeline-item">
                        <div className="dashboard-detail-timeline-item__head">
                          <strong>{a.user_name || 'N/A'}</strong>
                          <Tag color={meta.color} style={{ margin: 0 }}>
                            {meta.label}
                          </Tag>
                        </div>
                        <div className="dashboard-detail-timeline-item__meta">
                          Phân công: {formatDateTime(a.assigned_at)}
                          {a.started_at ? ` · Bắt đầu: ${formatDateTime(a.started_at)}` : ''}
                          {a.completed_at ? ` · Hoàn thành: ${formatDateTime(a.completed_at)}` : ''}
                        </div>
                      </div>
                    ),
                  }
                })}
              />
            </DetailSection>
          ) : null}
        </>
      ) : null}
    </DashboardDetailModalShell>
  )
}

export default IncidentDetailModal
