import { useMemo } from 'react'
import { Table, Button, Space, Tag, Tooltip, Popconfirm } from 'antd'
import {
  EditOutlined,
  DeleteOutlined,
  HomeOutlined,
  ToolOutlined,
  UserOutlined,
  EyeOutlined,
  TeamOutlined,
  CalendarOutlined,
} from '@ant-design/icons'
import {
  collectEmployeeNames,
  formatDateRange,
  formatEmployeeCountLabel,
  getConstructionStatusColor,
  getConstructionStatusLabel,
} from '../../../utils/constructionWorkDisplayUtils'
import { useModulePermission } from '../../../hooks/useModulePermission'

const CELL_STYLE = { display: 'inline-flex', alignItems: 'center', gap: 4, maxWidth: '100%' }

const ConstructionWorkList = ({
  data,
  users,
  loading,
  pagination,
  stickyOffsetHeader = 0,
  onPaginationChange,
  onView,
  onEdit,
  onDelete,
}) => {
  const { canEdit, canDelete } = useModulePermission('assignments_construction')
  const columns = useMemo(
    () => [
      {
        title: 'STT',
        key: 'index',
        width: 52,
        align: 'center',
        fixed: 'left',
        render: (_, __, index) => {
          const start = (pagination.current - 1) * pagination.pageSize
          return start + index + 1
        },
      },
      {
        title: 'Tên công việc',
        dataIndex: 'name',
        key: 'name',
        width: '18%',
        ellipsis: true,
        render: (text) => (
          <Tooltip title={text || '-'}>
            <span className="construction-work-cell-ellipsis" style={{ fontWeight: 600 }}>
              {text || '-'}
            </span>
          </Tooltip>
        ),
      },
      {
        title: 'Công trình',
        dataIndex: 'building_name',
        key: 'building_name',
        width: '14%',
        ellipsis: true,
        render: (text) => (
          <Tooltip title={text || '-'}>
            <span style={CELL_STYLE}>
              <HomeOutlined style={{ color: '#1677ff', flexShrink: 0 }} />
              <span className="construction-work-cell-ellipsis">{text || '-'}</span>
            </span>
          </Tooltip>
        ),
      },
      {
        title: 'Hệ thống',
        dataIndex: 'system',
        key: 'system',
        width: '12%',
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
        width: '20%',
        ellipsis: true,
        render: (_, record) => {
          const label = formatDateRange(record.start_date, record.end_date)
          return (
            <Tooltip title={label}>
              <span style={CELL_STYLE}>
                <CalendarOutlined style={{ color: '#fa8c16', flexShrink: 0 }} />
                <span className="construction-work-cell-ellipsis">{label}</span>
              </span>
            </Tooltip>
          )
        },
      },
      {
        title: 'Người phụ trách',
        dataIndex: 'leader_name',
        key: 'leader',
        width: '12%',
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
        width: '10%',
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
        width: 110,
        fixed: 'right',
        align: 'center',
        render: (_, record) => (
          <Space size={0}>
            <Tooltip title="Xem chi tiết">
              <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => onView(record)} />
            </Tooltip>
            {canEdit && (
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
        ),
      },
    ],
    [users, pagination, onView, onEdit, onDelete, canEdit, canDelete]
  )

  return (
    <Table
      className="construction-work-table dispatch-modern-table"
      columns={columns}
      dataSource={data}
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
      pagination={{
        current: pagination.current,
        pageSize: pagination.pageSize,
        total: data.length,
        showSizeChanger: true,
        showQuickJumper: true,
        pageSizeOptions: ['10', '20', '50', '100'],
        showTotal: (total, range) => `${range[0]}-${range[1]} của ${total} công việc thi công`,
        onChange: (page, pageSize) => {
          onPaginationChange({ current: page, pageSize: pageSize || pagination.pageSize })
        },
        onShowSizeChange: (_current, size) => {
          onPaginationChange({ current: 1, pageSize: size })
        },
      }}
      scroll={{ x: 1100 }}
    />
  )
}

export default ConstructionWorkList
