import { useEffect, useState } from 'react'
import { Modal, Descriptions, Spin, Tag, Timeline } from 'antd'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import {
  INCIDENT_STATUS_COLORS,
  INCIDENT_PRIORITY_COLORS,
  getIncidentStatusLabel,
  getIncidentPriorityLabel,
} from '../utils/statusLabels'

const formatDateTime = (dateStr) => (dateStr ? dayjs(dateStr).format('DD/MM/YYYY HH:mm') : '-')

const IncidentDetailModal = ({ open, incidentId, onClose }) => {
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

  return (
    <Modal
      title="Chi tiết sự cố"
      open={open}
      onCancel={onClose}
      footer={null}
      width={700}
      destroyOnClose
    >
      {loading && !data ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <Spin size="large" />
          <div style={{ marginTop: 16 }}>Đang tải dữ liệu...</div>
        </div>
      ) : data ? (
        <div>
          <Descriptions bordered column={1} size="small" style={{ marginBottom: 16 }}>
            <Descriptions.Item label="Mã Sự Cố">{data.title || '-'}</Descriptions.Item>
            <Descriptions.Item label="Công trình">{data.building_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="Hệ thống">{data.system_type_name || '-'}</Descriptions.Item>
            <Descriptions.Item label="Mức độ">
              <Tag color={INCIDENT_PRIORITY_COLORS[data.priority] || 'default'}>
                {getIncidentPriorityLabel(data.priority)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Trạng thái">
              <Tag color={INCIDENT_STATUS_COLORS[data.status] || 'default'}>
                {getIncidentStatusLabel(data.status)}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label="Thời gian báo">{formatDateTime(data.reported_at) || '-'}</Descriptions.Item>
            <Descriptions.Item label="Mô tả lỗi">
              {data.error_description ? (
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
                  {data.error_description}
                </div>
              ) : (
                '-'
              )}
            </Descriptions.Item>
          </Descriptions>
          {data.assignments?.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <div style={{ marginBottom: 8, fontWeight: 600 }}>Lịch sử phân công</div>
              <Timeline
                items={data.assignments.map((a) => ({
                  color: a.status === 'completed' ? 'green' : a.status === 'in_progress' ? 'blue' : 'gray',
                  children: (
                    <div>
                      <strong>{a.user_name || 'N/A'}</strong>
                      <Tag color={a.status === 'completed' ? 'green' : 'blue'} style={{ marginLeft: 8 }}>
                        {a.status === 'completed'
                          ? 'Hoàn thành'
                          : a.status === 'in_progress'
                            ? 'Đang xử lý'
                            : 'Đã phân công'}
                      </Tag>
                      <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>
                        Phân công: {formatDateTime(a.assigned_at)}
                        {a.started_at && ` | Bắt đầu: ${formatDateTime(a.started_at)}`}
                        {a.completed_at && ` | Hoàn thành: ${formatDateTime(a.completed_at)}`}
                      </div>
                    </div>
                  ),
                }))}
              />
            </div>
          )}
        </div>
      ) : null}
    </Modal>
  )
}

export default IncidentDetailModal
