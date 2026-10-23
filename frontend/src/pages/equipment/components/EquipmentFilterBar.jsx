import { Badge, Button, Input, Space } from 'antd'
import { FilterOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons'

/**
 * Always-visible search + filter toggle + reset.
 * Xóa hàng loạt nằm ở <BulkBar> của trang. Presentation only — parent owns filter state and handlers.
 */
const EquipmentFilterBar = ({
  searchValue = '',
  onSearchChange,
  filterVisible = false,
  onToggleFilter,
  activeFilterCount = 0,
  onResetFilters,
}) => (
  <div className="equipment-filter-bar">
    <Input
      className="equipment-filter-bar__search"
      placeholder="Tìm kiếm theo tên, model, serial number..."
      prefix={<SearchOutlined />}
      value={searchValue}
      onChange={(e) => onSearchChange?.(e.target.value)}
      allowClear
    />

    <Space wrap className="equipment-filter-bar__actions" size="small">
      <Badge count={activeFilterCount} size="small" offset={[-2, 2]}>
        <Button
          icon={<FilterOutlined />}
          onClick={onToggleFilter}
          type={filterVisible ? 'primary' : 'default'}
          ghost={filterVisible}
        >
          Bộ lọc
        </Button>
      </Badge>

      {activeFilterCount > 0 && (
        <Button icon={<ReloadOutlined />} onClick={onResetFilters}>
          Đặt lại
        </Button>
      )}
    </Space>
  </div>
)

export default EquipmentFilterBar
