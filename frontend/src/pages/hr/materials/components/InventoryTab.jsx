import { useMemo } from 'react'
import { Button, Empty, Table } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import FilterBar from '../../../../components/filters/FilterBar'
import {
  LIFECYCLE_GROUP_EXCEPTION,
  LIFECYCLE_GROUP_EXPORTED,
  LIFECYCLE_LABELS,
} from '../constants'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { buildInventoryColumns } from './inventoryColumns'
import InventoryBulkBar from './InventoryBulkBar'
import CategoryRail, { buildCategoryRailItems } from './CategoryRail'
import InventoryCardList from './mobile/InventoryCardList'

const LIFECYCLE_GROUPS = [LIFECYCLE_GROUP_EXPORTED, LIFECYCLE_GROUP_EXCEPTION]

const LIFECYCLE_OPTIONS = [
  { value: 'in_stock', label: 'Trong kho' },
  { value: LIFECYCLE_GROUP_EXPORTED, label: 'Đang cho mượn (mọi loại xuất)' },
  { value: LIFECYCLE_GROUP_EXCEPTION, label: 'Cần xử lý (sửa chữa / chờ thay)' },
  ...Object.entries(LIFECYCLE_LABELS)
    .filter(([k]) => k !== 'in_stock')
    .map(([k, v]) => ({ value: k, label: v.text })),
]

function lifecycleSelectValue(filters) {
  if (LIFECYCLE_GROUPS.includes(filters.lifecycle_group)) return filters.lifecycle_group
  return filters.lifecycle_status
}

function lifecyclePatch(value) {
  if (LIFECYCLE_GROUPS.includes(value)) return { lifecycle_group: value, lifecycle_status: undefined }
  return { lifecycle_status: value || undefined, lifecycle_group: undefined }
}

/**
 * Tab Kho thiết bị.
 * Máy tính: trái = loại (số trong kho / tổng + thanh khả dụng), phải = thiết bị của loại đang chọn (bảng phẳng).
 * Chọn nhiều → BulkBar Xuất kho / Nhận trả / Xóa. Mobile: thẻ gom theo loại.
 */
