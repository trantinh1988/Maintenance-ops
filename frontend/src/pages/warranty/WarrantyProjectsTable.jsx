import { useMemo } from 'react'
import { Button, Popconfirm, Progress, Space, Table, Tag, Tooltip } from 'antd'
import {
  EditOutlined,
  DeleteOutlined,
  EyeOutlined,
  WarningOutlined,
  CloseCircleOutlined,
  SafetyCertificateOutlined,
  LinkOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  getDaysLeft,
  getDisplayStatus,
  getRowClassName,
  getWarrantyLabel,
  getWarrantyProgress,
  getWarrantyProgressColor,
} from './utils'

const renderStatusTag = (record) => {
  const status = getDisplayStatus(record.start_date, record.end_date)
  const icons = {
    expired: <CloseCircleOutlined />,
    expiring_soon: <WarningOutlined />,
    in_warranty: <SafetyCertificateOutlined />,
  }
  const icon = icons[status.key]
  return (
    <Tag color={status.color} icon={icon} className={`warranty-status-tag warranty-status-tag--${status.key}`}>
      {status.label}
    </Tag>
  )
}

const getTimelineTooltip = (startDate, endDate) => {
  const status = getDisplayStatus(startDate, endDate)
  const daysLeft = getDaysLeft(endDate)
  if (daysLeft == null) return null

  if (status.key === 'expired') {
    return `Đã hết bảo hành ${Math.abs(daysLeft)} ngày`
  }
  if (status.key === 'not_started') {
    const daysUntilStart = dayjs(startDate).startOf('day').diff(dayjs().startOf('day'), 'day')
    return daysUntilStart > 0 ? `Còn ${daysUntilStart} ngày đến khi bắt đầu BH` : status.label
  }
  if (daysLeft === 0) return 'Hết bảo hành hôm nay'
  return `Còn ${daysLeft} ngày bảo hành`
}

const hasSourceFiles = (record) =>
  Boolean(record?.source_project_id || record?.source_construction_work_id)

