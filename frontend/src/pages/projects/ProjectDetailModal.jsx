import { Button, Descriptions, Drawer, Space, Spin, Table, Tag, Typography, message } from 'antd'
import { EditOutlined, LinkOutlined, ProjectOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { canOpenProjectDocument, openProjectDocument } from '../../utils/documentUrl'
import {
  PROJECT_STATUS_OPTIONS,
  SCHEDULE_STATUS_OPTIONS,
  getOptionColor,
  getOptionLabel,
} from './constants'

const { Text } = Typography

function fmtDate(value) {
  if (!value) return '—'
  const d = dayjs(value)
  return d.isValid() ? d.format('DD/MM/YYYY') : '—'
}

/**
 * Modal/Drawer chỉ xem — Chi tiết dự án (FAB / danh sách).
 */
export default function ProjectDetailModal({
  open,
  project,
  loading = false,
  files = [],
  filesLoading = false,
  onClose,
  onEdit,
  onOpenWorkspace,
  canEdit = false,
}) {
  const statusLabel = getOptionLabel(PROJECT_STATUS_OPTIONS, project?.status)
  const statusColor = getOptionColor(PROJECT_STATUS_OPTIONS, project?.status)
  const scheduleLabel = getOptionLabel(SCHEDULE_STATUS_OPTIONS, project?.schedule_status)
  const scheduleColor = getOptionColor(SCHEDULE_STATUS_OPTIONS, project?.schedule_status)
  const managerName =
    project?.project_manager_name
    || project?.project_manager_detail?.full_name
    || project?.project_manager_full_name
    || (typeof project?.project_manager === 'object' ? project?.project_manager?.full_name : null)
    || '—'
  const buildingName =
    project?.building_name
    || project?.building_detail?.name
    || (typeof project?.building === 'object' ? project?.building?.name : null)
    || '—'

  return (
    <Drawer
      title={
        <Space>
          <ProjectOutlined />
          <span>Chi tiết dự án</span>
          {project?.code ? (
            <Tag color="blue" style={{ marginInlineStart: 4 }}>{project.code}</Tag>
          ) : null}
        </Space>
      }
      open={open}
      onClose={onClose}
      width="min(640px, 96vw)"
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={onClose}>Đóng</Button>
          {canEdit && project ? (
            <Button icon={<EditOutlined />} onClick={() => onEdit?.(project)}>
              Sửa
            </Button>
          ) : null}
          {project ? (
            <Button type="primary" icon={<ProjectOutlined />} onClick={() => onOpenWorkspace?.(project)}>
              Mở bảng tiến độ
            </Button>
          ) : null}
        </Space>
      }
    >
      <Spin spinning={loading}>
        {!project && !loading ? (
          <Text type="secondary">Không có dữ liệu dự án.</Text>
        ) : (
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Descriptions column={1} size="small" bordered labelStyle={{ width: 160 }}>
              <Descriptions.Item label="Mã dự án">{project?.code || '—'}</Descriptions.Item>
              <Descriptions.Item label="Tên dự án">{project?.name || '—'}</Descriptions.Item>
              <Descriptions.Item label="Trạng thái">
                {project?.status ? <Tag color={statusColor}>{statusLabel}</Tag> : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Tiến độ lịch">
                {project?.schedule_status ? <Tag color={scheduleColor}>{scheduleLabel}</Tag> : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Công trình">{buildingName}</Descriptions.Item>
              <Descriptions.Item label="Địa chỉ">{project?.address || '—'}</Descriptions.Item>
              <Descriptions.Item label="Người liên hệ">{project?.contact_person || '—'}</Descriptions.Item>
              <Descriptions.Item label="Số điện thoại">{project?.contact_phone || '—'}</Descriptions.Item>
              <Descriptions.Item label="Phụ trách dự án">{managerName}</Descriptions.Item>
              <Descriptions.Item label="Ngày bắt đầu">{fmtDate(project?.start_date)}</Descriptions.Item>
              <Descriptions.Item label="Kết thúc dự kiến">{fmtDate(project?.planned_end_date)}</Descriptions.Item>
              <Descriptions.Item label="Phạm vi công việc">
                <div style={{ whiteSpace: 'pre-wrap' }}>{project?.work_scope || '—'}</div>
              </Descriptions.Item>
              <Descriptions.Item label="Mô tả">
                <div style={{ whiteSpace: 'pre-wrap' }}>{project?.description || '—'}</div>
              </Descriptions.Item>
            </Descriptions>

            <div>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Tài liệu đính kèm</div>
              <Table
                size="small"
                rowKey="id"
                loading={filesLoading}
                dataSource={files}
                pagination={files.length > 5 ? { pageSize: 5 } : false}
                locale={{ emptyText: 'Chưa có tài liệu' }}
                columns={[
                  { title: 'Tên file', dataIndex: 'name', ellipsis: true },
                  {
                    title: 'Mở',
                    width: 80,
                    render: (_, row) =>
                      canOpenProjectDocument(row) ? (
                        <Button
                          type="link"
                          size="small"
                          icon={<LinkOutlined />}
                          style={{ padding: 0 }}
                          onClick={() => openProjectDocument(row, api, message)}
                        >
                          Mở
                        </Button>
                      ) : (
                        '—'
                      ),
                  },
                ]}
              />
            </div>
          </Space>
        )}
      </Spin>
    </Drawer>
  )
}
