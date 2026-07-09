import { Button, Card, Col, DatePicker, Row, Select } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'

const { RangePicker } = DatePicker

const PeriodicFiltersCard = ({
  filters,
  onFiltersChange,
  getDefaultMaintenanceDateRange,
  getCategories,
  getZones,
  getZonesByCategory,
  getBuildingsByZone,
  getBuildingsByCategory,
  allBuildings,
  effectiveSystemTypes,
  availableDots,
}) => (
  <Card
    size="small"
    className="fade-in glass filter-row-horizontal dispatch-filter-card"
    style={{
      marginBottom: 0,
      borderRadius: 12,
      boxShadow: 'none',
      backgroundColor: '#f5f5f5',
    }}
  >
    <Row gutter={[12, 12]} align="middle" wrap={false}>
      <Col flex="1 1 0" style={{ minWidth: 140 }}>
        <div className="dispatch-filter-field">
          <div className="dispatch-filter-label">Khoảng ngày</div>
          <RangePicker
            placeholder={['Từ ngày', 'Đến ngày']}
            value={filters.date_range && filters.date_range.length === 2 ? [filters.date_range[0], filters.date_range[1]] : null}
            onChange={(dates) => onFiltersChange({ date_range: dates && dates.length === 2 ? dates : null })}
            style={{ width: '100%' }}
            size="small"
            format="DD/MM/YYYY"
          />
        </div>
      </Col>

      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <div className="dispatch-filter-field">
          <div className="dispatch-filter-label">Danh mục</div>
          <Select
            placeholder="Danh mục"
            allowClear
            value={filters.category}
            onChange={(value) => onFiltersChange({ category: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }
          >
            <Select.Option value="all">Tất cả</Select.Option>
            {getCategories().map((category) => (
              <Select.Option key={category.id} value={category.id}>
                {category.name}
              </Select.Option>
            ))}
          </Select>
        </div>
      </Col>

      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <div className="dispatch-filter-field">
          <div className="dispatch-filter-label">Khu vực</div>
          <Select
            placeholder="Khu vực"
            allowClear
            value={filters.zone}
            onChange={(value) => onFiltersChange({ zone: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }
          >
            <Select.Option value="all">Tất cả</Select.Option>
            {(filters.category ? getZonesByCategory(filters.category) : getZones()).map((zone) => (
              <Select.Option key={zone.id} value={zone.id}>
                {zone.name}
              </Select.Option>
            ))}
          </Select>
        </div>
      </Col>

      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <div className="dispatch-filter-field">
          <div className="dispatch-filter-label">Công trình</div>
          <Select
            placeholder="Công trình"
            allowClear
            value={filters.building}
            onChange={(value) => onFiltersChange({ building: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            optionFilterProp="label"
            filterOption={(input, option) =>
              (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
            }
          >
            <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
            {(filters.zone
              ? getBuildingsByZone(filters.zone)
              : filters.category
                ? getBuildingsByCategory(filters.category)
                : allBuildings
            ).map((building) => (
              <Select.Option key={building.id} value={building.id} label={building.name}>
                {building.name}
              </Select.Option>
            ))}
          </Select>
        </div>
      </Col>

      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <div className="dispatch-filter-field">
          <div className="dispatch-filter-label">Hệ thống</div>
          <Select
            placeholder="Hệ thống"
            allowClear
            value={filters.system_type}
            onChange={(value) => onFiltersChange({ system_type: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }
          >
            <Select.Option value="all">Tất cả</Select.Option>
            {effectiveSystemTypes.map((system) => (
              <Select.Option key={system.id} value={system.id}>
                {system.name}
              </Select.Option>
            ))}
          </Select>
        </div>
      </Col>

      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <div className="dispatch-filter-field">
          <div className="dispatch-filter-label">Đợt</div>
          <Select
            placeholder="Đợt"
            allowClear
            value={filters.dot}
            onChange={(value) => onFiltersChange({ dot: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }
          >
            <Select.Option value="all">Tất cả</Select.Option>
            {availableDots.map((dot) => (
              <Select.Option key={dot} value={dot}>
                Đợt {dot}
              </Select.Option>
            ))}
          </Select>
        </div>
      </Col>

      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <div className="dispatch-filter-field">
          <div className="dispatch-filter-label">Trạng thái</div>
          <Select
            placeholder="Trạng thái"
            allowClear
            value={filters.status}
            onChange={(value) => onFiltersChange({ status: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }
          >
            <Select.Option value="all">Tất cả</Select.Option>
            <Select.Option value="in_progress">Đang thực hiện</Select.Option>
            <Select.Option value="completed">Hoàn thành</Select.Option>
          </Select>
        </div>
      </Col>

      <Col flex="0 0 auto" className="reset-button-col dispatch-filter-reset-col">
        <Button
          className="dispatch-filter-reset-btn"
          icon={<ReloadOutlined />}
          onClick={() =>
            onFiltersChange({
              work_type: 'maintenance',
              category: null,
              zone: null,
              building: null,
              system_type: null,
              dot: null,
              status: null,
              search: '',
              date_range: getDefaultMaintenanceDateRange(),
            }, true)
          }
          size="small"
        >
          Đặt lại
        </Button>
      </Col>
    </Row>
  </Card>
)

export default PeriodicFiltersCard
