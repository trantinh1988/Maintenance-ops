import { Badge, Button, Input, Popconfirm, Space } from 'antd'
import { DeleteOutlined, FilterOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'

/**
 * Always-visible search + filter toggle + reset + optional bulk-delete.
 * Presentation only — parent owns filter state and handlers.
 */
const EquipmentFilterBar = ({
  searchValue = '',
  onSearchChange,
  filterVisible = false,
  onToggleFilter,
  activeFilterCount = 0,
  onResetFilters,
  selectedCount = 0,
  canDelete = false,
  onDeleteSelected,
  deleteLoading = false,
}) => (
  <div className="equipment-filter-bar">
    <Input
      className="equipment-filter-bar__search"
      placeholder="Tìm kiếm theo tên, model, serial number..."
      prefix={<SearchOutlined />}
      value={searchValue}
      onChange={(e) => onSearchChange?.(e.target.value)}
      allowClear
      size="large"
    />

    <Space wrap className="equipment-filter-bar__actions" size="small">
      <Badge count={activeFilterCount} size="small" offset={[-2, 2]}>
        <Button
          icon={<FilterOutlined />}
          onClick={onToggleFilter}
          className={
            filterVisible
              ? 'page-pill-btn page-pill-btn-filter page-pill-btn-filter-active btn-ripple'
              : 'page-pill-btn page-pill-btn-filter btn-ripple'
          }
        >
          Bộ lọc
        </Button>
      </Badge>

      {activeFilterCount > 0 && (
        <Button icon={<ReloadOutlined />} onClick={onResetFilters}>
          Đặt lại
        </Button>
      )}

      {canDelete && selectedCount > 0 && (
        <Popconfirm
          title="Xác nhận xóa"
          description={`Bạn có chắc chắn muốn xóa ${selectedCount} thiết bị đã chọn?`}
          onConfirm={onDeleteSelected}
          okText="Xóa"
          okType="danger"
          cancelText="Hủy"
        >
          <Button danger icon={<DeleteOutlined />} loading={deleteLoading}>
            Xóa đã chọn ({selectedCount})
          </Button>
        </Popconfirm>
      )}
    </Space>
  </div>
)

export default EquipmentFilterBar
