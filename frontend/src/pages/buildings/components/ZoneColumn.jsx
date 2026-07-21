import { useRef } from 'react'
import { Button, Empty, Modal, Popconfirm, Space, Tooltip } from 'antd'
import { DeleteOutlined, EditOutlined, EnvironmentOutlined } from '@ant-design/icons'
import { countBuildingsInSubtree } from '../utils/treeHelpers'
import { getNextListItemId } from '../utils/listKeyboard'

const countBuildingsInZone = (zone) => {
  if (!zone?.children?.length) return 0
  return zone.children.filter((child) => child?.building_type === 'building').length
}

/** Vertical zone selector for Split-View. */
const ZoneColumn = ({
  zones = [],
  selectedZoneId = null,
  selectedCategoryId = null,
  onSelect,
  onEdit,
  onDelete,
  canEdit = false,
  canDelete = false,
}) => {
  const itemRefs = useRef({})

  const handleKeyDown = (event) => {
    const nextId = getNextListItemId(event, {
      items: zones,
      selectedId: selectedZoneId,
    })
    if (nextId == null) return
    onSelect?.(nextId)
    requestAnimationFrame(() => itemRefs.current[nextId]?.focus?.())
  }

  const handleDeleteClick = (event, zone) => {
    event.stopPropagation()
    const buildingCount = countBuildingsInZone(zone)
    if (buildingCount > 0) {
      Modal.warning({
        title: 'Không thể xóa khu vực',
        content: `Khu vực "${zone.name}" còn ${buildingCount} công trình. Vui lòng xóa hết công trình trước.`,
        okText: 'Đóng',
      })
    }
  }

  return (
    <aside className="buildings-zone-column" onKeyDown={handleKeyDown}>
      <div className="buildings-column-header">
        <EnvironmentOutlined />
        <span>Khu vực</span>
      </div>
      <div className="buildings-column-body">
        {!selectedCategoryId ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="Chọn danh mục trước"
          />
        ) : zones.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có khu vực" />
        ) : (
          <ul className="buildings-zone-list" role="listbox" aria-label="Khu vực">
            {zones.map((zone) => {
              const count = countBuildingsInSubtree(zone)
              const buildingCount = countBuildingsInZone(zone)
              const isActive = selectedZoneId === zone.id
              const showActions = canEdit || canDelete
              return (
                <li
                  key={zone.id}
                  role="option"
                  aria-selected={isActive}
                  className={`buildings-nav-item${isActive ? ' is-active' : ''}`}
                >
                  <button
                    type="button"
                    ref={(el) => {
                      itemRefs.current[zone.id] = el
                    }}
                    className="buildings-zone-item"
                    onClick={() => onSelect?.(zone.id)}
                    tabIndex={isActive || selectedZoneId == null ? 0 : -1}
                  >
                    <span className="buildings-zone-item__name">{zone.name}</span>
                    <span className="buildings-zone-item__count">({count})</span>
                  </button>
                  {showActions && (
                    <Space
                      size={0}
                      className="buildings-nav-item__actions"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canEdit && (
                        <Tooltip title="Sửa">
                          <Button
                            type="text"
                            size="small"
                            icon={<EditOutlined />}
                            onClick={(e) => {
                              e.stopPropagation()
                              onEdit?.(zone)
                            }}
                          />
                        </Tooltip>
                      )}
                      {canDelete &&
                        (buildingCount > 0 ? (
                          <Tooltip title="Xóa">
                            <Button
                              type="text"
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              onClick={(e) => handleDeleteClick(e, zone)}
                            />
                          </Tooltip>
                        ) : (
                          <Popconfirm
                            title="Xác nhận xóa khu vực?"
                            description={`Xóa khu vực "${zone.name}"?`}
                            onConfirm={() => onDelete?.(zone.id)}
                            okText="Xóa"
                            okType="danger"
                            cancelText="Hủy"
                          >
                            <Tooltip title="Xóa">
                              <Button
                                type="text"
                                size="small"
                                danger
                                icon={<DeleteOutlined />}
                                onClick={(e) => e.stopPropagation()}
                              />
                            </Tooltip>
                          </Popconfirm>
                        ))}
                    </Space>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </aside>
  )
}

export default ZoneColumn
