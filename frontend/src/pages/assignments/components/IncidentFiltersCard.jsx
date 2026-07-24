import { Button, Card, Col, Row, Select } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'

const IncidentFiltersCard = ({
  filters,
  users,
  onFiltersChange,
  getCategories,
  getZones,
  getZonesByCategory,
  getBuildingsByZone,
  getBuildingsByCategory,
  allBuildings,
  effectiveSystemTypes,
  bare = false,
}) => {
  const fieldClass = bare ? 'mnt-m-filter-field' : 'dispatch-filter-field'
  const Label = bare
    ? ({ children }) => <label>{children}</label>
    : ({ children }) => <div className="dispatch-filter-label">{children}</div>
  const colProps = bare
    ? { span: 24 }
    : { flex: '1 1 0', style: { minWidth: 0 } }

  const fields = (
    <Row gutter={[12, 12]} align="middle" wrap={bare || false}>
      <Col {...colProps}>
        <div className={fieldClass}>
          <Label>Danh mục</Label>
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

      <Col {...colProps}>
        <div className={fieldClass}>
          <Label>Khu vực</Label>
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

      <Col {...colProps}>
        <div className={fieldClass}>
          <Label>Công trình</Label>
          <Select
            placeholder="Công trình"
            allowClear
            value={filters.building}
            onChange={(value) => onFiltersChange({ building: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }
          >
            <Select.Option value="all">Tất cả</Select.Option>
            {(filters.zone
              ? getBuildingsByZone(filters.zone)
              : filters.category
                ? getBuildingsByCategory(filters.category)
                : allBuildings
            ).map((building) => (
              <Select.Option key={building.id} value={building.id}>
                {building.name}
              </Select.Option>
            ))}
          </Select>
        </div>
      </Col>

      <Col {...colProps}>
        <div className={fieldClass}>
          <Label>Hệ thống</Label>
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

      <Col {...colProps}>
        <div className={fieldClass}>
          <Label>Người phụ trách</Label>
          <Select
            placeholder="Người phụ trách"
            allowClear
            value={filters.leader}
            onChange={(value) => onFiltersChange({ leader: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }
          >
            <Select.Option value="all">Tất cả</Select.Option>
            {users.map((user) => (
              <Select.Option key={user.id} value={user.id}>
                {user.full_name}
              </Select.Option>
            ))}
          </Select>
        </div>
      </Col>

      <Col {...colProps}>
        <div className={fieldClass}>
          <Label>Nhân viên</Label>
          <Select
            placeholder="Nhân viên"
            allowClear
            value={filters.user}
            onChange={(value) => onFiltersChange({ user: value === 'all' ? null : value })}
            style={{ width: '100%' }}
            size="small"
            showSearch
            filterOption={(input, option) =>
              option?.children?.toLowerCase().indexOf(input.toLowerCase()) >= 0
            }
          >
            <Select.Option value="all">Tất cả</Select.Option>
            {users.map((user) => (
              <Select.Option key={user.id} value={user.id}>
                {user.full_name}
              </Select.Option>
            ))}
          </Select>
        </div>
      </Col>

      <Col {...colProps}>
        <div className={fieldClass}>
          <Label>Trạng thái</Label>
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

      {!bare && (
        <Col flex="0 0 auto" className="reset-button-col dispatch-filter-reset-col">
          <Button
            className="dispatch-filter-reset-btn"
            icon={<ReloadOutlined />}
            onClick={() =>
              onFiltersChange({
                work_type: 'incident',
                category: null,
                zone: null,
                building: null,
                system_type: null,
                dot: null,
                leader: null,
                user: null,
                status: null,
                search: '',
                date_range: null,
              }, true)
            }
            size="small"
          >
            Đặt lại
          </Button>
        </Col>
      )}
    </Row>
  )

  if (bare) return fields

  return (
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
      {fields}
    </Card>
  )
}

export default IncidentFiltersCard
