import { useMemo } from 'react'
import { Table, Button, Space, Tag, Tooltip, Popconfirm, Progress } from 'antd'
import {
  EditOutlined,
  DeleteOutlined,
  HomeOutlined,
  ToolOutlined,
  UserOutlined,
  TeamOutlined,
  CheckCircleFilled,
  CheckOutlined,
  PlayCircleOutlined,
  SafetyCertificateOutlined,
  PaperClipOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  collectEmployeeNames,
  formatDateRange,
  formatEmployeeCountLabel,
  canAdvanceConstructionStatus,
  canMutateConstructionWork,
  getConstructionStatusAdvanceMeta,
  getConstructionStatusColor,
  getConstructionStatusLabel,
  getConstructionTimelineColor,
  getConstructionTimelineProgress,
  getConstructionTimelineTooltip,
} from '../../../utils/constructionWorkDisplayUtils'
import { useModulePermission } from '../../../hooks/useModulePermission'
import { isProjectManagerRole } from '../../../utils/permissions'
import ListPaginationBar from '../../../components/incidentsRepairs/ListPaginationBar'

const CELL_STYLE = { display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%' }
const DATE_FMT = 'DD/MM/YYYY HH:mm'

const ConstructionWorkList = ({
  data,
  users,
  loading,
  pagination,
  stickyOffsetHeader = 0,
  isProjectManager = false,
  onPaginationChange,
  onView,
  onEdit,
  onDelete,
  onComplete,
  onConvertToWarranty,
  onOpenDocuments,
}) => {
  const { canEdit, canDelete, user } = useModulePermission('assignments_construction')
  const isPm = isProjectManager || isProjectManagerRole(user)
  const columns = useMemo(
    () => [
      {
        title: 'STT',
        key: 'index',
        width: 48,
        align: 'center',
        fixed: 'left',
        render: (_, __, index) => {
          const start = (pagination.current - 1) * pagination.pageSize
          return start + index + 1
        },
      },
      {
        title: 'Mã Công Trình',
        dataIndex: 'name',
        key: 'name',
        width: 130,
        ellipsis: true,
        render: (text, record) => (
          <span style={CELL_STYLE}>
            {record.file_count > 0 && (
              <Tooltip title="Tài liệu đính kèm">
                <Button
                  type="link"
                  size="small"
                  icon={<PaperClipOutlined />}
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenDocuments?.(record)
                  }}
                  style={{ padding: 0, height: 'auto', flexShrink: 0 }}
                />
              </Tooltip>
            )}
            <Tooltip title={text || '-'}>
              <span className="construction-work-cell-ellipsis" style={{ fontWeight: 600 }}>
                {text || '-'}
              </span>
            </Tooltip>
          </span>
        ),
      },
      {
        title: 'Công trình',
        dataIndex: 'building_name',
        key: 'building_name',
        width: 140,
        ellipsis: true,
        render: (text, record) => {
          const description = (record.description || '').trim()
          return (
            <Tooltip
              title={
                <div style={{ whiteSpace: 'pre-wrap', maxWidth: 360 }}>
                  {description ? (
                    <>
                      <div style={{ fontWeight: 600, marginBottom: 4 }}>{text || '-'}</div>
                      <div>{description}</div>
                    </>
                  ) : (
                    text || '-'
                  )}
                </div>
              }
            >
              <button
                type="button"
                className="construction-work-building-link"
                style={CELL_STYLE}
                onClick={() => onView?.(record)}
              >
                <HomeOutlined style={{ color: '#1677ff', flexShrink: 0 }} />
                <span className="construction-work-cell-ellipsis">{text || '-'}</span>
              </button>
            </Tooltip>
          )
        },
      },
      {
        title: 'Hệ thống',
        dataIndex: 'system',
        key: 'system',
        width: 110,
        ellipsis: true,
        render: (text) => (
          <Tooltip title={text || '-'}>
            <span style={CELL_STYLE}>
              <ToolOutlined style={{ color: '#722ed1', flexShrink: 0 }} />
              <span className="construction-work-cell-ellipsis">{text || '-'}</span>
            </span>
          </Tooltip>
        ),
      },
      {
        title: 'Thời gian',
        key: 'date_range',
        width: 128,
        className: 'construction-work-col-date',
        render: (_, record) => {
          const start =
            record.start_date && dayjs(record.start_date).isValid()
              ? dayjs(record.start_date).format(DATE_FMT)
              : null
          const end =
            record.end_date && dayjs(record.end_date).isValid()
              ? dayjs(record.end_date).format(DATE_FMT)
              : null
          const tooltip = formatDateRange(record.start_date, record.end_date)

          if (!start && !end) {
            return <span style={{ color: '#999' }}>-</span>
          }

          return (
            <Tooltip title={tooltip}>
              <div className="construction-work-date-range">
                <div>{start || '-'}</div>
                {end ? <div>{end}</div> : null}
              </div>
            </Tooltip>
          )
        },
      },
      {
        title: 'Timeline',
        key: 'timeline',
        width: 132,
        className: 'construction-work-col-timeline',
        render: (_, record) => {
          const isCompleted = record.status === 'completed'
          const percent = getConstructionTimelineProgress(
            record.start_date,
            record.end_date,
            record.status,
            record.excluded_dates,
            record.daily_staffing
          )
          const strokeColor = getConstructionTimelineColor(
            record.start_date,
            record.end_date,
            record.status
          )
          const tooltip = getConstructionTimelineTooltip(
            record.start_date,
            record.end_date,
            record.status,
            record.excluded_dates,
            record.daily_staffing
          )
          return (
            <Tooltip title={tooltip}>
              <div className="construction-work-timeline">
                <Progress
                  percent={percent}
                  size="small"
                  strokeColor={strokeColor}
                  trailColor="#f0f0f0"
                  showInfo={false}
                />
                <span className="construction-work-timeline-percent" style={{ color: strokeColor }}>
                  {percent}%
                </span>
                {isCompleted ? (
                  <CheckCircleFilled className="construction-work-timeline-tick" />
                ) : null}
              </div>
            </Tooltip>
          )
        },
      },
      {
        title: 'Người phụ trách',
        dataIndex: 'leader_name',
        key: 'leader',
        width: 130,
        ellipsis: true,
        render: (text) => (
          <Tooltip title={text || '-'}>
            <span style={CELL_STYLE}>
              <UserOutlined style={{ color: '#13c2c2', flexShrink: 0 }} />
              <span className="construction-work-cell-ellipsis">{text || '-'}</span>
            </span>
          </Tooltip>
        ),
      },
      {
        title: 'Nhân viên',
        key: 'employees',
        width: 100,
        render: (_, record) => {
          const names = collectEmployeeNames(record, users)
          const label = formatEmployeeCountLabel(names.length)
          if (names.length === 0) {
            return <span style={{ color: '#999' }}>-</span>
          }
          return (
            <Tooltip title={names.join(', ')}>
              <span style={CELL_STYLE}>
                <TeamOutlined style={{ color: '#1677ff', flexShrink: 0 }} />
                <span className="construction-work-cell-ellipsis">{label}</span>
              </span>
            </Tooltip>
          )
        },
      },
      {
        title: 'Trạng thái',
        dataIndex: 'status',
        key: 'status',
        width: 118,
        render: (status) => (
          <Tag color={getConstructionStatusColor(status)} style={{ margin: 0 }}>
            {getConstructionStatusLabel(status)}
          </Tag>
        ),
      },
      {
        title: 'Thao tác',
        key: 'actions',
        width: 148,
        fixed: 'right',
        align: 'center',
        render: (_, record) => {
          const advanceMeta = getConstructionStatusAdvanceMeta(record.status)
          const canAdvance = canAdvanceConstructionStatus(record, { canEdit })
          return (
          <Space size={0}>
            {canAdvance && advanceMeta && (
              <Popconfirm
                title={advanceMeta.title}
                description={advanceMeta.description}
                onConfirm={() => onComplete?.(record)}
                okText={advanceMeta.okText}
                cancelText="Hủy"
              >
                <Tooltip title={advanceMeta.tooltip}>
                  <Button
                    type="link"
                    size="small"
                    icon={
                      record.status === 'pending' ? (
                        <PlayCircleOutlined />
                      ) : (
                        <CheckOutlined />
                      )
                    }
                    style={{ color: advanceMeta.color }}
                  />
                </Tooltip>
              </Popconfirm>
            )}
            {canMutateConstructionWork(record, { canEdit, canDelete, isProjectManager: isPm }) &&
              record.status === 'completed' &&
              !record.converted_to_warranty && (
              <Tooltip title="Chuyển bảo hành">
                <Button
                  type="link"
                  size="small"
                  icon={<SafetyCertificateOutlined />}
                  style={{ color: '#1677ff' }}
                  onClick={() => onConvertToWarranty?.(record)}
                />
              </Tooltip>
            )}
            {canMutateConstructionWork(record, { canEdit, canDelete, isProjectManager: isPm }) && (
            <Tooltip title="Chỉnh sửa">
              <Button type="link" size="small" icon={<EditOutlined />} onClick={() => onEdit(record)} />
            </Tooltip>
            )}
            {canDelete && (
              <Popconfirm
                title="Xóa công việc thi công"
                description="Bạn có chắc chắn muốn xóa công việc thi công này?"
                onConfirm={() => onDelete(record.id)}
                okText="Xóa"
                cancelText="Hủy"
              >
                <Tooltip title="Xóa">
                  <Button type="link" size="small" danger icon={<DeleteOutlined />} />
                </Tooltip>
              </Popconfirm>
            )}
          </Space>
          )
        },
      },
    ],
    [users, pagination.current, pagination.pageSize, onView, onEdit, onDelete, onComplete, onConvertToWarranty, onOpenDocuments, canEdit, canDelete, isPm]
  )

  const pageData = useMemo(() => {
    const start = (pagination.current - 1) * pagination.pageSize
    return (data || []).slice(start, start + pagination.pageSize)
  }, [data, pagination.current, pagination.pageSize])

  const totalCount = data?.length || 0
  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))

  return (
    <>
      <Table
        className="construction-work-table dispatch-modern-table"
        columns={columns}
        dataSource={pageData}
        rowKey="id"
        loading={loading}
        locale={{
          emptyText: (
            <div className="dispatch-table-empty-state">
              <div className="dispatch-table-empty-title">Chưa có công việc thi công phù hợp bộ lọc</div>
              <div className="dispatch-table-empty-subtitle">Thử thay đổi tiêu chí lọc hoặc thêm công việc mới.</div>
            </div>
          ),
        }}
        size="middle"
        tableLayout="fixed"
        sticky={{ offsetHeader: stickyOffsetHeader }}
        rowClassName={(record) => `ant-table-row-status-${record.status || 'pending'}`}
        pagination={false}
        scroll={{ x: 1210 }}
      />
      <ListPaginationBar
        totalCount={totalCount}
        current={pagination.current}
        pageSize={pagination.pageSize}
        totalPages={totalPages}
        noun="công việc thi công"
        emptyLabel="Không có công việc thi công nào"
        pageSizeOptions={[10, 20, 50, 100]}
        onPageSizeChange={(size) => onPaginationChange({ current: 1, pageSize: size })}
        onPrev={() =>
          onPaginationChange({ current: Math.max(1, pagination.current - 1), pageSize: pagination.pageSize })
        }
        onNext={() =>
          onPaginationChange({
            current: Math.min(totalPages, pagination.current + 1),
            pageSize: pagination.pageSize,
          })
        }
      />
    </>
  )
}

export default ConstructionWorkList
