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
import { STATE_META, maintenanceLine, toneColor } from '../../utils/healthModel'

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
  healthById = {},
  zoneNameOf = null,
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
        const health = healthById[building.id]
        const stateMeta = health && STATE_META[health.state]
        const line = maintenanceLine(health)

        return (
          <MaintenanceMobileCard
            key={building.id}
            borderColor={stateMeta ? toneColor(stateMeta.tone) : toneColor('neutral')}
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
            {(zoneNameOf || selectionLabel || building.region) && (
              <div className="mnt-m-card-subtitle">
                <EnvironmentOutlined /> {zoneNameOf ? zoneNameOf(building) : selectionLabel || building.region}
              </div>
            )}
            {stateMeta && (
              <div className="mnt-m-card-meta">
                <span className="buildings-state" style={{ '--tone': toneColor(stateMeta.tone) }}>
                  {stateMeta.label}
                </span>
                {line && <span>{line.text}</span>}
              </div>
            )}
            <div className="mnt-m-card-meta">
              {building.customer && <span>{building.customer.name}</span>}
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
