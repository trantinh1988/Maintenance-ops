import { Button, Col, Row, Select } from 'antd'
import {
  CalendarOutlined,
  ClockCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import AdvancedFilterPanel from '../../../components/incidentsRepairs/AdvancedFilterPanel'
import FilterDateModeControl from '../../../components/incidentsRepairs/FilterDateModeControl'
import FilterKeywordSuggest from '../../../components/incidentsRepairs/FilterKeywordSuggest'
import { PRIORITY_OPTIONS, STATUS_OPTIONS } from '../utils'

function FilterLabel({ icon: Icon, children }) {
  return (
    <div className="incidents-filter-label">
      <Icon />
      {children}
    </div>
  )
}

export default function IncidentFilters({
  visible,
  filters,
  keywordOptions = [],
  onFilterChange,
  onReset,
}) {
  return (
    <AdvancedFilterPanel visible={visible}>
      <Row gutter={[12, 12]} align="bottom" wrap>
        <Col xs={24} sm={24} md={10} lg={8} xl={8}>
          <FilterLabel icon={CalendarOutlined}>Thời gian</FilterLabel>
          <FilterDateModeControl
            dateMode={filters.dateMode || 'day'}
            filterDate={filters.filterDate}
            filterMonth={filters.filterMonth}
            onChange={onFilterChange}
          />
        </Col>
        <Col xs={24} sm={12} md={14} lg={8} xl={8}>
          <FilterLabel icon={SearchOutlined}>Từ khóa</FilterLabel>
          <FilterKeywordSuggest
            value={filters.search}
            options={keywordOptions}
            placeholder="Mã sự cố / công trình / người phụ trách / nhân viên"
            onCommit={(value) => onFilterChange('search', value || '')}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={3} xl={3}>
          <FilterLabel icon={WarningOutlined}>Mức độ</FilterLabel>
          <Select
            style={{ width: '100%' }}
            placeholder="Chọn mức độ"
            allowClear
            value={filters.priority}
            onChange={(value) => onFilterChange('priority', value)}
            options={[{ value: 'all', label: 'Tất cả' }, ...PRIORITY_OPTIONS]}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={3} xl={3}>
          <FilterLabel icon={ClockCircleOutlined}>Trạng thái</FilterLabel>
          <Select
            style={{ width: '100%' }}
            placeholder="Chọn trạng thái"
            allowClear
            value={filters.status}
            onChange={(value) => onFilterChange('status', value)}
            options={[{ value: 'all', label: 'Tất cả' }, ...STATUS_OPTIONS]}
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
