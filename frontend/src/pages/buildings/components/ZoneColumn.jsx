import { useRef } from 'react'
import { Empty } from 'antd'
import { EnvironmentOutlined } from '@ant-design/icons'
import { countBuildingsInSubtree } from '../utils/treeHelpers'
import { getNextListItemId } from '../utils/listKeyboard'

/** Vertical zone selector for Split-View. */
const ZoneColumn = ({
  zones = [],
  selectedZoneId = null,
  selectedCategoryId = null,
  onSelect,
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
              const isActive = selectedZoneId === zone.id
              return (
                <li key={zone.id} role="option" aria-selected={isActive}>
                  <button
                    type="button"
                    ref={(el) => {
                      itemRefs.current[zone.id] = el
                    }}
                    className={`buildings-zone-item${isActive ? ' is-active' : ''}`}
                    onClick={() => onSelect?.(zone.id)}
                    tabIndex={isActive || selectedZoneId == null ? 0 : -1}
                  >
                    <span className="buildings-zone-item__name">{zone.name}</span>
                    <span className="buildings-zone-item__count">({count})</span>
                  </button>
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