const InventoryTab = ({
  filters,
  setFilters,
  categories,
  stats,
  loading,
  tableRows,
  selectedAssetKeys,
  setSelectedAssetKeys,
  selectedAssets,
  canCreate,
  canEdit,
  canDelete,
  onBulkCheckout,
  onBulkCheckin,
  onDeleteAssets,
  onEditAsset,
  onAddAsset,
  onAddCategory,
  onEditCategory,
  onDeleteCategory,
  onOpenCheckout,
  onOpenCheckin,
  onOpenTransfer,
  onOpenExtend,
  onLifecycleAction,
  onOpenAssetHistory,
  onToggleLocationLock,
  onUpdateNotes,
}) => {
  const isMobile = useIsMobile()
  const activeCategoryId = filters.category_id
  const showCategory = activeCategoryId == null || activeCategoryId === ''

  const assets = useMemo(() => (tableRows || []).flatMap((cat) => cat.children || []), [tableRows])

  const railItems = useMemo(() => buildCategoryRailItems(categories, stats), [categories, stats])
  const activeCategory = railItems.find((c) => c.id === activeCategoryId) || null

  const columns = useMemo(
    () =>
      buildInventoryColumns({
        canEdit,
        showCategory,
        onEditAsset,
        onOpenCheckout,
        onOpenCheckin,
        onOpenTransfer,
        onOpenExtend,
        onLifecycleAction,
        onOpenAssetHistory,
        onToggleLocationLock,
        onUpdateNotes,
      }),
    [
      canEdit,
      showCategory,
      onEditAsset,
      onOpenCheckout,
      onOpenCheckin,
      onOpenTransfer,
      onOpenExtend,
      onLifecycleAction,
      onOpenAssetHistory,
      onToggleLocationLock,
      onUpdateNotes,
    ],
  )

  const selectCategory = (id) => {
    setSelectedAssetKeys([])
    setFilters((f) => ({ ...f, category_id: id }))
  }

  const filterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: filters.search || '',
        onChange: (v) => setFilters((f) => ({ ...f, search: v })),
        placeholder: 'Tìm mã / tên / serial',
      }}
      fields={[
        {
          key: 'category',
          label: 'Loại',
          hidden: !isMobile,
          value: filters.category_id,
          onChange: (v) => selectCategory(v ?? undefined),
          options: railItems.map((c) => ({ value: c.id, label: c.name })),
          width: 170,
        },
        {
          key: 'lifecycle',
          label: 'Trạng thái',
          value: lifecycleSelectValue(filters),
          onChange: (v) => setFilters((f) => ({ ...f, ...lifecyclePatch(v) })),
          options: LIFECYCLE_OPTIONS,
          width: 170,
        },
      ]}
      onReset={() =>
        setFilters((f) => ({
          ...f,
          search: '',
          lifecycle_status: undefined,
          lifecycle_group: undefined,
          ...(isMobile ? { category_id: undefined } : {}),
        }))
      }
      summary={loading ? '' : `${assets.length} thiết bị`}
    />
  )

  const bulkBar = (
    <InventoryBulkBar
      selectedAssets={selectedAssets}
      canEdit={canEdit}
      canDelete={canDelete}
      onClear={() => setSelectedAssetKeys([])}
      onCheckout={onBulkCheckout}
      onCheckin={onBulkCheckin}
      onEdit={onEditAsset}
      onDelete={onDeleteAssets}
    />
  )

  if (isMobile) {
    return (
      <>
        {filterBar}
        {bulkBar}
        <InventoryCardList
          loading={loading}
          filters={filters}
          tableRows={tableRows}
          selectedAssetKeys={selectedAssetKeys}
          setSelectedAssetKeys={setSelectedAssetKeys}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          onAddAsset={onAddAsset}
          onEditCategory={onEditCategory}
          onDeleteCategory={onDeleteCategory}
          onOpenCheckout={onOpenCheckout}
          onOpenCheckin={onOpenCheckin}
          onOpenTransfer={onOpenTransfer}
          onLifecycleAction={onLifecycleAction}
          onOpenAssetHistory={onOpenAssetHistory}
          onToggleLocationLock={onToggleLocationLock}
          onUpdateNotes={onUpdateNotes}
        />
      </>
    )
  }

  const canAddHere = canCreate && activeCategory && !activeCategory.uncategorized

  return (
    <div className="mat-inv">
      <CategoryRail
        categories={categories}
        stats={stats}
        activeId={activeCategoryId}
        onSelect={selectCategory}
        canCreate={canCreate}
        canEdit={canEdit}
        canDelete={canDelete}
        onAddCategory={onAddCategory}
        onAddAsset={onAddAsset}
        onEditCategory={onEditCategory}
        onDeleteCategory={onDeleteCategory}
      />
      <section className="mat-inv-main">
        <header className="mat-inv-head">
          <div className="mat-inv-title">
            <strong>{activeCategory ? activeCategory.name : 'Tất cả thiết bị'}</strong>
            {activeCategory && (
              <span className="mat-inv-sub">
                {activeCategory.inStock} trong kho · {activeCategory.exported} đang mượn
                {activeCategory.other ? ` · ${activeCategory.other} sửa / chờ thay` : ''}
              </span>
            )}
          </div>
          {canAddHere && (
            <Button size="small" icon={<PlusOutlined />} onClick={() => onAddAsset(activeCategory.id)}>
              Thêm thiết bị vào loại
            </Button>
          )}
        </header>
        {filterBar}
        {bulkBar}
        <Table
          className="materials-table"
          rowKey="key"
          loading={loading}
          columns={columns}
          dataSource={assets}
          size="middle"
          pagination={assets.length > 100 ? { pageSize: 100, showSizeChanger: false } : false}
          sticky={{ offsetHeader: 64 }}
          rowClassName={(r) => (r.is_overdue ? 'materials-row-overdue' : '')}
          rowSelection={{
            selectedRowKeys: selectedAssetKeys,
            onChange: (keys) => setSelectedAssetKeys(keys),
          }}
          scroll={{ x: 1150 }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  railItems.length
                    ? 'Không có thiết bị khớp bộ lọc'
                    : 'Chưa có loại công cụ - dụng cụ — hãy thêm «Máy Khoan», «Thang»…'
                }
              />
            ),
          }}
        />
      </section>
    </div>
  )
}

export default InventoryTab
