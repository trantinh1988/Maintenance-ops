import { Button, Dropdown, Empty, Modal, Tag } from 'antd'
import {
  ContactsOutlined,
  DashboardOutlined,
  DeleteOutlined,
  EditOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  MoreOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'
import { STATE_META, maintenanceLine, toneColor } from '../../utils/healthModel'

/**
 * Card list mobile cho danh sách công trình (master list) — bố cục 2026-11-28:
 *   Tên (+ nhãn «Ngừng» khi ngừng) · Danh mục / Khu vực
 *   ● Tình trạng bảo trì · đợt · hạn (một dòng)
 *   Khách hàng · địa chỉ · hệ thống + NV phụ trách (mỗi dòng một biểu tượng)
 *   Chạm thẻ = Chi tiết; nút: Dashboard · Sửa · ⋯ (Xóa, hỏi xác nhận).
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

  const confirmDelete = (building) => {
    Modal.confirm({
      title: `Xóa công trình «${building.name}»?`,
      okText: 'Xóa',
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
      onOk: () => onDelete?.(building.id),
    })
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
        const place = zoneNameOf ? zoneNameOf(building) : selectionLabel || building.region

        return (
          <MaintenanceMobileCard
            key={building.id}
            borderColor={stateMeta ? toneColor(stateMeta.tone) : toneColor('neutral')}
            selected={selected}
            onClick={(e) => onRowClick?.(building, e)}
            actions={
              <>
                <Button type="text" size="small" icon={<DashboardOutlined />} onClick={() => onOpenDashboard?.(building)}>
                  Dashboard
                </Button>
                {canEdit && (
                  <Button
                    type="text"
                    size="small"
                    icon={<EditOutlined />}
                    onClick={() => onShowModal?.('building', building.parent ? { id: building.parent } : null, building)}
                  >
                    Sửa
                  </Button>
                )}
                {canDelete && (
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [{ key: 'delete', danger: true, icon: <DeleteOutlined />, label: 'Xóa công trình' }],
                      onClick: ({ domEvent }) => {
                        domEvent?.stopPropagation?.()
                        confirmDelete(building)
                      },
                    }}
                  >
                    <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thao tác khác"
                      onClick={(e) => e.stopPropagation()} />
                  </Dropdown>
                )}
              </>
            }
          >
            <div className="mnt-m-card-header">
              <span className="mnt-m-card-title">
                <HomeOutlined /> {building.name || '—'}
              </span>
              {!active && <Tag style={{ margin: 0 }}>Ngừng</Tag>}
            </div>
            {place && (
              <div className="mnt-m-card-subtitle">
                <EnvironmentOutlined /> {place}
              </div>
            )}
            {stateMeta && (
              <div className="buildings-m-health">
                <span className="buildings-state" style={{ '--tone': toneColor(stateMeta.tone) }}>
                  {stateMeta.label}
                </span>
                {line?.text && <span className="buildings-m-health__line">{line.text}</span>}
              </div>
            )}
            <div className="buildings-m-info">
              {building.customer && (
                <div className="buildings-m-info__row">
                  <ContactsOutlined />
                  <span>
                    <span className="buildings-m-info__label">Khách hàng:</span>{' '}
                    <span className="buildings-m-info__code">{building.customer.code}</span> {building.customer.name}
                  </span>
                </div>
              )}
              {building.address && (
                <div className="buildings-m-info__row">
                  <EnvironmentOutlined />
                  <span className="buildings-m-info__clamp">{building.address}</span>
                </div>
              )}
              <div className="buildings-m-info__row">
                <ToolOutlined />
                <span>
                  {systemCount} hệ thống
                  {building.responsible_user ? (
                    <>
                      <span className="buildings-m-info__sep">·</span>
                      <UserOutlined /> {building.responsible_user}
                    </>
                  ) : null}
                </span>
              </div>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default BuildingsMasterMobileList
