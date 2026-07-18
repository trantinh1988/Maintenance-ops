import { useRef } from 'react'
import { Empty } from 'antd'
import { FolderOutlined } from '@ant-design/icons'
import { countBuildingsInSubtree } from '../utils/treeHelpers'
import { getNextListItemId } from '../utils/listKeyboard'

/** Vertical category selector for Split-View. */
const CategoryColumn = ({
  categories = [],
  selectedCategoryId = null,
  onSelect,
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
              const isActive = selectedCategoryId === cat.id
              return (
                <li key={cat.id} role="option" aria-selected={isActive}>
                  <button
                    type="button"
                    ref={(el) => {
                      itemRefs.current[cat.id] = el
                    }}
                    className={`buildings-category-item${isActive ? ' is-active' : ''}`}
                    onClick={() => onSelect?.(cat.id)}
                    title={cat.name}
                    tabIndex={isActive || selectedCategoryId == null ? 0 : -1}
                  >
                    <FolderOutlined />
                    <span className="buildings-category-item__name">{cat.name}</span>
                    <span className="buildings-category-item__count">{count}</span>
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

export default CategoryColumn