const WarrantyProjectsTable = ({
  dataSource,
  loading,
  pagination,
  onPaginationChange,
  onView,
  onEdit,
  onDelete,
  onOpenSourceFiles,
  canEdit = true,
  canDelete = true,
}) => {
  const columns = useMemo(
    () => [
      {
        title: 'STT',
        key: 'index',
        width: 56,
        fixed: 'left',
        render: (_, __, index) => {
          const start = (pagination.current - 1) * pagination.pageSize
          return start + index + 1
        },
      },
      {
        title: 'Mã',
        dataIndex: 'code',
        key: 'code',
        width: 140,
        fixed: 'left',
        render: (text, record) => {
          const linked = hasSourceFiles(record)
          return (
            <Space size={4}>
              {linked ? (
                <Tooltip title="Xem tài liệu từ nguồn">
                  <Button
                    type="link"
                    size="small"
                    style={{ padding: 0, height: 'auto', fontWeight: 600 }}
                    onClick={() => onOpenSourceFiles?.(record)}
                  >
                    {text}
                  </Button>
                </Tooltip>
              ) : (
                <span>{text}</span>
              )}
              {record.source_project_id ? (
                <Tooltip title="Nhận từ Quản lý dự án">
                  <LinkOutlined style={{ color: '#1677ff', fontSize: 12 }} />
                </Tooltip>
              ) : record.source_construction_work_id ? (
                <Tooltip title="Nhận từ Hạng mục nhỏ">
                  <LinkOutlined style={{ color: '#13c2c2', fontSize: 12 }} />
                </Tooltip>
              ) : null}
            </Space>
          )
        },
      },
      {
        title: 'Tên Công Trình',
        dataIndex: 'name',
        key: 'name',
        width: 200,
        ellipsis: true,
        render: (text, record) => {
          const status = getDisplayStatus(record.start_date, record.end_date)
          const isHighlight = status.key === 'expired' || status.key === 'expiring_soon'
          return (
            <span className={isHighlight ? 'warranty-name-highlight' : undefined} style={{ fontWeight: isHighlight ? 600 : 400 }}>
              {text}
            </span>
          )
        },
      },
      {
        title: 'Địa Chỉ',
        dataIndex: 'address',
        key: 'address',
        width: 180,
        ellipsis: true,
        render: (text) => text || '-',
      },
      {
        title: 'Timeline BH',
        key: 'timeline',
        width: 160,
        render: (_, record) => {
          const status = getDisplayStatus(record.start_date, record.end_date)
          const percent = getWarrantyProgress(record.start_date, record.end_date)
          const strokeColor = getWarrantyProgressColor(status.key)
          const tooltip = getTimelineTooltip(record.start_date, record.end_date)
          return (
            <Tooltip title={tooltip}>
              <div>
                <Progress
                  percent={percent}
                  size="small"
                  strokeColor={strokeColor}
                  showInfo={false}
                  className={status.key === 'expiring_soon' ? 'warranty-progress-pulse' : undefined}
                />
              </div>
            </Tooltip>
          )
        },
      },
      {
        title: 'Thời Gian BH',
        dataIndex: 'warranty_months',
        key: 'warranty_months',
        width: 110,
        render: (months) => getWarrantyLabel(months),
      },
      {
        title: 'Bắt Đầu',
        dataIndex: 'start_date',
        key: 'start_date',
        width: 105,
        render: (date) => (date ? dayjs(date).format('DD/MM/YYYY') : '-'),
      },
      {
        title: 'Kết Thúc',
        dataIndex: 'end_date',
        key: 'end_date',
        width: 105,
        render: (date, record) => {
          if (!date) return '-'
          const status = getDisplayStatus(record.start_date, record.end_date)
          const color = status.key === 'expired' ? '#ff4d4f' : status.key === 'expiring_soon' ? '#fa8c16' : undefined
          return (
            <span style={{ color, fontWeight: color ? 600 : 400 }}>
              {dayjs(date).format('DD/MM/YYYY')}
            </span>
          )
        },
      },
      {
        title: 'Trạng Thái',
        key: 'status',
        width: 150,
        render: (_, record) => renderStatusTag(record),
      },
      {
        title: 'Thao tác',
        key: 'actions',
        fixed: 'right',
        width: 120,
        render: (_, record) => (
          <div className="table-actions-cell">
            <Space size="small">
              <Tooltip title="Xem chi tiết">
                <Button type="link" icon={<EyeOutlined />} onClick={() => onView(record)} />
              </Tooltip>
              {canEdit && (
                <Tooltip title="Chỉnh sửa">
                  <Button type="link" icon={<EditOutlined />} onClick={() => onEdit(record)} />
                </Tooltip>
              )}
              {canDelete && (
                <Popconfirm
                  title="Xóa công trình bảo hành"
                  description="Bạn có chắc chắn muốn xóa công trình bảo hành này?"
                  onConfirm={() => onDelete(record.id)}
                  okText="Xóa"
                  cancelText="Hủy"
                >
                  <Tooltip title="Xóa">
                    <Button type="link" danger icon={<DeleteOutlined />} />
                  </Tooltip>
                </Popconfirm>
              )}
            </Space>
          </div>
        ),
      },
    ],
    [pagination.current, pagination.pageSize, onView, onEdit, onDelete, onOpenSourceFiles, canEdit, canDelete]
  )

  return (
    <div className="warranty-table-wrap">
      <Table
        rowKey="id"
        loading={loading}
        sticky
        dataSource={dataSource}
        columns={columns}
        rowClassName={getRowClassName}
        pagination={{
          ...pagination,
          total: dataSource.length,
          showSizeChanger: true,
          showTotal: (total, range) => `${range[0]}-${range[1]} / ${total} công trình`,
          pageSizeOptions: ['10', '20', '50', '100'],
        }}
        scroll={{ x: 1180, y: 'calc(var(--layout-content-min-height) - 320px)' }}
        onChange={(pag) => onPaginationChange(pag)}
      />
    </div>
  )
}

export default WarrantyProjectsTable
