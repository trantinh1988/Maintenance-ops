import { Table, Button, Space, Badge, Tag, Tooltip, Popconfirm } from 'antd'
import { PlusOutlined, EditOutlined, DeleteOutlined } from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import RolesMobileList from '../components/mobile/RolesMobileList'
import '../../Maintenance/maintenance.css'

/**
 * Tab "Vai trò" — quản lý vai trò và phân quyền.
 * Ở lại trang /users (không chuyển sang HR module).
 *
 * Props:
 *   roles         - array  ({ id, code, name, color, description, permissions })
 *   users         - array  (chỉ user tab Quản trị — không gồm hồ sơ Nhân viên)
 *   onAdd()       - mở modal thêm vai trò
 *   onEdit(role)  - mở modal sửa
 *   onDelete(role)- xóa vai trò (parent kiểm tra in-use trước khi gọi API)
 */
const RoleTab = ({
  roles,
  users,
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
      title: 'Mã vai trò',
      dataIndex: 'code',
      key: 'code',
    },
    {
      title: 'Tên vai trò',
      dataIndex: 'name',
      key: 'name',
      render: (text, record) => (
        <Space>
          <Tag color={record.color}>{text}</Tag>
        </Space>
      ),
    },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
    },
    {
      title: 'Số người dùng',
      key: 'userCount',
      render: (_, record) => {
        const count = (users || []).filter((u) => u.role === record.code).length
        return <Badge count={count} showZero style={{ backgroundColor: '#52c41a' }} />
      },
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
              title="Bạn có chắc chắn muốn xóa vai trò này?"
              description="Chỉ có thể xóa vai trò khi không có người dùng nào sử dụng"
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
              <Tooltip title="Thêm vai trò">
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={onAdd}
                  className="mnt-m-btn-icon mnt-m-btn-add"
                  aria-label="Thêm vai trò"
                />
              </Tooltip>
            )}
          </div>
        </div>

        <RolesMobileList
          items={roles}
          users={users}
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
        <div style={{ fontSize: 13, color: '#666' }}>
          Quản lý các vai trò và quyền trong hệ thống
        </div>
        {canCreate && (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={onAdd}
            className="page-pill-btn page-pill-btn-add btn-ripple"
          >
            Thêm vai trò
          </Button>
        )}
      </div>

      <Table
        columns={columns}
        dataSource={roles}
        rowKey="id"
        pagination={{
          pageSize: 10,
          showSizeChanger: true,
          showTotal: (total) => `Tổng ${total} vai trò`,
        }}
      />
    </div>
  )
}

export default RoleTab
