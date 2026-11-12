import { useMemo } from 'react'
import {
  getCategoryColor,
  LIFECYCLE_GROUP_EXPORTED,
  UNCATEGORIZED_CATEGORY_ID,
} from '../constants'

/**
 * Strip card theo loại thiết bị — mỗi card lồng 2 ô: Kho | Đã xuất.
 * Click card / ô nhỏ → lọc danh sách (toggle nếu chọn lại cùng phạm vi).
 */
const MaterialsStats = ({ categories, stats, filters, onFilterChange }) => {
  const cards = useMemo(() => {
    const list = (categories || [])
      .filter((c) => c.status !== 'inactive')
      .map((c, index) => {
        const palette = getCategoryColor(c.id, index)
        const inStock = c.in_stock_count ?? 0
        const exported = c.exported_count ?? 0
        return {
          id: c.id,
          name: c.name,
          total: c.asset_count ?? inStock + exported,
          inStock,
          exported,
          color: palette?.ink || 'var(--c-tx-0f766e)',
        }
      })

    const uncTotal = stats?.uncategorized_total ?? 0
    if (uncTotal > 0) {
      const inStock = stats?.uncategorized_in_stock ?? 0
      const exported = stats?.uncategorized_exported ?? 0
      list.push({
        id: UNCATEGORIZED_CATEGORY_ID,
        name: 'Chưa phân loại',
        total: uncTotal,
        inStock,
        exported,
        color: 'var(--app-text-secondary)',
        uncategorized: true,
      })
    }
    return list
  }, [categories, stats])

  const activeCategoryId = filters?.category_id
  const activeScope = filters?.lifecycle_group === LIFECYCLE_GROUP_EXPORTED
    ? 'exported'
    : filters?.lifecycle_status === 'in_stock'
      ? 'in_stock'
      : !filters?.lifecycle_status && !filters?.lifecycle_group
        ? 'all'
        : null

  if (!cards.length) return null

  return (
    <div className="materials-stats materials-category-stats">
      {cards.map((card) => {
        const isActive = activeCategoryId === card.id
        const scopeAll = isActive && activeScope === 'all'
        const scopeIn = isActive && activeScope === 'in_stock'
        const scopeOut = isActive && activeScope === 'exported'

        return (
          <div
            key={card.id}
            className={`materials-cat-stat${isActive ? ' is-active' : ''}${card.uncategorized ? ' is-uncategorized' : ''}`}
            style={{ '--cat-accent': card.color }}
            role="button"
            tabIndex={0}
            onClick={() => onFilterChange?.(card.id, 'all')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onFilterChange?.(card.id, 'all')
              }
            }}
          >
            <div className={`materials-cat-stat-title${scopeAll ? ' is-selected' : ''}`}>
              {card.name} ({card.total})
            </div>
            <div className="materials-cat-stat-minis">
              <button
                type="button"
                className={`materials-cat-mini materials-cat-mini--in${scopeIn ? ' is-selected' : ''}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onFilterChange?.(card.id, 'in_stock')
                }}
              >
                <span className="materials-cat-mini-label">Kho</span>
                <span className="materials-cat-mini-value">{card.inStock}</span>
              </button>
              <button
                type="button"
                className={`materials-cat-mini materials-cat-mini--out${scopeOut ? ' is-selected' : ''}`}
                onClick={(e) => {
                  e.stopPropagation()
                  onFilterChange?.(card.id, 'exported')
                }}
              >
                <span className="materials-cat-mini-label">Đã xuất</span>
                <span className="materials-cat-mini-value">{card.exported}</span>
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default MaterialsStats
