import { Button, DatePicker, Space, Tooltip } from 'antd'
import { CalendarOutlined, ScheduleOutlined } from '@ant-design/icons'

/**
 * Day / Month date filter toggle — same UX as Hạng mục nhỏ.
 */
const FilterDateModeControl = ({
  dateMode = 'day',
  filterDate = null,
  filterMonth = null,
  onChange,
  size = 'middle',
  compact = false,
}) => {
  const toggle = (
    <Button.Group size={size} className="ir-filter-date-toggle">
      <Tooltip title="Lọc theo ngày">
        <Button
          type={dateMode === 'day' ? 'primary' : 'default'}
          icon={<CalendarOutlined />}
          onClick={() => onChange('dateMode', 'day')}
        >
          Ngày
        </Button>
      </Tooltip>
      <Tooltip title="Lọc theo tháng / năm">
        <Button
          type={dateMode === 'month' ? 'primary' : 'default'}
          icon={<ScheduleOutlined />}
          onClick={() => onChange('dateMode', 'month')}
        >
          {compact ? 'Tháng' : 'Tháng/Năm'}
        </Button>
      </Tooltip>
    </Button.Group>
  )

  const picker =
    dateMode === 'day' ? (
      <DatePicker
        style={{ width: '100%' }}
        size={size}
        format="DD/MM/YYYY"
        placeholder="Chọn ngày"
        value={filterDate}
        onChange={(value) => onChange('filterDate', value)}
        allowClear
      />
    ) : (
      <DatePicker
        style={{ width: '100%' }}
        size={size}
        picker="month"
        format="MM/YYYY"
        placeholder="Tháng/năm"
        value={filterMonth}
        onChange={(value) => onChange('filterMonth', value)}
        allowClear
      />
    )

  if (compact) {
    return (
      <Space direction="vertical" size={8} style={{ width: '100%' }}>
        {toggle}
        {picker}
      </Space>
    )
  }

  return (
    <Space size={6} style={{ width: '100%' }} wrap>
      {toggle}
      <div style={{ minWidth: 140, flex: 1 }}>{picker}</div>
    </Space>
  )
}

export default FilterDateModeControl
