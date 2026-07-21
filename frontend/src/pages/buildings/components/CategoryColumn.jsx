import { useRef } from 'react'
import { Button, Empty, Modal, Popconfirm, Space, Tooltip } from 'antd'
import { DeleteOutlined, EditOutlined, FolderOutlined } from '@ant-design/icons'
import { countBuildingsInSubtree } from '../utils/treeHelpers'
import { getNextListItemId } from '../utils/listKeyboard'

const countZonesInCategory = (category) => {
  if (!category?.children?.length) return 0
  return category.children.filter((child) => child?.building_type === 'zone').length
}

/** Vertical category selector for Split-View. */
const CategoryColumn = ({
  categories = [],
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
      items: categories,
      selectedId: selectedCategoryId,
    })
    if (nextId == null) return
    onSelect?.(nextId)
    requestAnimationFrame(() => itemRefs.current[nextId]?.focus?.())
  }

  const handleDeleteClick = (event, cat) => {
    event.stopPropagation()
    const zoneCount = countZonesInCategory(cat)
    if (zoneCount > 0) {
      Modal.warning({
        title: 'Không thể xóa danh mục',
        content: `Danh mục "${cat.name}" còn ${zoneCount} khu vực. Vui lòng xóa hết khu vực trước.`,
        okText: 'Đóng',
      })
      return
    }
  }

  return (
    <aside className="buildings-category-column" onKeyDown={handleKeyDown}>
      <div className="buildings-column-header">
        <FolderOutlined />
        <span>Danh mục</span>
      </div>
      <div className="buildings-column-body">
        {categories.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có danh mục" />
        ) : (
          <ul className="buildings-category-list" role="listbox" aria-label="Danh mục">
            {categories.map((cat) => {
              const count = countBuildingsInSubtree(cat)
              const zoneCount = countZonesInCategory(cat)
              const isActive = selectedCategoryId === cat.id
              const showActions = canEdit || canDelete
              return (
                <li
                  key={cat.id}
                  role="option"
                  aria-selected={isActive}
                  className={`buildings-nav-item${isActive ? ' is-active' : ''}`}
                >
                  <button
                    type="button"
                    ref={(el) => {
                      itemRefs.current[cat.id] = el
                    }}
                    className="buildings-category-item"
                    onClick={() => onSelect?.(cat.id)}
                    title={cat.name}
                    tabIndex={isActive || selectedCategoryId == null ? 0 : -1}
                  >
                    <FolderOutlined />
                    <span className="buildings-category-item__name">{cat.name}</span>
                    <span className="buildings-category-item__count">{count}</span>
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
                              onEdit?.(cat)
                            }}
                          />
                        </Tooltip>
                      )}
                      {canDelete &&
                        (zoneCount > 0 ? (
                          <Tooltip title="Xóa">
                            <Button
                              type="text"
                              size="small"
                              danger
                              icon={<DeleteOutlined />}
                              onClick={(e) => handleDeleteClick(e, cat)}
                            />
                          </Tooltip>
                        ) : (
                          <Popconfirm
                            title="Xác nhận xóa danh mục?"
                            description={`Xóa danh mục "${cat.name}"?`}
                            onConfirm={() => onDelete?.(cat.id)}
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

export default CategoryColumn
