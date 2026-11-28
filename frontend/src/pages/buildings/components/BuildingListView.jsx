import { Button, Card, Empty, Popconfirm, Space, Tag, Tooltip } from 'antd'
import {
  DashboardOutlined,
  DeleteOutlined,
  EditOutlined,
} from '@ant-design/icons'
import { getTypeColor, getTypeIcon, getTypeLabel } from '../utils/typeHelpers'

const BuildingListView = ({
  buildings = [],
  onRowClick,
  onShowModal,
  onDelete,
  onOpenDashboard,
  canEdit,
  canDelete,
}) => {
  if (!buildings.length) {
    return (
      <Card>
        <Empty description="Chưa có công trình nào" />
      </Card>
    )
  }

  return (
    <Card>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {buildings.map((building) => (
          <div
            key={building.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              padding: '12px 16px',
              background: 'var(--app-fill-quaternary)',
              borderRadius: 8,
              borderLeft: `3px solid ${getTypeColor(building.building_type)}`,
              cursor: building.building_type === 'building' ? 'pointer' : 'default',
            }}
            onClick={(e) => onRowClick(building, e)}
          >
            <Space style={{ flex: 1 }}>
              {getTypeIcon(building.building_type)}
              {building.building_type === 'building' ? (
                <>
                  {building.customer && (
                    <Tooltip title={`Mã KH · ${building.customer.name}`}>
                      <Tag style={{ fontFamily: 'monospace' }}>{building.customer.code}</Tag>
                    </Tooltip>
                  )}
                  <Tag>{building.responsible_user || '-'}</Tag>
                </>
              ) : (
                <Tag style={{ fontFamily: 'monospace' }}>{building.code}</Tag>
              )}
              <span style={{ fontWeight: 500 }}>{building.name}</span>
              <Tag color={getTypeColor(building.building_type)}>
                {getTypeLabel(building.building_type)}
              </Tag>
              {building.region && <Tag color="cyan">{building.region}</Tag>}
              {building.address && <span style={{ color: '#999' }}>{building.address}</span>}
            </Space>
            <Space>
              {!['category', 'zone'].includes(building.building_type) && (
                <Tag color={building.status === 'active' ? 'success' : 'default'}>
                  {building.status === 'active' ? 'Hoạt động' : 'Ngừng'}
                </Tag>
              )}
              {building.building_type === 'building' && (
                <Button
                  size="small"
                  type="primary"
                  icon={<DashboardOutlined />}
                  onClick={() => onOpenDashboard(building)}
                >
                  Dashboard
                </Button>
              )}
              {canEdit && (
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() =>
                    onShowModal(
                      building.building_type,
                      building.parent ? { id: building.parent } : null,
                      building
                    )
                  }
                />
              )}
              {canDelete && (
                <Popconfirm title="Xác nhận xóa?" onConfirm={() => onDelete(building.id)} okType="danger">
                  <Button size="small" danger icon={<DeleteOutlined />} />
                </Popconfirm>
              )}
            </Space>
          </div>
        ))}
      </div>
    </Card>
  )
}

export default BuildingListView
