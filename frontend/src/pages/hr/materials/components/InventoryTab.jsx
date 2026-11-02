import { useEffect, useMemo, useState } from 'react'
import { Badge, Button, Input, Select, Table } from 'antd'
import { FilterOutlined } from '@ant-design/icons'
import {
  LIFECYCLE_GROUP_EXCEPTION,
  LIFECYCLE_GROUP_EXPORTED,
  LIFECYCLE_LABELS,
  UNCATEGORIZED_CATEGORY_ID,
} from '../constants'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { buildInventoryColumns } from './inventoryColumns'
import InventoryBulkBar from './InventoryBulkBar'
import MaterialsStats from './MaterialsStats'
import FilterDrawer from './mobile/FilterDrawer'
import InventoryCardList from './mobile/InventoryCardList'

const LIFECYCLE_GROUPS = [LIFECYCLE_GROUP_EXPORTED, LIFECYCLE_GROUP_EXCEPTION]

/** Đang lọc theo trạng thái / tìm kiếm → tự sổ danh sách thiết bị trong loại */
function isStockScopeFilter(filters) {
  return (
    Boolean(filters?.lifecycle_status) ||
    LIFECYCLE_GROUPS.includes(filters?.lifecycle_group) ||
    Boolean(filters?.search)
  )
}

function countInventoryFilters(filters) {
  let n = 0
  if (filters.category_id != null && filters.category_id !== '') n += 1
  if (filters.lifecycle_status || filters.lifecycle_group) n += 1
  return n
}

function lifecycleSelectValue(filters) {
  if (LIFECYCLE_GROUPS.includes(filters.lifecycle_group)) return filters.lifecycle_group
  return filters.lifecycle_status
}

function applyLifecycleSelect(setFilters, value) {
  setFilters((f) => {
    if (LIFECYCLE_GROUPS.includes(value)) {
      return { ...f, lifecycle_group: value, lifecycle_status: undefined }
    }
    if (!value) {
      return { ...f, lifecycle_group: undefined, lifecycle_status: undefined }
    }
    return { ...f, lifecycle_status: value, lifecycle_group: undefined }
  })
}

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
  onCategoryStatClick,
  onAddAsset,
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
  // Cây nhẹ: không tự mở rộng — người dùng mở loại khi cần.
  // Riêng lọc Trong kho / Đã xuất: tự sổ hết loại đang hiện.
  const [expandedRowKeys, setExpandedRowKeys] = useState([])
  const [filterOpen, setFilterOpen] = useState(false)

  useEffect(() => {
    if (!isStockScopeFilter(filters) || loading) return
    const keys = (tableRows || [])
      .filter((r) => r.is_category)
      .map((r) => r.key)
    setExpandedRowKeys(keys)
  }, [
    filters.lifecycle_status,
    filters.lifecycle_group,
    filters.category_id,
    filters.search,
    tableRows,
    loading,
  ])

  const columns = useMemo(
    () =>
      buildInventoryColumns({
        canCreate,
        canEdit,
        canDelete,
        onAddAsset,
        onEditAsset,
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
      }),
    [
      canCreate,
      canEdit,
      canDelete,
      onAddAsset,
      onEditAsset,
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
    ]
  )

  const activeFilterCount = countInventoryFilters(filters)

  const categoryOptions = useMemo(() => {
    const opts = categories.map((c) => ({ value: c.id, label: c.name }))
    if ((stats?.uncategorized_total ?? 0) > 0) {
      opts.push({ value: UNCATEGORIZED_CATEGORY_ID, label: 'Chưa phân loại' })
    }
    return opts
  }, [categories, stats])

  const lifecycleOptions = useMemo(
    () => [
      { value: LIFECYCLE_GROUP_EXPORTED, label: 'Đang cho mượn (mọi loại xuất)' },
      { value: LIFECYCLE_GROUP_EXCEPTION, label: 'Cần xử lý (sửa chữa / chờ thay)' },
      ...Object.entries(LIFECYCLE_LABELS).map(([k, v]) => ({
        value: k,
        label: v.text,
      })),
    ],
    []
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

  const categoryStats = (
    <MaterialsStats categories={categories} stats={stats} filters={filters} onFilterChange={onCategoryStatClick} />
  )

  const clearInventoryFilters = () =>
    setFilters((f) => ({
      ...f,
      category_id: undefined,
      lifecycle_status: undefined,
      lifecycle_group: undefined,
    }))

  if (isMobile) {
    return (
      <>
        {categoryStats}
        <div className="materials-toolbar materials-toolbar--mobile">
          <Input.Search
            allowClear
            placeholder="Tìm loại / mã / tên / serial"
            className="materials-m-search"
            defaultValue={filters.search || undefined}
            onSearch={(v) => setFilters((f) => ({ ...f, search: v }))}
          />
          <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
            <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
              Lọc
            </Button>
          </Badge>
        </div>

        <FilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={activeFilterCount}
          onClear={clearInventoryFilters}
        >
          <div className="materials-filter-field">
            <label>Loại vật tư</label>
            <Select
              allowClear
              placeholder="Lọc loại"
              style={{ width: '100%' }}
              value={filters.category_id}
              onChange={(v) => setFilters((f) => ({ ...f, category_id: v }))}
              options={categoryOptions}
            />
          </div>
          <div className="materials-filter-field">
            <label>Trạng thái</label>
            <Select
              allowClear
              placeholder="Lọc trạng thái"
              style={{ width: '100%' }}
              value={lifecycleSelectValue(filters)}
              onChange={(v) => applyLifecycleSelect(setFilters, v)}
              options={lifecycleOptions}
            />
          </div>
        </FilterDrawer>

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

  return (
    <>
      {categoryStats}
      <div className="materials-toolbar">
        <Select
          allowClear
          placeholder="Lọc loại"
          style={{ width: 200 }}
          value={filters.category_id}
          onChange={(v) => setFilters((f) => ({ ...f, category_id: v }))}
          options={categoryOptions}
        />
        <Select
          allowClear
          placeholder="Lọc trạng thái"
          style={{ width: 200 }}
          value={lifecycleSelectValue(filters)}
          onChange={(v) => applyLifecycleSelect(setFilters, v)}
          options={lifecycleOptions}
        />
        <Input.Search
          allowClear
          placeholder="Tìm loại / mã / tên / serial"
          style={{ width: 260 }}
          onSearch={(v) => setFilters((f) => ({ ...f, search: v }))}
        />
      </div>
      {bulkBar}
      <Table
        className="materials-table"
        rowKey="key"
        loading={loading}
        columns={columns}
        dataSource={tableRows}
        size="middle"
        pagination={false}
        sticky={{ offsetHeader: 64 }}
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange: setExpandedRowKeys,
        }}
        rowClassName={(record) =>
          record.is_category ? 'materials-row-category' : ''
        }
        rowSelection={{
          selectedRowKeys: selectedAssetKeys,
          checkStrictly: true,
          onChange: (keys) => {
            setSelectedAssetKeys(keys.filter((k) => String(k).startsWith('asset-')))
          },
          getCheckboxProps: (record) => ({
            disabled: Boolean(record.is_category),
            style: record.is_category ? { display: 'none' } : undefined,
          }),
        }}
        scroll={{ x: 1110 }}
        locale={{ emptyText: 'Chưa có loại vật tư — hãy thêm «Máy Khoan», «Thang»…' }}
      />
    </>
  )
}

export default InventoryTab
