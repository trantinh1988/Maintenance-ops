import { Button, Col, Row, Select } from 'antd'
import {
  CalendarOutlined,
  ClockCircleOutlined,
  EnvironmentOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import AdvancedFilterPanel from '../../../components/incidentsRepairs/AdvancedFilterPanel'
import FilterDateModeControl from '../../../components/incidentsRepairs/FilterDateModeControl'
import FilterKeywordSuggest from '../../../components/incidentsRepairs/FilterKeywordSuggest'
import { REPAIR_LOCATION_OPTIONS } from '../utils'

function FilterLabel({ icon: Icon, children }) {
  return (
    <div className="repairs-filter-label">
      <Icon />
      {children}
    </div>
  )
}

export default function RepairFilters({
  visible,
  filters,
  statusOptions = [],
  keywordOptions = [],
  onFilterChange,
  onReset,
}) {
  return (
    <AdvancedFilterPanel visible={visible}>
      <Row gutter={[12, 12]} align="bottom" wrap>
        <Col xs={24} sm={24} md={10} lg={7} xl={7}>
          <FilterLabel icon={CalendarOutlined}>Thời gian</FilterLabel>
          <FilterDateModeControl
            dateMode={filters.dateMode || 'day'}
            filterDate={filters.filterDate}
            filterMonth={filters.filterMonth}
            onChange={onFilterChange}
          />
        </Col>
        <Col xs={24} sm={12} md={14} lg={7} xl={7}>
          <FilterLabel icon={SearchOutlined}>Từ khóa</FilterLabel>
          <FilterKeywordSuggest
            value={filters.title}
            options={keywordOptions}
            placeholder="Tiêu đề / công trình / hệ thống"
            onCommit={(value) => onFilterChange('title', value)}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={3} xl={3}>
          <FilterLabel icon={EnvironmentOutlined}>Nơi SC</FilterLabel>
          <Select
            style={{ width: '100%' }}
            placeholder="Nơi SC"
            allowClear
            value={filters.repair_location || undefined}
            onChange={(value) => onFilterChange('repair_location', value ?? null)}
            options={REPAIR_LOCATION_OPTIONS}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={3} xl={3}>
          <FilterLabel icon={ClockCircleOutlined}>Trạng thái</FilterLabel>
          <Select
            style={{ width: '100%' }}
            placeholder="Trạng thái"
            allowClear
            value={filters.status || undefined}
            onChange={(value) => onFilterChange('status', value ?? null)}
            options={statusOptions}
          />
        </Col>
        <Col xs={12} sm={8} md={4} lg={2} xl={2} style={{ display: 'flex', alignItems: 'flex-end' }}>
          <Button icon={<ReloadOutlined />} onClick={onReset} block>
            Đặt lại
          </Button>
        </Col>
      </Row>
    </AdvancedFilterPanel>
  )
}
