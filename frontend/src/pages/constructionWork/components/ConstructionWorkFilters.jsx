import { useEffect, useRef, useState } from 'react'
import { AutoComplete, Button, Col, DatePicker, Input, Row, Select, Space, Tooltip } from 'antd'
import {
  CalendarOutlined,
  ReloadOutlined,
  ScheduleOutlined,
  SearchOutlined,
} from '@ant-design/icons'

const filterSuggestOption = (inputValue, option) =>
  String(option?.value ?? '')
    .toLowerCase()
    .includes(String(inputValue || '').toLowerCase().trim())

const KeywordSuggest = ({ value, options, placeholder, onCommit, size = 'middle' }) => {
  const [draft, setDraft] = useState(value || '')
  const debounceRef = useRef(null)

  useEffect(() => {
    setDraft(value || '')
  }, [value])

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
  }, [])

  const commit = (next) => {
    const normalized = (next || '').trim() || null
    onCommit(normalized)
  }

  const handleChange = (next) => {
    setDraft(next)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => commit(next), 350)
  }

  return (
    <AutoComplete
      style={{ width: '100%' }}
      value={draft}
      options={(options || []).map((name) => ({ value: name }))}
      placeholder={placeholder}
      filterOption={filterSuggestOption}
      size={size}
      onChange={handleChange}
      onSelect={commit}
      onBlur={() => commit(draft)}
    >
      <Input prefix={<SearchOutlined style={{ color: '#bbb' }} />} allowClear size={size} />
    </AutoComplete>
  )
}

const STATUS_OPTIONS = [
  { label: 'Chưa bắt đầu', value: 'pending' },
  { label: 'Đang thực hiện', value: 'in_progress' },
  { label: 'Hoàn thành', value: 'completed' },
  { label: 'Đã hủy', value: 'cancelled' },
]

const ConstructionWorkFilters = ({
  filters,
  keywordOptions = [],
  users,
  leaderUsers,
  hideLeaderFilter = false,
  onFilterChange,
  onReset,
  isMobile = false,
}) => {
  const leaderOptionsSource = leaderUsers || users
  const dateMode = filters.dateMode || 'day'
  const controlSize = isMobile ? 'small' : 'middle'

  const dateToggle = (
    <Button.Group size={controlSize} className="cw-filter-date-toggle">
      <Tooltip title="Lọc theo ngày">
        <Button
          type={dateMode === 'day' ? 'primary' : 'default'}
          icon={<CalendarOutlined />}
          onClick={() => onFilterChange('dateMode', 'day')}
        >
          {isMobile ? 'Ngày' : 'Ngày'}
        </Button>
      </Tooltip>
      <Tooltip title="Lọc theo tháng / năm">
        <Button
          type={dateMode === 'month' ? 'primary' : 'default'}
          icon={<ScheduleOutlined />}
          onClick={() => onFilterChange('dateMode', 'month')}
        >
          {isMobile ? 'Tháng' : 'Tháng/Năm'}
        </Button>
      </Tooltip>
    </Button.Group>
  )

  const datePicker =
    dateMode === 'day' ? (
      <DatePicker
        style={{ width: '100%' }}
        size={controlSize}
        format="DD/MM/YYYY"
        placeholder="Chọn ngày"
        value={filters.filterDate}
        onChange={(value) => onFilterChange('filterDate', value)}
        allowClear
      />
    ) : (
      <DatePicker
        style={{ width: '100%' }}
        size={controlSize}
        picker="month"
        format="MM/YYYY"
        placeholder="Tháng/năm"
        value={filters.filterMonth}
        onChange={(value) => onFilterChange('filterMonth', value)}
        allowClear
      />
    )

  const keyword = (
    <KeywordSuggest
      value={filters.keyword}
      options={keywordOptions}
      placeholder={isMobile ? 'Mã CT / công trình / hệ thống' : 'Mã CT / Tên công trình / Hệ thống'}
      onCommit={(value) => onFilterChange('keyword', value)}
      size={controlSize}
    />
  )

  const statusSelect = (
    <Select
      style={{ width: '100%' }}
      placeholder="Trạng thái"
      allowClear
      value={filters.status || undefined}
      onChange={(value) => onFilterChange('status', value ?? null)}
      size={controlSize}
      options={STATUS_OPTIONS}
    />
  )

  const leaderSelect = !hideLeaderFilter ? (
    <Select
      style={{ width: '100%' }}
      placeholder="Người phụ trách"
      allowClear
      value={filters.leader || undefined}
      onChange={(value) => onFilterChange('leader', value ?? null)}
      size={controlSize}
      showSearch
      optionFilterProp="label"
      filterOption={(input, option) =>
        (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
      }
      options={leaderOptionsSource.map((user) => ({
        label: user.full_name || user.username || `User ${user.id}`,
        value: user.id,
      }))}
    />
  ) : null

  const resetBtn = isMobile ? (
    <Tooltip title="Đặt lại bộ lọc">
      <Button icon={<ReloadOutlined />} onClick={onReset} size={controlSize} block />
    </Tooltip>
  ) : (
    <Button icon={<ReloadOutlined />} onClick={onReset} size={controlSize}>
      Đặt lại
    </Button>
  )

  if (isMobile) {
    return (
      <div className="cw-filters cw-filters-mobile">
        <Row gutter={[8, 8]}>
          <Col span={24}>{keyword}</Col>
          <Col span={14}>{dateToggle}</Col>
          <Col span={10}>{datePicker}</Col>
          {!hideLeaderFilter && <Col span={12}>{leaderSelect}</Col>}
          <Col span={hideLeaderFilter ? 18 : 8}>{statusSelect}</Col>
          <Col span={hideLeaderFilter ? 6 : 4}>{resetBtn}</Col>
        </Row>
      </div>
    )
  }

  return (
    <div className="cw-filters">
      <Row gutter={[12, 12]} align="middle">
        <Col xs={24} sm={24} md={10} lg={8} xl={7}>
          <Space size={6} style={{ width: '100%' }} wrap>
            {dateToggle}
            <div style={{ minWidth: 140, flex: 1 }}>{datePicker}</div>
          </Space>
        </Col>

        <Col xs={24} sm={24} md={14} lg={8} xl={8}>
          {keyword}
        </Col>

        {!hideLeaderFilter && (
          <Col xs={24} sm={12} md={8} lg={4} xl={4}>
            {leaderSelect}
          </Col>
        )}

        <Col xs={24} sm={12} md={8} lg={3} xl={3}>
          {statusSelect}
        </Col>

        <Col xs={24} sm={12} md={8} lg={3} xl={2} flex="0 0 auto">
          {resetBtn}
        </Col>
      </Row>
    </div>
  )
}

export default ConstructionWorkFilters
