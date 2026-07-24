import { Button, Empty, Popconfirm, Tag } from 'antd'
import {
  DashboardOutlined,
  DeleteOutlined,
  EditOutlined,
  EnvironmentOutlined,
  EyeOutlined,
  HomeOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

/**
 * Card list mobile cho danh sách công trình (master list).
 * Tap card → chi tiết; actions: Dashboard / Sửa / Xóa.
 */
const BuildingsMasterMobileList = ({
  items = [],
  selectedBuildingId = null,
  selectionLabel = '',
  emptyDescription = 'Không có công trình',
  canEdit = false,
  canDelete = false,
  canCreate = false,
  showEmptyCreate = false,
  onRowClick,
  onShowModal,
  onDelete,
  onOpenDashboard,
  onAddBuilding,
}) => {
  if (!items.length) {
    return (
      <Empty description={emptyDescription} image={Empty.PRESENTED_IMAGE_SIMPLE}>
        {canCreate && showEmptyCreate && (
          <Button type="primary" onClick={onAddBuilding}>
            Thêm công trình đầu tiên
          </Button>
        )}
      </Empty>
    )
  }

  return (
    <div className="mnt-m-card-list buildings-m-card-list">
      {items.map((building) => {
        const active = building.status === 'active'
        const selected = selectedBuildingId === building.id
        const systemCount = Array.isArray(building.system_types) ? building.system_types.length : 0

        return (
          <MaintenanceMobileCard
            key={building.id}
            borderColor={active ? '#52c41a' : '#bfbfbf'}
            selected={selected}
            onClick={(e) => onRowClick?.(building, e)}
            actions={
              <>
                <Button
                  type="text"
                  size="small"
                  icon={<EyeOutlined />}
                  onClick={() => onRowClick?.(building, null)}
                >
                  Chi tiết
                </Button>
                <Button
                  type="text"
                  size="small"
                  icon={<DashboardOutlined />}
                  onClick={() => onOpenDashboard?.(building)}
                >
                  Dashboard
                </Button>
                {canEdit && (
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() =>
                      onShowModal?.(
                        'building',
                        building.parent ? { id: building.parent } : null,
                        building
                      )
                    }
                  >
                    Sửa
                  </Button>
                )}
                {canDelete && (
                  <Popconfirm
                    title="Xác nhận xóa?"
                    onConfirm={() => onDelete?.(building.id)}
                    okType="danger"
                  >
                    <Button type="text" size="small" danger icon={<DeleteOutlined />}>
                      Xóa
                    </Button>
                  </Popconfirm>
                )}
              </>
            }
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <HomeOutlined /> {building.name || '—'}
              </span>
              <Tag color={active ? 'success' : 'default'} style={{ margin: 0 }}>
                {active ? 'Hoạt động' : 'Ngừng'}
              </Tag>
            </div>
            {(selectionLabel || building.region) && (
              <div className="mnt-m-card-subtitle">
                <EnvironmentOutlined /> {selectionLabel || building.region}
              </div>
            )}
            <div className="mnt-m-card-meta">
              {building.address && <span>{building.address}</span>}
              <span>
                <ToolOutlined /> {systemCount} hệ thống
                {building.responsible_user ? ` · ${building.responsible_user}` : ''}
              </span>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default BuildingsMasterMobileList
