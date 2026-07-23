import { Button, Col, Row, Select, Tag } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'

const filterOption = (input, option) =>
  (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0

/**
 * Grouped filter panel + active filter chips.
 * Presentation only — cascade/reset logic stays in parent via onFilterChange.
 */
const EquipmentFilterPanel = ({
  visible = false,
  filters = {},
  categories = [],
  zones = [],
  buildings = [],
  systemTypes = [],
  activeTags = [],
  onFilterChange,
  onResetFilters,
  onClearTag,
}) => {
  if (!visible && activeTags.length === 0) return null

  return (
    <div className="equipment-filter-panel-wrap">
      {activeTags.length > 0 && (
        <div className="equipment-active-chips" aria-label="Bộ lọc đang áp dụng">
          {activeTags.map((tag) => (
            <Tag
              key={tag.key}
              closable
              onClose={(e) => {
                e.preventDefault()
                onClearTag?.(tag)
              }}
            >
              {tag.label}
            </Tag>
          ))}
          <Button type="link" size="small" onClick={onResetFilters}>
            Xóa tất cả
          </Button>
        </div>
      )}

      {visible && (
        <div className="equipment-filter-panel fade-in">
          <div className="equipment-filter-group">
            <div className="equipment-filter-group__title">Vị trí</div>
            <Row gutter={[12, 12]}>
              <Col xs={24} sm={12} md={8}>
                <label className="equipment-filter-label">Danh mục</label>
                <Select
                  placeholder="Tất cả danh mục"
                  allowClear
                  value={filters.category}
                  onChange={(value) => onFilterChange?.('category', value)}
                  style={{ width: '100%' }}
                  showSearch
                  filterOption={filterOption}
                  options={[
                    { value: 'all', label: 'Tất cả' },
                    ...categories.map((c) => ({ value: c.id, label: c.name })),
                  ]}
                />
              </Col>
              <Col xs={24} sm={12} md={8}>
                <label className="equipment-filter-label">Khu vực</label>
                <Select
                  placeholder="Tất cả khu vực"
                  allowClear
                  value={filters.zone}
                  onChange={(value) => onFilterChange?.('zone', value)}
                  style={{ width: '100%' }}
                  showSearch
                  filterOption={filterOption}
                  options={[
                    { value: 'all', label: 'Tất cả' },
                    ...zones.map((z) => ({ value: z.id, label: z.name })),
                  ]}
                />
              </Col>
              <Col xs={24} sm={12} md={8}>
                <label className="equipment-filter-label">Công trình</label>
                <Select
                  mode="multiple"
                  placeholder="Chọn 1 hoặc nhiều công trình"
                  allowClear
                  value={
                    Array.isArray(filters.building)
                      ? filters.building
                      : filters.building
                        ? [filters.building]
                        : []
                  }
                  onChange={(value) => onFilterChange?.('building', value)}
                  style={{ width: '100%' }}
                  showSearch
                  filterOption={filterOption}
                  maxTagCount="responsive"
                  options={buildings.map((b) => ({ value: b.id, label: b.name }))}
                />
              </Col>
            </Row>
          </div>

          <div className="equipment-filter-group">
            <div className="equipment-filter-group__title">Phân loại</div>
            <Row gutter={[12, 12]} align="bottom">
              <Col xs={24} sm={12} md={10}>
                <label className="equipment-filter-label">Hệ thống</label>
                <Select
                  mode="multiple"
                  placeholder="Chọn 1 hoặc nhiều hệ thống"
                  allowClear
                  value={
                    Array.isArray(filters.system_type)
                      ? filters.system_type
                      : filters.system_type
                        ? [filters.system_type]
                        : []
                  }
                  onChange={(value) => onFilterChange?.('system_type', value)}
                  style={{ width: '100%' }}
                  showSearch
                  filterOption={filterOption}
                  maxTagCount="responsive"
                  options={systemTypes.map((st) => ({
                    value: st.id,
                    label: st.name || st.code,
                  }))}
                />
              </Col>
              <Col xs={24} sm={12} md={8}>
                <label className="equipment-filter-label">Trạng thái</label>
                <Select
                  placeholder="Tất cả trạng thái"
                  allowClear
                  value={filters.status}
                  onChange={(value) => onFilterChange?.('status', value)}
                  style={{ width: '100%' }}
                  showSearch
                  filterOption={filterOption}
                  options={[
                    { value: 'all', label: 'Tất cả' },
                    { value: 'active', label: 'Hoạt động' },
                    { value: 'inactive', label: 'Ngừng' },
                    { value: 'error', label: 'Lỗi' },
                    { value: 'maintenance', label: 'Bảo trì' },
                    { value: 'warranty', label: 'Còn bảo hành' },
                  ]}
                />
              </Col>
              <Col xs={24} sm={12} md={6}>
                <Button
                  icon={<ReloadOutlined />}
                  onClick={onResetFilters}
                  block
                  className="equipment-filter-reset-btn"
                >
                  Đặt lại
                </Button>
              </Col>
            </Row>
          </div>
        </div>
      )}
    </div>
  )
}

export default EquipmentFilterPanel
