import { useEffect, useRef, useState } from 'react'
import { AutoComplete, Button, Card, Col, DatePicker, Input, Row, Select, Space, Tooltip } from 'antd'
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

const KeywordSuggest = ({ value, options, placeholder, onCommit }) => {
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
      size="middle"
      onChange={handleChange}
      onSelect={commit}
      onBlur={() => commit(draft)}
    >
      <Input prefix={<SearchOutlined style={{ color: '#bbb' }} />} allowClear size="middle" />
    </AutoComplete>
  )
}

const ConstructionWorkFilters = ({
  filters,
  keywordOptions = [],
  users,
  onFilterChange,
  onReset,
}) => {
  const dateMode = filters.dateMode || 'day'

  return (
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
      <Row gutter={[12, 12]} align="middle">
        <Col xs={24} sm={24} md={10} lg={8} xl={7}>
          <Space size={6} style={{ width: '100%' }} wrap>
            <Button.Group size="middle">
              <Tooltip title="Lọc theo ngày bất kỳ">
                <Button
                  type={dateMode === 'day' ? 'primary' : 'default'}
                  icon={<CalendarOutlined />}
                  onClick={() => onFilterChange('dateMode', 'day')}
                >
                  Ngày
                </Button>
              </Tooltip>
              <Tooltip title="Lọc theo tháng / năm">
                <Button
                  type={dateMode === 'month' ? 'primary' : 'default'}
                  icon={<ScheduleOutlined />}
                  onClick={() => onFilterChange('dateMode', 'month')}
                >
                  Tháng/Năm
                </Button>
              </Tooltip>
            </Button.Group>
            {dateMode === 'day' ? (
              <DatePicker
                style={{ minWidth: 140, flex: 1 }}
                size="middle"
                format="DD/MM/YYYY"
                placeholder="Chọn ngày"
                value={filters.filterDate}
                onChange={(value) => onFilterChange('filterDate', value)}
                allowClear
              />
            ) : (
              <DatePicker
                style={{ minWidth: 140, flex: 1 }}
                size="middle"
                picker="month"
                format="MM/YYYY"
                placeholder="Chọn tháng/năm"
                value={filters.filterMonth}
                onChange={(value) => onFilterChange('filterMonth', value)}
                allowClear
              />
            )}
          </Space>
        </Col>

        <Col xs={24} sm={24} md={14} lg={8} xl={8}>
          <KeywordSuggest
            value={filters.keyword}
            options={keywordOptions}
            placeholder="Mã CT / Tên công trình / Hệ thống"
            onCommit={(value) => onFilterChange('keyword', value)}
          />
        </Col>

        <Col xs={24} sm={12} md={8} lg={4} xl={4}>
          <Select
            style={{ width: '100%' }}
            placeholder="Người phụ trách"
            allowClear
            value={filters.leader || undefined}
            onChange={(value) => onFilterChange('leader', value ?? null)}
            size="middle"
            showSearch
            optionFilterProp="label"
            filterOption={(input, option) =>
              (option?.label ?? '').toString().toLowerCase().includes(input.toLowerCase())
            }
            options={users.map((user) => ({
              label: user.full_name || user.username || `User ${user.id}`,
              value: user.id,
            }))}
          />
        </Col>

        <Col xs={24} sm={12} md={8} lg={3} xl={3}>
          <Select
            style={{ width: '100%' }}
            placeholder="Trạng thái"
            allowClear
            value={filters.status || undefined}
            onChange={(value) => onFilterChange('status', value ?? null)}
            size="middle"
            options={[
              { label: 'Chưa bắt đầu', value: 'pending' },
              { label: 'Đang thực hiện', value: 'in_progress' },
              { label: 'Hoàn thành', value: 'completed' },
              { label: 'Đã hủy', value: 'cancelled' },
            ]}
          />
        </Col>

        <Col xs={24} sm={12} md={8} lg={3} xl={2} flex="0 0 auto">
          <Button icon={<ReloadOutlined />} onClick={onReset} size="middle">
            Đặt lại
          </Button>
        </Col>
      </Row>
    </Card>
  )
}

export default ConstructionWorkFilters
