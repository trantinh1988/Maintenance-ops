import { Link } from 'react-router-dom'
import { Button, Empty, Popconfirm, Space, Tag, Tooltip } from 'antd'
import {
  CalendarOutlined,
  CloseOutlined,
  DashboardOutlined,
  DeleteOutlined,
  EditOutlined,
  EnvironmentOutlined,
  HomeOutlined,
} from '@ant-design/icons'
import BuildingMaintenancePanel from './BuildingMaintenancePanel'

const BuildingDetailPanel = ({
  building = null,
  open = false,
  onClose,
  onEdit,
  onDelete,
  onOpenDashboard,
  canEdit = false,
  canDelete = false,
  showHeader = true,
  health = null,
  healthLoading = false,
  onOpenPlans,
}) => {
  if (!open) return null

  if (!building) {
    return (
      <aside className="buildings-detail-panel">
        {showHeader && (
          <div className="buildings-detail-panel__header">
            <span>Chi tiết công trình</span>
            <Button type="text" size="small" icon={<CloseOutlined />} onClick={onClose} />
          </div>
        )}
        <div className="buildings-detail-panel__body">
          <Empty description="Chọn một công trình để xem chi tiết" />
        </div>
      </aside>
    )
  }

  const systemTypes = Array.isArray(building.system_types) ? building.system_types : []

  return (
    <aside className="buildings-detail-panel">
      {showHeader && (
        <div className="buildings-detail-panel__header">
          <Space>
            <HomeOutlined />
            <span className="buildings-detail-panel__title">{building.name}</span>
          </Space>
          <Button type="text" size="small" icon={<CloseOutlined />} onClick={onClose} />
        </div>
      )}

      <div className="buildings-detail-panel__body">
        <div className="buildings-detail-panel__section">
          {/* Mã KH thay mã công trình (người dùng chốt 2026-11-28: chỉ hiển thị, mã công trình giữ nguyên) */}
          <div className="buildings-detail-panel__row">
            <span className="buildings-detail-panel__label">Mã KH</span>
            {building.customer ? (
              <Tag style={{ margin: 0, fontFamily: 'monospace' }}>{building.customer.code}</Tag>
            ) : <span style={{ color: 'var(--app-text-45)' }}>Chưa gắn khách hàng</span>}
          </div>
          {building.customer && (
            <div className="buildings-detail-panel__row">
              <span className="buildings-detail-panel__label">Khách hàng</span>
              <Link to={`/customers/${building.customer.id}`}>{building.customer.name}</Link>
            </div>
          )}
          <div className="buildings-detail-panel__row">
            <span className="buildings-detail-panel__label">Địa chỉ</span>
            <span>{building.address || '-'}</span>
          </div>
          {building.region && (
            <div className="buildings-detail-panel__row">
              <span className="buildings-detail-panel__label">Khu vực</span>
              <Tag icon={<EnvironmentOutlined />} color="cyan">
                {building.region}
              </Tag>
            </div>
          )}
          <div className="buildings-detail-panel__row">
            <span className="buildings-detail-panel__label">Trạng thái</span>
            <Tag color={building.status === 'active' ? 'success' : 'default'}>
              {building.status === 'active' ? 'Hoạt động' : 'Ngừng'}
            </Tag>
          </div>
          <div className="buildings-detail-panel__row">
            <span className="buildings-detail-panel__label">NV phụ trách</span>
            <span>{building.responsible_user || '-'}</span>
          </div>
          <div className="buildings-detail-panel__row">
            <span className="buildings-detail-panel__label">Mã công trình</span>
            <span style={{ color: 'var(--app-text-45)', fontFamily: 'monospace', fontSize: 12 }}>{building.code || '-'}</span>
          </div>
          {systemTypes.length > 0 && (
            <div className="buildings-detail-panel__row">
              <span className="buildings-detail-panel__label">Hệ thống KT</span>
              <Space size={[4, 4]} wrap>
                {systemTypes.map((st) => (
                  <Tag key={st.id || st.code}>{st.name || st.code}</Tag>
                ))}
              </Space>
            </div>
          )}
        </div>

        <BuildingMaintenancePanel building={building} health={health} loading={healthLoading} />
      </div>

      <div className="buildings-detail-panel__footer">
        <Space wrap>
          {onOpenPlans && health?.systems?.length > 0 && (
            <Button icon={<CalendarOutlined />} onClick={() => onOpenPlans(building)}>
              Kế hoạch
            </Button>
          )}
          {onOpenDashboard && (
            <Tooltip title="Mở trang Dashboard đầy đủ">
              <Button
                type="primary"
                icon={<DashboardOutlined />}
                onClick={() => onOpenDashboard(building)}
              >
                Dashboard
              </Button>
            </Tooltip>
          )}
          {canEdit && onEdit && (
            <Button icon={<EditOutlined />} onClick={() => onEdit(building)}>
              Sửa
            </Button>
          )}
          {canDelete && onDelete && (
            <Popconfirm
              title="Xác nhận xóa?"
              description="Xóa công trình này?"
              onConfirm={() => onDelete(building)}
              okType="danger"
              okText="Xóa"
            >
              <Button danger icon={<DeleteOutlined />}>
                Xóa
              </Button>
            </Popconfirm>
          )}
        </Space>
      </div>
    </aside>
  )
}

export default BuildingDetailPanel
