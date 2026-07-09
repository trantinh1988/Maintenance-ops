import { Button, Card, Col, DatePicker, message, Row, Select } from 'antd'
import { ReloadOutlined } from '@ant-design/icons'

const ConstructionWorkFilters = ({
  filters,
  buildingOptions,
  systemOptions,
  users,
  onFilterChange,
  onReset,
}) => (
  <Card
    size="small"
    className="fade-in glass"
    style={{
      marginBottom: 0,
      borderRadius: 12,
      boxShadow: 'none',
      backgroundColor: '#f5f5f5',
    }}
  >
    <Row gutter={[12, 12]} align="middle" wrap={false}>
      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <DatePicker.RangePicker
          style={{ width: '100%' }}
          placeholder={['Từ ngày', 'Đến ngày']}
          value={filters.date_range}
          onChange={(dates) => {
            if (dates && dates.length === 2) {
              const [startDate, endDate] = dates
              if (startDate && endDate && startDate.isAfter(endDate)) {
                message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
                return
              }
            }
            onFilterChange('date_range', dates)
          }}
          disabledDate={(current) => {
            if (!filters.date_range || !filters.date_range[0]) return false
            if (filters.date_range[0] && !filters.date_range[1]) {
              return current && current.isBefore(filters.date_range[0], 'day')
            }
            return false
          }}
          format="DD/MM/YYYY"
          size="small"
        />
      </Col>
      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <Select
          style={{ width: '100%' }}
          placeholder="Công trình"
          allowClear
          value={filters.building || undefined}
          onChange={(value) => onFilterChange('building', value)}
          size="small"
          showSearch
          optionFilterProp="label"
          filterOption={(input, option) =>
            (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
          }
          options={buildingOptions.map((name) => ({ label: name, value: name }))}
        />
      </Col>
      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <Select
          style={{ width: '100%' }}
          placeholder="Hệ thống"
          allowClear
          value={filters.system || undefined}
          onChange={(value) => onFilterChange('system', value)}
          size="small"
          showSearch
          optionFilterProp="label"
          filterOption={(input, option) =>
            (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
          }
          options={systemOptions.map((name) => ({ label: name, value: name }))}
        />
      </Col>
      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <Select
          style={{ width: '100%' }}
          placeholder="Người phụ trách"
          allowClear
          value={filters.leader}
          onChange={(value) => onFilterChange('leader', value)}
          size="small"
          showSearch
          filterOption={(input, option) =>
            (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
          }
          options={users.map((user) => ({
            label: user.full_name,
            value: user.id,
          }))}
        />
      </Col>
      <Col flex="1 1 0" style={{ minWidth: 0 }}>
        <Select
          style={{ width: '100%' }}
          placeholder="Trạng thái"
          allowClear
          value={filters.status}
          onChange={(value) => onFilterChange('status', value)}
          size="small"
          options={[
            { label: 'Chưa bắt đầu', value: 'pending' },
            { label: 'Đang thực hiện', value: 'in_progress' },
            { label: 'Hoàn thành', value: 'completed' },
            { label: 'Đã hủy', value: 'cancelled' },
          ]}
        />
      </Col>
      <Col flex="0 0 auto">
        <Button icon={<ReloadOutlined />} onClick={onReset} size="small">
          Đặt lại
        </Button>
      </Col>
    </Row>
  </Card>
)

export default ConstructionWorkFilters
