import { useMemo, useState } from 'react'
import { Badge, Button, Input, Select, Table } from 'antd'
import { FilterOutlined } from '@ant-design/icons'
import { LIFECYCLE_LABELS } from '../constants'
import { useIsMobile } from '../../../../hooks/useIsMobile'
import { buildInventoryColumns } from './inventoryColumns'
import FilterDrawer from './mobile/FilterDrawer'
import InventoryCardList from './mobile/InventoryCardList'

function countInventoryFilters(filters) {
  let n = 0
  if (filters.category_id != null) n += 1
  if (filters.lifecycle_status) n += 1
  return n
}

const InventoryTab = ({
  filters,
  setFilters,
  categories,
  loading,
  tableRows,
  selectedAssetKeys,
  setSelectedAssetKeys,
  selectedAssets,
  canCreate,
  canEdit,
  canDelete,
  onEditSelected,
  onDeleteSelected,
  onAddAsset,
  onEditCategory,
  onDeleteCategory,
  onOpenCheckout,
  onOpenCheckin,
  onOpenTransfer,
  onLifecycleAction,
  onOpenAssetHistory,
  onUpdateNotes,
}) => {
  const isMobile = useIsMobile()
  // Cây nhẹ: không tự mở rộng — người dùng mở loại khi cần.
  const [expandedRowKeys, setExpandedRowKeys] = useState([])
  const [filterOpen, setFilterOpen] = useState(false)

  const columns = useMemo(
    () =>
      buildInventoryColumns({
        canCreate,
        canEdit,
        canDelete,
        selectedAssets,
        onEditSelected,
        onDeleteSelected,
        onAddAsset,
        onEditCategory,
        onDeleteCategory,
        onOpenCheckout,
        onOpenCheckin,
        onOpenTransfer,
        onLifecycleAction,
        onOpenAssetHistory,
        onUpdateNotes,
      }),
    [
      canCreate,
      canEdit,
      canDelete,
      selectedAssets,
      onEditSelected,
      onDeleteSelected,
      onAddAsset,
      onEditCategory,
      onDeleteCategory,
      onOpenCheckout,
      onOpenCheckin,
      onOpenTransfer,
      onLifecycleAction,
      onOpenAssetHistory,
      onUpdateNotes,
    ]
  )

  const activeFilterCount = countInventoryFilters(filters)

  const categoryOptions = categories.map((c) => ({ value: c.id, label: c.name }))
  const lifecycleOptions = Object.entries(LIFECYCLE_LABELS).map(([k, v]) => ({
    value: k,
    label: v.text,
  }))

  if (isMobile) {
    return (
      <>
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
          onClear={() =>
            setFilters((f) => ({
              ...f,
              category_id: undefined,
              lifecycle_status: undefined,
            }))
          }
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
              value={filters.lifecycle_status}
              onChange={(v) => setFilters((f) => ({ ...f, lifecycle_status: v }))}
              options={lifecycleOptions}
            />
          </div>
        </FilterDrawer>

        <InventoryCardList
          loading={loading}
          tableRows={tableRows}
          selectedAssetKeys={selectedAssetKeys}
          setSelectedAssetKeys={setSelectedAssetKeys}
          selectedAssets={selectedAssets}
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          onEditSelected={onEditSelected}
          onDeleteSelected={onDeleteSelected}
          onAddAsset={onAddAsset}
          onEditCategory={onEditCategory}
          onDeleteCategory={onDeleteCategory}
          onOpenCheckout={onOpenCheckout}
          onOpenCheckin={onOpenCheckin}
          onOpenTransfer={onOpenTransfer}
          onLifecycleAction={onLifecycleAction}
          onOpenAssetHistory={onOpenAssetHistory}
          onUpdateNotes={onUpdateNotes}
        />
      </>
    )
  }

  return (
    <>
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
          value={filters.lifecycle_status}
          onChange={(v) => setFilters((f) => ({ ...f, lifecycle_status: v }))}
          options={lifecycleOptions}
        />
        <Input.Search
          allowClear
          placeholder="Tìm loại / mã / tên / serial"
          style={{ width: 260 }}
          onSearch={(v) => setFilters((f) => ({ ...f, search: v }))}
        />
      </div>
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
