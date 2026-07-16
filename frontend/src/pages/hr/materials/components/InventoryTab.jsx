import { useMemo, useState } from 'react'
import { Input, Select, Table } from 'antd'
import { LIFECYCLE_LABELS } from '../constants'
import { buildInventoryColumns } from './inventoryColumns'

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
  // Cây nhẹ: không tự mở rộng — người dùng mở loại khi cần.
  const [expandedRowKeys, setExpandedRowKeys] = useState([])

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

  return (
    <>
      <div className="materials-toolbar">
        <Select
          allowClear
          placeholder="Lọc loại"
          style={{ width: 200 }}
          value={filters.category_id}
          onChange={(v) => setFilters((f) => ({ ...f, category_id: v }))}
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
        />
        <Select
          allowClear
          placeholder="Lọc trạng thái"
          style={{ width: 200 }}
          value={filters.lifecycle_status}
          onChange={(v) => setFilters((f) => ({ ...f, lifecycle_status: v }))}
          options={Object.entries(LIFECYCLE_LABELS).map(([k, v]) => ({
            value: k,
            label: v.text,
          }))}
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
