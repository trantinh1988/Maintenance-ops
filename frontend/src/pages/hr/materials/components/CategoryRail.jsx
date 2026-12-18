import { useMemo } from 'react'
import { Dropdown, Modal, Tooltip } from 'antd'
import { AppstoreAddOutlined, DeleteOutlined, EditOutlined, MoreOutlined, PlusOutlined } from '@ant-design/icons'
import { UNCATEGORIZED_CATEGORY_ID, getCategoryColor } from '../constants'

/** Dòng loại cho cột trái: tổng / trong kho / đang mượn / còn lại (đang sửa, chờ thay). */
export function buildCategoryRailItems(categories = [], stats = null) {
  const list = (categories || [])
    .filter((c) => c.status !== 'inactive')
    .map((c, index) => {
      const inStock = c.in_stock_count ?? 0
      const exported = c.exported_count ?? 0
      const total = c.asset_count ?? inStock + exported
      return {
        id: c.id,
        name: c.name,
        total,
        inStock,
        exported,
        other: Math.max(0, total - inStock - exported),
        color: getCategoryColor(c.id, index)?.ink,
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
      other: Math.max(0, uncTotal - inStock - exported),
      color: 'var(--app-text-secondary)',
      uncategorized: true,
    })
  }
  return list
}

/** Thanh khả dụng: xanh lá = trong kho, xanh = đang mượn, cam = đang sửa / chờ thay. */
const StockBar = ({ item }) => {
  if (!item.total) return <div className="mat-rail-bar is-empty" />
  const pct = (n) => `${(n / item.total) * 100}%`
  return (
    <div className="mat-rail-bar" aria-hidden>
      {item.inStock > 0 && <span className="is-in" style={{ width: pct(item.inStock) }} />}
      {item.exported > 0 && <span className="is-out" style={{ width: pct(item.exported) }} />}
      {item.other > 0 && <span className="is-other" style={{ width: pct(item.other) }} />}
    </div>
  )
}

/**
 * Cột trái tab Kho thiết bị: chọn loại để xem thiết bị. Số liệu của loại chỉ hiện ở đây (một lần).
 * Thêm / sửa / xóa loại nằm trong menu ⋯, không lặp trên từng dòng.
 */
const CategoryRail = ({
  categories,
  stats,
  activeId,
  onSelect,
  canCreate,
  canEdit,
  canDelete,
  onAddCategory,
  onAddAsset,
  onEditCategory,
  onDeleteCategory,
}) => {
  const items = useMemo(() => buildCategoryRailItems(categories, stats), [categories, stats])
  const all = useMemo(
    () => ({
      total: stats?.total_active ?? items.reduce((s, i) => s + i.total, 0),
      inStock: stats?.in_stock ?? items.reduce((s, i) => s + i.inStock, 0),
      exported: stats?.exported ?? items.reduce((s, i) => s + i.exported, 0),
      other: stats?.exception ?? items.reduce((s, i) => s + i.other, 0),
    }),
    [items, stats],
  )

  const itemMenu = (item) => {
    const menu = []
    if (canCreate && !item.uncategorized) {
      menu.push({ key: 'add', icon: <PlusOutlined />, label: 'Thêm thiết bị vào loại', onClick: () => onAddAsset(item.id) })
    }
    if (canEdit && !item.uncategorized) {
      menu.push({
        key: 'edit',
        icon: <EditOutlined />,
        label: 'Sửa loại',
        onClick: () => onEditCategory({ category_id: item.id, name: item.name }),
      })
    }
    if (canDelete && !item.uncategorized) {
      menu.push({
        key: 'delete',
        icon: <DeleteOutlined />,
        danger: true,
        label: 'Xóa loại',
        onClick: () =>
          Modal.confirm({
            title: `Xóa loại «${item.name}»?`,
            content: item.total > 0 ? 'Loại còn thiết bị — cần xóa / chuyển hết thiết bị trước.' : 'Thao tác không hoàn tác.',
            okText: 'Xóa',
            okButtonProps: { danger: true },
            cancelText: 'Hủy',
            onOk: () => onDeleteCategory({ category_id: item.id }),
          }),
      })
    }
    return menu
  }

  const row = (item, { key, isAll = false } = {}) => {
    const active = isAll ? activeId == null || activeId === '' : activeId === item.id
    const menu = isAll ? [] : itemMenu(item)
    return (
      <div
        key={key}
        className={`mat-rail-item${active ? ' is-active' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => onSelect(isAll ? undefined : item.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onSelect(isAll ? undefined : item.id)
          }
        }}
      >
        <div className="mat-rail-item-top">
          {!isAll && <span className="mat-rail-dot" style={{ background: item.color }} aria-hidden />}
          <span className="mat-rail-name" title={item.name}>
            {item.name}
          </span>
          <Tooltip title={`${item.inStock} trong kho / ${item.total} thiết bị`}>
            <span className={`mat-rail-count${item.inStock === 0 && item.total > 0 ? ' is-none' : ''}`}>
              {item.inStock}/{item.total}
            </span>
          </Tooltip>
          {menu.length > 0 && (
            <Dropdown menu={{ items: menu }} trigger={['click']} placement="bottomRight">
              <button
                type="button"
                className="mat-rail-more"
                aria-label={`Thao tác loại ${item.name}`}
                onClick={(e) => e.stopPropagation()}
              >
                <MoreOutlined />
              </button>
            </Dropdown>
          )}
        </div>
        <StockBar item={item} />
      </div>
    )
  }

  return (
    <aside className="mat-rail">
      <div className="mat-rail-head">
        <span>Loại công cụ - dụng cụ</span>
        {canCreate && (
          <Tooltip title="Thêm loại công cụ - dụng cụ">
            <button type="button" className="mat-rail-add" onClick={onAddCategory} aria-label="Thêm loại công cụ - dụng cụ">
              <AppstoreAddOutlined />
            </button>
          </Tooltip>
        )}
      </div>
      <div className="mat-rail-list">
        {row({ ...all, name: 'Tất cả thiết bị' }, { key: 'all', isAll: true })}
        {items.map((item) => row(item, { key: item.id }))}
      </div>
      <div className="mat-rail-legend">
        <span><i className="is-in" />Trong kho</span>
        <span><i className="is-out" />Đang mượn</span>
        <span><i className="is-other" />Sửa / chờ thay</span>
      </div>
    </aside>
  )
}

export default CategoryRail
