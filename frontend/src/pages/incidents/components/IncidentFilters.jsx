import { Button, Col, DatePicker, Row, Select, message } from 'antd'
import {
  AppstoreOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  EnvironmentOutlined,
  HomeOutlined,
  ReloadOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import AdvancedFilterPanel from '../../../components/incidentsRepairs/AdvancedFilterPanel'
import { PRIORITY_OPTIONS, STATUS_OPTIONS } from '../utils'

const { RangePicker } = DatePicker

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
  categories = [],
  zones = [],
  buildings = [],
  onFilterChange,
  onReset,
}) {
  return (
    <AdvancedFilterPanel visible={visible}>
      <Row gutter={[12, 12]} align="bottom" wrap>
        <Col xs={24} sm={12} md={8} lg={4} xl={4}>
          <FilterLabel icon={CalendarOutlined}>Khoảng thời gian</FilterLabel>
          <RangePicker
            value={filters.dateRange}
            onChange={(dates) => {
              if (dates?.length === 2) {
                const [startDate, endDate] = dates
                if (startDate && endDate && startDate.isAfter(endDate)) {
                  message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                  return
                }
              }
              onFilterChange('dateRange', dates)
            }}
            disabledDate={(current) => {
              if (!filters.dateRange?.[0] || filters.dateRange?.[1]) return false
              return current && current.isBefore(filters.dateRange[0], 'day')
            }}
            format="DD/MM/YYYY"
            style={{ width: '100%' }}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={3} xl={3}>
          <FilterLabel icon={AppstoreOutlined}>Danh mục</FilterLabel>
          <Select
            style={{ width: '100%' }}
            placeholder="Chọn danh mục"
            allowClear
            value={filters.category}
            onChange={(value) => onFilterChange('category', value)}
            showSearch
            optionFilterProp="label"
            options={[
              { value: 'all', label: 'Tất cả' },
              ...categories.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={3} xl={3}>
          <FilterLabel icon={EnvironmentOutlined}>Khu vực</FilterLabel>
          <Select
            style={{ width: '100%' }}
            placeholder="Chọn khu vực"
            allowClear
            value={filters.zone}
            onChange={(value) => onFilterChange('zone', value)}
            showSearch
            optionFilterProp="label"
            options={[
              { value: 'all', label: 'Tất cả' },
              ...zones.map((z) => ({ value: z.id, label: z.name })),
            ]}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={4} xl={4}>
          <FilterLabel icon={HomeOutlined}>Công trình</FilterLabel>
          <Select
            style={{ width: '100%' }}
            placeholder="Chọn công trình"
            allowClear
            value={filters.building}
            onChange={(value) => onFilterChange('building', value)}
            showSearch
            optionFilterProp="label"
            options={[
              { value: 'all', label: 'Tất cả' },
              ...buildings.map((b) => ({ value: b.id, label: b.name })),
            ]}
          />
        </Col>
        <Col xs={12} sm={8} md={5} lg={3} xl={3}>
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
        <Col xs={12} sm={8} md={5} lg={3} xl={3}>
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
