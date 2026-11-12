import { Button, Checkbox, Empty, Spin, Tag } from 'antd'
import { EditOutlined, HomeOutlined, ToolOutlined } from '@ant-design/icons'
import { getEquipmentStatusLabel } from '../../equipmentReportData'
import MaintenanceMobileCard from '../../../Maintenance/components/mobile/MaintenanceMobileCard'

const STATUS_BORDER = {
  active: 'var(--c-tx-52c41a)',
  error: '#ff4d4f',
  maintenance: '#faad14',
  warranty: 'var(--c-tx-13c2c2)',
  inactive: 'var(--c-bg-bfbfbf)',
}

const STATUS_TAG = {
  active: 'success',
  error: 'error',
  maintenance: 'warning',
  warranty: 'cyan',
  inactive: 'default',
}

const getZoneName = (buildingsTree, buildingId) => {
  if (!buildingsTree || !buildingId) return null
  const walk = (nodes) => {
    if (!Array.isArray(nodes)) return null
    for (const node of nodes) {
      if (node.building_type === 'zone' && node.children) {
        if (node.children.some((c) => c.id === buildingId && c.building_type === 'building')) {
          return node.name
        }
      }
      if (node.children) {
        const found = walk(node.children)
        if (found) return found
      }
    }
    return null
  }
  return walk(buildingsTree)
}

const EquipmentMobileList = ({
  items = [],
  loading = false,
  buildingsTree = [],
  selectedRowKeys = [],
  setSelectedRowKeys,
  canEdit,
  canDelete,
  onOpenDetail,
  onEdit,
}) => {
  if (loading && items.length === 0) {
    return (
      <div className="mnt-m-loading">
        <Spin />
      </div>
    )
  }

  if (!items.length) {
    return <Empty description="Không có thiết bị nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
  }

  return (
    <div className="mnt-m-card-list">
      {items.map((record) => {
        const status = record.status || 'active'
        const selected = selectedRowKeys.includes(record.id)
        const zoneName = getZoneName(buildingsTree, record.building)

        return (
          <MaintenanceMobileCard
            key={record.id}
            borderColor={STATUS_BORDER[status] || 'var(--app-border-strong)'}
            selected={selected}
            onClick={() => onOpenDetail?.(record)}
            actions={
              canEdit && (
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={(e) => {
                    e.stopPropagation()
                    onEdit?.(record)
                  }}
                >
                  Sửa
                </Button>
              )
            }
          >
            <div className="mnt-m-card-top">
              {canDelete && (
                <Checkbox
                  className="mnt-m-card-check"
                  checked={selected}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setSelectedRowKeys?.((prev) =>
                      checked ? [...prev, record.id] : prev.filter((id) => id !== record.id)
                    )
                  }}
                />
              )}
              <div className="mnt-m-card-main">
                <div className="mnt-m-card-header">
                  <span className="mnt-m-card-title">{record.name || '—'}</span>
                  <Tag color={STATUS_TAG[status] || 'default'} style={{ margin: 0 }}>
                    {getEquipmentStatusLabel(status)}
                  </Tag>
                </div>
                <div className="mnt-m-card-subtitle">
                  <HomeOutlined /> {record.building_name || '—'}
                </div>
                <div className="mnt-m-card-meta">
                  <span>
                    <ToolOutlined /> {record.system_type_name || '—'}
                    {zoneName ? ` · ${zoneName}` : ''}
                  </span>
                  <span>
                    {[
                      record.model ? `Model: ${record.model}` : null,
                      `SL: ${record.quantity || 1}`,
                      record.size ? `KT: ${record.size}` : null,
                      record.diameter ? `Ø: ${record.diameter}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
              </div>
            </div>
          </MaintenanceMobileCard>
        )
      })}
    </div>
  )
}

export default EquipmentMobileList
