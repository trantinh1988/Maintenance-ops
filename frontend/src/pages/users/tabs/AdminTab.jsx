import { Table, Button, Empty, Space, Avatar, Tag, Tooltip, Popconfirm, Pagination } from 'antd'
import { UserOutlined, PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import AdminUsersMobileList from '../components/mobile/AdminUsersMobileList'
import '../../Maintenance/maintenance.css'

/**
 * Tab "Quản trị" — hiển thị danh sách tài khoản quản trị viên.
 * Ở lại trang /users (không chuyển sang HR module).
 *
 * Props:
 *   users              - array  (adminUsers đã lọc sẵn)
 *   loading            - boolean
 *   pagination         - { current, pageSize }
 *   onPaginationChange - fn({ current, pageSize })
 *   roles              - array  (để render màu + nhãn vai trò)
 *   onAdd()            - mở modal tạo mới quản trị viên
 *   onEdit(user)       - mở modal sửa
 *   onDelete(userId)   - xóa user
 */
const AdminTab = ({
  users,
  loading,
  pagination,
  onPaginationChange,
  roles,
  onAdd,
  onEdit,
  onDelete,
  canCreate = true,
  canEdit = true,
  canDelete = true,
}) => {
  const isMobile = useIsMobile()
  const getRoleColor = (code) => roles.find((r) => r.code === code)?.color || 'default'
  const getRoleLabel = (code) => roles.find((r) => r.code === code)?.name || code

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 60,
      align: 'center',
      render: (_, __, index) => (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Người dùng',
      key: 'user',
      render: (_, record) => (
        <Space>
          <Avatar icon={<UserOutlined />} style={{ backgroundColor: '#667eea' }} />
          <div>
            <div style={{ fontWeight: 500 }}>{record.full_name || record.username}</div>
            {record.username && (
              <div style={{ fontSize: 12, color: '#999' }}>{record.username}</div>
            )}
          </div>
        </Space>
      ),
    },
    {
      title: 'Email',
      dataIndex: 'email',
      key: 'email',
      render: (t) => t || '-',
    },
    {
      title: 'Vai trò',
      dataIndex: 'role',
      key: 'role',
      render: (role) => <Tag color={getRoleColor(role)}>{getRoleLabel(role)}</Tag>,
    },
    {
      title: 'Phòng ban',
      dataIndex: 'department',
      key: 'department',
      render: (t) => t || '-',
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status) => (
        <Tag color={status === 'active' ? 'success' : 'default'}>
          {status === 'active' ? 'Hoạt động' : 'Ngừng'}
        </Tag>
      ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      render: (_, record) => (
        <Space size="small">
          {canEdit && (
            <Tooltip title="Sửa">
              <Button type="link" icon={<EditOutlined />} onClick={() => onEdit(record)} size="small" />
            </Tooltip>
          )}
          {canDelete && (
            <Popconfirm
              title="Bạn có chắc chắn muốn xóa người dùng này?"
              onConfirm={() => onDelete(record.id)}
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
    const start = (pagination.current - 1) * pagination.pageSize
    const pageItems = users.slice(start, start + pagination.pageSize)

    return (
      <div>
        <div className="mnt-m-toolbar">
          <div className="mnt-m-toolbar-row">
            {canCreate && (
              <Tooltip title="Thêm quản trị viên">
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={onAdd}
                  className="mnt-m-btn-icon mnt-m-btn-add"
                  aria-label="Thêm quản trị viên"
                />
              </Tooltip>
            )}
          </div>
        </div>

        <AdminUsersMobileList
          items={pageItems}
          loading={loading}
          roles={roles}
          canEdit={canEdit}
          canDelete={canDelete}
          onEdit={onEdit}
          onDelete={onDelete}
        />

        {users.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
            <Pagination
              size="small"
              current={pagination.current}
              pageSize={pagination.pageSize}
              total={users.length}
              showSizeChanger
              pageSizeOptions={[10, 20, 50]}
              onChange={(page, pageSize) =>
                onPaginationChange({ current: page, pageSize: pageSize || pagination.pageSize })
              }
            />
          </div>
        )}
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
        <div style={{ fontSize: 13, color: '#666' }}>
          Danh sách tài khoản quản trị viên dùng để đăng nhập App
        </div>
        {canCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            className="users-tab-add-btn equipment-tab-btn equipment-tab-btn-add btn-ripple"
            onClick={onAdd}
          >
            Thêm quản trị viên
          </Button>
        )}
      </div>

      {users.length > 0 ? (
        <Table
          columns={columns}
          dataSource={users}
          rowKey="id"
          loading={loading}
          pagination={{
            current: pagination.current,
            pageSize: pagination.pageSize,
            showSizeChanger: true,
            showTotal: (total) => `Tổng ${total} quản trị viên`,
            onChange: (page, pageSize) =>
              onPaginationChange({ current: page, pageSize: pageSize || 20 }),
            onShowSizeChange: (_, size) =>
              onPaginationChange({ current: 1, pageSize: size }),
          }}
        />
      ) : (
        <Empty description="Không có quản trị viên nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
      )}
    </div>
  )
}

export default AdminTab
