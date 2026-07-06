import { Button, DatePicker, Input, Select, message } from 'antd'
import { WARRANTY_OPTIONS, WARRANTY_STATUS_FILTER_OPTIONS } from './constants'

const WarrantyFilters = ({ filters, onFilterChange, onReset }) => (
  <div className="warranty-filters-row">
    <DatePicker.RangePicker
      className="warranty-filter-item warranty-filter-dates"
      placeholder={['Ngày bắt đầu', 'Ngày kết thúc']}
      value={filters.date_range}
      format="DD/MM/YYYY"
      onChange={(dates) => {
        if (dates && dates.length === 2) {
          const [start, end] = dates
          if (start && end && start.isAfter(end, 'day')) {
            message.error('Ngày bắt đầu không được lớn hơn ngày kết thúc')
            return
          }
        }
        onFilterChange('date_range', dates)
      }}
    />
    <Input
      className="warranty-filter-item"
      placeholder="Mã công trình"
      value={filters.code}
      onChange={(e) => onFilterChange('code', e.target.value)}
      allowClear
    />
    <Input
      className="warranty-filter-item"
      placeholder="Tên công trình"
      value={filters.name}
      onChange={(e) => onFilterChange('name', e.target.value)}
      allowClear
    />
    <Select
      className="warranty-filter-item"
      placeholder="Thời gian bảo hành"
      allowClear
      value={filters.warranty_months || undefined}
      options={WARRANTY_OPTIONS}
      onChange={(value) => onFilterChange('warranty_months', value)}
    />
    <Select
      className="warranty-filter-item"
      placeholder="Trạng thái bảo hành"
      allowClear
      value={filters.status || undefined}
      options={WARRANTY_STATUS_FILTER_OPTIONS}
      onChange={(value) => onFilterChange('status', value)}
    />
    <Button onClick={onReset} className="warranty-filter-reset">
      Xóa bộ lọc
    </Button>
  </div>
)

export default WarrantyFilters
