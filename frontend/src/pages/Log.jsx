import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Card, DatePicker, Input, Pagination, Segmented, Select, Space, Table, Tag, Tooltip, message } from 'antd'
import {
  ClearOutlined,
  DeleteOutlined,
  EditOutlined,
  FileTextOutlined,
  HistoryOutlined,
  LoginOutlined,
  PlusCircleOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import AssistantLogDrawer from './log/components/AssistantLogDrawer'
import AssistantIcon from '../features/dataAssistant/AssistantIcon'
import dayjs from 'dayjs'
import api from '../utils/api'
import useIsMobile from '../hooks/useIsMobile'
import { ExportMenu, FilterButton, PageToolbar, ReloadButton, StatCards, StatusTag } from '../components/ui'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import LogMobileList from './log/components/mobile/LogMobileList'
import {
  ACTIONS,
  DEFAULT_FILTERS,
  MODULE_OPTIONS,
  MONTH_OPTIONS,
  RETENTION_DAYS,
  YEAR_OPTIONS,
  actionTone,
  buildLogParams,
  countLogFilters,
} from './log/logConstants'
import './Maintenance/maintenance.css'
import './log/log.css'

const { RangePicker } = DatePicker

const ACTION_OPTIONS = ACTIONS.map(({ value, label }) => ({ value, label }))
const TIME_MODE_OPTIONS = [
  { value: 'range', label: 'Khoảng ngày' },
  { value: 'month', label: 'Theo tháng' },
]
const PAGE_SIZE_OPTIONS = ['20', '50', '100']

/** Thẻ số liệu: Tổng + từng hành động; bấm thẻ hành động để lọc nhanh */
const STAT_DEFS = [
  { key: 'all', label: 'Tổng sự kiện', tone: 'neutral', icon: <HistoryOutlined /> },
  { key: 'login', label: 'Đăng nhập', tone: 'accent', icon: <LoginOutlined /> },
  { key: 'create', label: 'Tạo mới', tone: 'success', icon: <PlusCircleOutlined /> },
  { key: 'update', label: 'Cập nhật', tone: 'info', icon: <EditOutlined /> },
  { key: 'delete', label: 'Xóa', tone: 'danger', icon: <DeleteOutlined /> },
]

const SEARCH_DEBOUNCE_MS = 400

const Log = () => {
  const isMobile = useIsMobile()
  const [logs, setLogs] = useState([])
  const [total, setTotal] = useState(0)
  const [actionCounts, setActionCounts] = useState({})
  const [loading, setLoading] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const [assistantLogOpen, setAssistantLogOpen] = useState(false)
  const requestIdRef = useRef(0)

  // Tìm kiếm áp dụng sau khi ngừng gõ
  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [searchInput])

  const params = useMemo(() => buildLogParams(filters, search), [filters, search])
  const filterCount = countLogFilters(filters)

  // Đổi điều kiện lọc → quay về trang 1 ngay trong lần render này (không gọi API với trang cũ)
  const [prevParams, setPrevParams] = useState(params)
  if (prevParams !== params) {
    setPrevParams(params)
    setPage(1)
  }

  const fetchLogs = useCallback(async () => {
    const requestId = ++requestIdRef.current
    setLoading(true)
    try {
      const response = await api.get('/activity-logs/', { params: { ...params, page, page_size: pageSize } })
      if (requestId !== requestIdRef.current) return
      const data = response.data || {}
      setLogs(Array.isArray(data.results) ? data.results : [])
      setTotal(data.count || 0)
      setActionCounts(data.action_counts || {})
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      console.error('Error fetching activity logs:', error)
      message.error('Không tải được nhật ký hoạt động')
      setLogs([])
      setTotal(0)
      setActionCounts({})
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }, [params, page, pageSize])

  useEffect(() => {
    fetchLogs()
  }, [fetchLogs])

  const updateFilter = (key, value) => setFilters((f) => ({ ...f, [key]: value ?? null }))

  const resetFilters = () => {
    setFilters(DEFAULT_FILTERS)
    setSearchInput('')
    setSearch('')
  }

  const handleStatClick = (key) => {
    updateFilter('action', key === 'all' || filters.action === key ? null : key)
  }

  const handleExportTxt = async () => {
    try {
      setExporting(true)
      const response = await api.get('/activity-logs/export/', { params, responseType: 'blob' })
      const blob = new Blob([response.data], { type: 'text/plain;charset=utf-8' })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `activity_log_${dayjs().format('YYYYMMDD_HHmmss')}.txt`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
      message.success(Object.keys(params).length > 0 ? 'Đã xuất log theo điều kiện lọc' : 'Đã xuất toàn bộ log')
    } catch (error) {
      console.error('Error exporting activity logs:', error)
      message.error('Xuất file log thất bại')
    } finally {
      setExporting(false)
    }
  }

  // Tổng của thẻ "Tổng sự kiện" không phụ thuộc điều kiện hành động
  const statItems = useMemo(() => {
    const allCount = Object.values(actionCounts).reduce((sum, n) => sum + (n || 0), 0)
    return STAT_DEFS.map((def) => ({
      ...def,
      value: def.key === 'all' ? allCount : actionCounts[def.key] || 0,
    }))
  }, [actionCounts])

  const exportItems = [
    {
      key: 'txt',
      label: 'Xuất TXT',
      icon: <FileTextOutlined />,
      onClick: handleExportTxt,
    },
  ]

  const searchBox = (
    <Input
      className="log-search"
      style={{ width: isMobile ? '100%' : 280 }}
      placeholder="Tìm người thực hiện, đối tượng, mô tả, IP…"
      prefix={<SearchOutlined />}
      value={searchInput}
      onChange={(e) => setSearchInput(e.target.value)}
      onPressEnter={() => setSearch(searchInput.trim())}
      allowClear
    />
  )

  const timeControl =
    filters.timeMode === 'range' ? (
      <RangePicker
        style={{ width: isMobile ? '100%' : 250 }}
        format="DD/MM/YYYY"
        placeholder={['Từ ngày', 'Đến ngày']}
        value={filters.dateRange}
        onChange={(val) => updateFilter('dateRange', val)}
        disabledDate={(d) => d && d.isAfter(dayjs(), 'day')}
        allowClear
      />
    ) : (
      <Space.Compact style={{ width: isMobile ? '100%' : 220 }}>
        <Select
          style={{ width: '55%' }}
          placeholder="Tháng"
          value={filters.month}
          onChange={(val) => updateFilter('month', val)}
          allowClear
          options={MONTH_OPTIONS}
        />
        <Select
          style={{ width: '45%' }}
          placeholder="Năm"
          value={filters.year}
          onChange={(val) => updateFilter('year', val)}
          allowClear
          options={YEAR_OPTIONS}
        />
      </Space.Compact>
    )

  const timeModeControl = (
    <Segmented
      block={isMobile}
      options={TIME_MODE_OPTIONS}
      value={filters.timeMode}
      onChange={(val) => updateFilter('timeMode', val)}
    />
  )

  const moduleSelect = (
    <Select
      style={{ width: isMobile ? '100%' : 170 }}
      placeholder="Tất cả module"
      value={filters.module}
      onChange={(val) => updateFilter('module', val)}
      allowClear
      showSearch
      optionFilterProp="label"
      options={MODULE_OPTIONS}
    />
  )

  const actionSelect = (
    <Select
      style={{ width: isMobile ? '100%' : 160 }}
      placeholder="Tất cả hành động"
      value={filters.action}
      onChange={(val) => updateFilter('action', val)}
      allowClear
      options={ACTION_OPTIONS}
    />
  )

  const columns = [
    {
      title: 'Thời gian',
      dataIndex: 'timestamp',
      key: 'timestamp',
      width: 130,
      render: (ts) =>
        ts ? (
          <div className="log-time">
            <div>{dayjs(ts).format('DD/MM/YYYY')}</div>
            <div className="log-time-sub">{dayjs(ts).format('HH:mm:ss')}</div>
          </div>
        ) : (
          '—'
        ),
    },
    {
      title: 'Người thực hiện',
      dataIndex: 'user_display',
      key: 'user_display',
      width: 170,
      ellipsis: true,
      render: (name) => name || <span className="log-muted">Hệ thống</span>,
    },
    {
      title: 'Hành động',
      dataIndex: 'action',
      key: 'action',
      width: 115,
      render: (action, record) => (
        <StatusTag tone={actionTone(action)}>{record.action_display || action}</StatusTag>
      ),
    },
    {
      title: 'Module',
      dataIndex: 'module',
      key: 'module',
      width: 125,
      render: (module, record) => <Tag bordered={false}>{record.module_display || module || '—'}</Tag>,
    },
    {
      title: 'Đối tượng · Mô tả',
      key: 'detail',
      render: (_, record) => {
        if (!record.object_name && !record.description) return <span className="log-muted">—</span>
        return (
          <>
            {record.object_name && <div className="log-object">{record.object_name}</div>}
            {record.description && <div className="log-desc">{record.description}</div>}
          </>
        )
      },
    },
    {
      title: 'IP',
      dataIndex: 'ip_address',
      key: 'ip_address',
      width: 130,
      render: (ip) => (ip ? <span className="log-ip">{ip}</span> : <span className="log-muted">—</span>),
    },
  ]

  const countLabel = (
    <span className="ui-toolbar-count">
      {total} sự kiện ·{' '}
      <Tooltip title={`Nhật ký cũ hơn ${RETENTION_DAYS} ngày được tự động xóa`}>
        <span>lưu {RETENTION_DAYS} ngày</span>
      </Tooltip>
    </span>
  )

  const statCards = (
    <StatCards
      items={statItems}
      loading={loading && total === 0}
      activeKey={filters.action || 'all'}
      onItemClick={handleStatClick}
    />
  )

  if (isMobile) {
    return (
      <div>
        {statCards}
        <PageToolbar
          left={searchBox}
          right={
            <>
              <FilterButton iconOnly count={filterCount} onClick={() => setFilterOpen(true)} />
              <ReloadButton onClick={fetchLogs} loading={loading} />
              <Button icon={<AssistantIcon />} onClick={() => setAssistantLogOpen(true)} aria-label="Nhật ký Trợ lý tra cứu" />
              <ExportMenu iconOnly loading={exporting} items={exportItems} />
            </>
          }
        />
        <AssistantLogDrawer open={assistantLogOpen} onClose={() => setAssistantLogOpen(false)} isMobile />

        <MaintenanceFilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={filterCount}
          onClear={() => {
            setFilters(DEFAULT_FILTERS)
            setFilterOpen(false)
          }}
        >
          <div className="mnt-m-filter-field">
            <label>Thời gian</label>
            {timeModeControl}
            <div style={{ marginTop: 8 }}>{timeControl}</div>
          </div>
          <div className="mnt-m-filter-field">
            <label>Module</label>
            {moduleSelect}
          </div>
          <div className="mnt-m-filter-field">
            <label>Hành động</label>
            {actionSelect}
          </div>
        </MaintenanceFilterDrawer>

        <div style={{ marginBottom: 8 }}>{countLabel}</div>
        <LogMobileList items={logs} loading={loading} />

        {total > pageSize && (
          <div className="log-mobile-pager">
            <Pagination
              size="small"
              current={page}
              pageSize={pageSize}
              total={total}
              showSizeChanger={false}
              onChange={setPage}
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <div>
      {statCards}
      <Card>
        <PageToolbar
          left={
            <>
              {searchBox}
              <FilterButton active={filterOpen} count={filterCount} onClick={() => setFilterOpen((v) => !v)} />
              <ReloadButton onClick={fetchLogs} loading={loading} />
              {countLabel}
            </>
          }
          right={(
            <>
              <Button icon={<AssistantIcon />} onClick={() => setAssistantLogOpen(true)}>Trợ lý tra cứu</Button>
              <ExportMenu loading={exporting} items={exportItems} />
            </>
          )}
        />
        <AssistantLogDrawer open={assistantLogOpen} onClose={() => setAssistantLogOpen(false)} />

        {filterOpen && (
          <div className="log-filter-panel">
            {timeModeControl}
            {timeControl}
            {moduleSelect}
            {actionSelect}
            <Button
              className="log-filter-clear"
              icon={<ClearOutlined />}
              disabled={filterCount === 0 && !searchInput}
              onClick={resetFilters}
            >
              Xóa lọc
            </Button>
          </div>
        )}

        <Table
          className="log-table"
          size="middle"
          columns={columns}
          dataSource={logs}
          rowKey="id"
          loading={loading}
          scroll={{ x: 1100 }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZE_OPTIONS,
            showTotal: (t, [from, to]) => `${from}–${to} / ${t} sự kiện`,
            onChange: (p, ps) => {
              if (ps !== pageSize) {
                setPageSize(ps)
                setPage(1)
              } else {
                setPage(p)
              }
            },
          }}
        />
      </Card>
    </div>
  )
}

export default Log
