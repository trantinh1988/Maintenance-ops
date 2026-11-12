import { Table, Button, Space, Badge, Tag, Tooltip, Popconfirm } from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import DepartmentsMobileList from '../../hr/components/mobile/DepartmentsMobileList'
import '../../Maintenance/maintenance.css'

/**
 * Tab "Phòng ban" — quản lý danh sách phòng ban.
 *
 * Component được thiết kế ĐỘC LẬP để dễ dàng tái sử dụng trong module HR.
 *
 * Props:
 *   departments - array  ({ id, name, description, status, employee_count })
 *   onAdd()              - mở modal thêm phòng ban
 *   onEdit(dept)         - mở modal sửa
 *   onDelete(dept)       - xóa phòng ban (parent kiểm tra in-use trước khi gọi API)
 */
const DepartmentTab = ({
  departments,
  onAdd,
  onEdit,
  onDelete,
  canCreate = true,
  canEdit = true,
  canDelete = true,
}) => {
  const isMobile = useIsMobile()

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      align: 'center',
      render: (_, __, index) => index + 1,
    },
    {
      title: 'Tên phòng ban',
      dataIndex: 'name',
      key: 'name',
      render: (name) => <span style={{ fontWeight: 500 }}>{name}</span>,
    },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
      render: (text) => text || <span style={{ color: '#bbb' }}>—</span>,
      ellipsis: true,
    },
    {
      title: 'Số nhân viên',
      dataIndex: 'employee_count',
      key: 'employee_count',
      width: 120,
      align: 'center',
      render: (count) => (
        <Badge
          count={count || 0}
          showZero
          style={{ backgroundColor: count > 0 ? '#52c41a' : 'var(--c-bg-d9d9d9)' }}
        />
      ),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      render: (status) => (
        <Tag color={status === 'active' ? 'success' : 'default'}>
          {status === 'active' ? 'Hoạt động' : 'Ngừng'}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 120,
      render: (_, record) => (
        <Space size="small">
          {canEdit && (
            <Tooltip title="Sửa">
              <Button type="link" icon={<EditOutlined />} onClick={() => onEdit(record)} size="small" />
            </Tooltip>
          )}
          {canDelete && (
            <Popconfirm
              title="Xóa phòng ban này?"
              description="Chỉ xóa được khi không có nhân viên nào thuộc phòng ban"
              onConfirm={() => onDelete(record)}
              okText="Xóa"
              cancelText="Hủy"
            >
              <Tooltip title="Xóa">
                <Button type="link" danger icon={<DeleteOutlined />} size="small" />
              </Tooltip>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ]

  if (isMobile) {
    return (
      <div>
        <div className="mnt-m-toolbar">
          <div className="mnt-m-toolbar-row">
            {canCreate && (
              <Tooltip title="Thêm">
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={onAdd}
                  className="mnt-m-btn-icon mnt-m-btn-add"
                  aria-label="Thêm"
                />
              </Tooltip>
            )}
          </div>
        </div>
        <DepartmentsMobileList
          items={departments}
          canEdit={canEdit}
          canDelete={canDelete}
          onEdit={onEdit}
          onDelete={onDelete}
        />
      </div>
    )
  }

  return (
    <div>
      <div
        style={{
          marginBottom: 16,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div style={{ fontSize: 13, color: 'var(--app-gray-666)' }}>
          Quản lý danh sách phòng ban — dùng khi tạo nhân viên
        </div>
        {canCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={onAdd}
            className="page-pill-btn page-pill-btn-add btn-ripple"
          >
            Thêm phòng ban
          </Button>
        )}
      </div>

      <Table
        columns={columns}
        dataSource={departments}
        rowKey="id"
        pagination={{
          pageSize: 15,
          showSizeChanger: true,
          showTotal: (t) => `Tổng ${t} phòng ban`,
        }}
      />
    </div>
  )
}

export default DepartmentTab
