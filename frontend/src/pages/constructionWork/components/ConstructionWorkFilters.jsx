import { Button, Col, DatePicker, Row, Select, Space, Tag, Tooltip } from 'antd'
import {
  CalendarOutlined,
  ReloadOutlined,
  ScheduleOutlined,
} from '@ant-design/icons'
import FilterKeywordSuggest from '../../../components/incidentsRepairs/FilterKeywordSuggest'
import { CONSTRUCTION_DUE_LABELS } from '../../../utils/constructionWorkDisplayUtils'

const STATUS_OPTIONS = [
  { label: 'Chờ thực hiện', value: 'pending' },
  { label: 'Đang làm', value: 'in_progress' },
  { label: 'Hoàn thành', value: 'completed' },
  { label: 'Đã hủy', value: 'cancelled' },
]

const ConstructionWorkFilters = ({
  filters,
  keywordOptions = [],
  leaderUsers,
  hideLeaderFilter = false,
  onFilterChange,
  onReset,
  isMobile = false,
}) => {
  const leaderOptionsSource = leaderUsers || []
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
    <FilterKeywordSuggest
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

  // Bộ lọc mở từ Tổng quan / thẻ cảnh báo — hiện thành thẻ có nút bỏ để người dùng biết danh sách đang bị lọc
  const activeTags = [
    filters.due && { key: 'due', label: CONSTRUCTION_DUE_LABELS[filters.due], clear: () => onFilterChange('due', null) },
    filters.overviewMonth && {
      key: 'month',
      label: `Tháng ${filters.overviewMonth}`,
      clear: () => onFilterChange('overviewMonth', null),
    },
    filters.converted_to_warranty && {
      key: 'warranty',
      label: 'Đã chuyển bảo hành',
      clear: () => onFilterChange('converted_to_warranty', null),
    },
  ].filter(Boolean)
  const tagRow = activeTags.length > 0 && (
    <div className="cw-filter-tags">
      {activeTags.map((t) => (
        <Tag key={t.key} color="processing" closable onClose={t.clear}>
          {t.label}
        </Tag>
      ))}
    </div>
  )

  if (isMobile) {
    return (
      <div className="cw-filters cw-filters-mobile">
        {tagRow}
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
      {tagRow}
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
