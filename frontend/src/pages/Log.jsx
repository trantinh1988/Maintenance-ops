import { useEffect, useState, useCallback, useMemo } from 'react'
import {
  Table, Card, Button, Space, Tag, Select, DatePicker,
  Input, Tooltip, message, Badge, Pagination,
} from 'antd'
import {
  ReloadOutlined, SearchOutlined, FilterOutlined,
  ClearOutlined, LoginOutlined, LogoutOutlined,
  PlusCircleOutlined, EditOutlined, DeleteOutlined,
  InfoCircleOutlined, DownloadOutlined, CalendarOutlined, ScheduleOutlined,
  FileTextOutlined,
} from '@ant-design/icons'
import api from '../utils/api'
import dayjs from 'dayjs'
import useIsMobile from '../hooks/useIsMobile'
import MaintenanceFilterDrawer from './Maintenance/components/mobile/MaintenanceFilterDrawer'
import LogMobileList from './log/components/mobile/LogMobileList'
import './Maintenance/maintenance.css'

const { RangePicker } = DatePicker

const MODULE_OPTIONS = [
  { value: '', label: 'Tất cả module' },
  { value: 'auth', label: 'Xác thực' },
  { value: 'projects', label: 'Dự án' },
  { value: 'maintenance', label: 'Bảo trì' },
  { value: 'warranty', label: 'Bảo hành' },
  { value: 'repair', label: 'Sửa chữa' },
  { value: 'incident', label: 'Sự cố' },
  { value: 'equipment', label: 'Thiết bị' },
  { value: 'users', label: 'Người dùng' },
  { value: 'buildings', label: 'Công trình' },
  { value: 'assignments', label: 'Phân công' },
  { value: 'hr', label: 'Nhân sự' },
  { value: 'materials', label: 'Vật tư' },
  { value: 'construction', label: 'Hạng mục nhỏ' },
  { value: 'resources', label: 'Tài nguyên' },
]

const ACTION_OPTIONS = [
  { value: '', label: 'Tất cả hành động' },
  { value: 'login', label: 'Đăng nhập' },
  { value: 'logout', label: 'Đăng xuất' },
  { value: 'create', label: 'Tạo mới' },
  { value: 'update', label: 'Cập nhật' },
  { value: 'delete', label: 'Xóa' },
]

const ACTION_TAG = {
  login:  { color: 'purple',  icon: <LoginOutlined /> },
  logout: { color: 'orange',  icon: <LogoutOutlined /> },
  create: { color: 'green',   icon: <PlusCircleOutlined /> },
  update: { color: 'blue',    icon: <EditOutlined /> },
  delete: { color: 'red',     icon: <DeleteOutlined /> },
}

const MODULE_TAG_COLOR = {
  auth:        'purple',
  projects:    'geekblue',
  maintenance: 'cyan',
  warranty:    'gold',
  repair:      'volcano',
  incident:    'red',
  equipment:   'blue',
  users:       'green',
  buildings:   'lime',
  assignments: 'magenta',
  hr:          'processing',
  materials:   'orange',
  construction: '#2f54eb',
}

const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `Tháng ${i + 1}` }))
const CURRENT_YEAR = dayjs().year()
const YEARS = Array.from({ length: 4 }, (_, i) => CURRENT_YEAR - i)

const defaultFilters = {
  dateRange: null,
  month: '',
  year: '',
  module: '',
  action: '',
  search: '',
}

const Log = () => {
  const isMobile = useIsMobile()
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(false)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [filters, setFilters] = useState(defaultFilters)
  const [filterMode, setFilterMode] = useState('range') // 'range' | 'month'
  const [exporting, setExporting] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)

  const buildParams = useCallback((currentPage, currentPageSize, f) => {
    const params = { page: currentPage, page_size: currentPageSize }
    if (f.module) params.module = f.module
    if (f.action) params.action = f.action
    if (f.search) params.search = f.search
    if (filterMode === 'range' && f.dateRange && f.dateRange[0] && f.dateRange[1]) {
      params.start_date = f.dateRange[0].format('YYYY-MM-DD')
      params.end_date = f.dateRange[1].format('YYYY-MM-DD')
    }
    if (filterMode === 'month') {
      if (f.month) params.month = f.month
      if (f.year) params.year = f.year
    }
    return params
  }, [filterMode])

  const buildFilterParams = useCallback((f) => {
    const params = {}
    if (f.module) params.module = f.module
    if (f.action) params.action = f.action
    if (f.search) params.search = f.search
    if (filterMode === 'range' && f.dateRange && f.dateRange[0] && f.dateRange[1]) {
      params.start_date = f.dateRange[0].format('YYYY-MM-DD')
      params.end_date = f.dateRange[1].format('YYYY-MM-DD')
    }
    if (filterMode === 'month') {
      if (f.month) params.month = f.month
      if (f.year) params.year = f.year
    }
    return params
  }, [filterMode])

  const fetchLogs = useCallback(async (currentPage = 1, currentPageSize = 20, f = filters) => {
    try {
      setLoading(true)
      const params = buildParams(currentPage, currentPageSize, f)
      const response = await api.get('/activity-logs/', { params })
      const data = response.data || {}
      setLogs(Array.isArray(data.results) ? data.results : [])
      setTotal(data.count || 0)
    } catch (error) {
      console.error('Error fetching activity logs:', error)
      setLogs([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [buildParams, filters])

  useEffect(() => {
    fetchLogs(1, pageSize, filters)
    setPage(1)
  }, [])

  const handleFilter = () => {
    setPage(1)
    fetchLogs(1, pageSize, filters)
  }

  const handleReset = () => {
    const reset = { ...defaultFilters }
    setFilters(reset)
    setPage(1)
    fetchLogs(1, pageSize, reset)
  }

  const handleTableChange = (pagination) => {
    setPage(pagination.current)
    setPageSize(pagination.pageSize)
    fetchLogs(pagination.current, pagination.pageSize, filters)
  }

  const handleExportTxt = async () => {
    try {
      setExporting(true)
      const params = buildFilterParams(filters)
      const response = await api.get('/activity-logs/export/', {
        params,
        responseType: 'blob',
      })
      const blob = new Blob([response.data], { type: 'text/plain;charset=utf-8' })
      const url = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `activity_log_${dayjs().format('YYYYMMDD_HHmmss')}.txt`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
      const hasFilter = Object.keys(params).length > 0
      message.success(hasFilter ? 'Đã xuất log theo điều kiện lọc' : 'Đã xuất toàn bộ log')
    } catch (error) {
      console.error('Error exporting activity logs:', error)
      message.error('Xuất file log thất bại')
    } finally {
      setExporting(false)
    }
  }

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (filterMode === 'range' && filters.dateRange) n += 1
    if (filterMode === 'month' && filters.month) n += 1
    if (filterMode === 'month' && filters.year) n += 1
    if (filters.module) n += 1
    if (filters.action) n += 1
    if (filters.search) n += 1
    return n
  }, [filters, filterMode])

  const hasActiveFilters = activeFilterCount > 0

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 55,
      align: 'center',
      render: (_, __, index) => (page - 1) * pageSize + index + 1,
    },
    {
      title: 'Thời gian',
      dataIndex: 'timestamp',
      key: 'timestamp',
      width: 160,
      render: (ts) => ts ? (
        <Tooltip title={dayjs(ts).format('DD/MM/YYYY HH:mm:ss')}>
          <span style={{ fontSize: 13 }}>
            <div style={{ fontWeight: 500 }}>{dayjs(ts).format('DD/MM/YYYY')}</div>
            <div style={{ color: '#888', fontSize: 12 }}>{dayjs(ts).format('HH:mm:ss')}</div>
          </span>
        </Tooltip>
      ) : '-',
    },
    {
      title: 'Người thực hiện',
      dataIndex: 'user_display',
      key: 'user_display',
      width: 160,
      render: (name) => (
        <span style={{ fontWeight: 500 }}>{name || <span style={{ color: '#bbb' }}>Hệ thống</span>}</span>
      ),
    },
    {
      title: 'Hành động',
      dataIndex: 'action',
      key: 'action',
      width: 120,
      render: (action, record) => {
        const cfg = ACTION_TAG[action] || { color: 'default', icon: <InfoCircleOutlined /> }
        return (
          <Tag color={cfg.color} icon={cfg.icon} style={{ fontWeight: 500 }}>
            {record.action_display || action}
          </Tag>
        )
      },
    },
    {
      title: 'Module',
      dataIndex: 'module',
      key: 'module',
      width: 110,
      render: (module, record) => (
        <Tag color={MODULE_TAG_COLOR[module] || 'default'} style={{ fontSize: 12 }}>
          {record.module_display || module}
        </Tag>
      ),
    },
    {
      title: 'Đối tượng',
      dataIndex: 'object_name',
      key: 'object_name',
      width: 220,
      render: (name) => name ? (
        <Tooltip title={name}>
          <span style={{ whiteSpace: 'normal' }}>{name}</span>
        </Tooltip>
      ) : <span style={{ color: '#bbb' }}>—</span>,
    },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
      width: 360,
      render: (desc) => desc ? (
        <div
          style={{
            color: '#555',
            fontSize: 13,
            whiteSpace: 'pre-line',
            lineHeight: 1.45,
            maxHeight: 140,
            overflow: 'auto',
          }}
        >
          {desc}
        </div>
      ) : <span style={{ color: '#bbb' }}>—</span>,
    },
    {
      title: 'IP',
      dataIndex: 'ip_address',
      key: 'ip_address',
      width: 130,
      render: (ip) => ip ? (
        <span style={{ fontSize: 12, color: '#888', fontFamily: 'monospace' }}>{ip}</span>
      ) : <span style={{ color: '#bbb' }}>—</span>,
    },
  ]

  // Thống kê nhanh
  const countByAction = (action) => logs.filter((l) => l.action === action).length

  const STAT_ITEMS = [
    { label: 'Tổng sự kiện', value: total, color: '#1890ff' },
    { label: 'Đăng nhập', value: countByAction('login'), color: '#722ed1' },
    { label: 'Tạo mới', value: countByAction('create'), color: '#52c41a' },
    { label: 'Cập nhật', value: countByAction('update'), color: '#1890ff' },
    { label: 'Xóa', value: countByAction('delete'), color: '#ff4d4f' },
  ]

  const filterFields = (
    <>
      <div className="mnt-m-filter-field">
        <label>Chế độ thời gian</label>
        <Button.Group style={{ width: '100%' }}>
          <Button
            type={filterMode === 'range' ? 'primary' : 'default'}
            icon={<CalendarOutlined />}
            onClick={() => setFilterMode('range')}
            style={{ flex: 1 }}
          >
            Khoảng ngày
          </Button>
          <Button
            type={filterMode === 'month' ? 'primary' : 'default'}
            icon={<ScheduleOutlined />}
            onClick={() => setFilterMode('month')}
            style={{ flex: 1 }}
          >
            Theo tháng
          </Button>
        </Button.Group>
      </div>

      {filterMode === 'range' ? (
        <div className="mnt-m-filter-field">
          <label>Khoảng ngày</label>
          <RangePicker
            style={{ width: '100%' }}
            format="DD/MM/YYYY"
            placeholder={['Từ ngày', 'Đến ngày']}
            value={filters.dateRange}
            onChange={(val) => setFilters((f) => ({ ...f, dateRange: val }))}
            allowClear
          />
        </div>
      ) : (
        <div className="mnt-m-filter-field">
          <label>Tháng / Năm</label>
          <Space.Compact style={{ width: '100%' }}>
            <Select
              style={{ width: '55%' }}
              placeholder="Tháng"
              value={filters.month || undefined}
              onChange={(val) => setFilters((f) => ({ ...f, month: val || '' }))}
              allowClear
              options={MONTHS.map((m) => ({ value: m.value, label: m.label }))}
            />
            <Select
              style={{ width: '45%' }}
              placeholder="Năm"
              value={filters.year || undefined}
              onChange={(val) => setFilters((f) => ({ ...f, year: val || '' }))}
              allowClear
              options={YEARS.map((y) => ({ value: y, label: String(y) }))}
            />
          </Space.Compact>
        </div>
      )}

      <div className="mnt-m-filter-field">
        <label>Module</label>
        <Select
          style={{ width: '100%' }}
          value={filters.module}
          onChange={(val) => setFilters((f) => ({ ...f, module: val }))}
          options={MODULE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        />
      </div>

      <div className="mnt-m-filter-field">
        <label>Hành động</label>
        <Select
          style={{ width: '100%' }}
          value={filters.action}
          onChange={(val) => setFilters((f) => ({ ...f, action: val }))}
          options={ACTION_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        />
      </div>

      <div className="mnt-m-filter-field">
        <label>Tìm kiếm</label>
        <Input
          placeholder="Tìm theo tên, mô tả..."
          prefix={<SearchOutlined style={{ color: '#bbb' }} />}
          value={filters.search}
          onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
          onPressEnter={() => {
            handleFilter()
            setFilterOpen(false)
          }}
          allowClear
        />
      </div>
    </>
  )

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>

      {/* Thống kê nhanh — 1 hàng gọn */}
      <div
        className="fade-in"
        style={{
          display: 'flex',
          gap: 8,
          marginBottom: 12,
          flexWrap: 'nowrap',
          overflowX: 'auto',
        }}
      >
        {STAT_ITEMS.map(({ label, value, color }) => (
          <div
            key={label}
            style={{
              flex: '1 1 0',
              minWidth: 110,
              background: '#fff',
              borderRadius: 10,
              borderTop: `3px solid ${color}`,
              boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
              padding: '8px 10px',
              textAlign: 'center',
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 700, color, lineHeight: 1.2 }}>{value}</div>
            <div style={{ fontSize: 11, color: '#888', marginTop: 2, whiteSpace: 'nowrap' }}>{label}</div>
          </div>
        ))}
      </div>

      {isMobile ? (
        <>
          <div className="mnt-m-toolbar">
            <div className="mnt-m-toolbar-row">
              <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
                <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                  Lọc
                </Button>
              </Badge>
              <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
                <Tooltip title="Làm mới">
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={() => fetchLogs(page, pageSize, filters)}
                    loading={loading}
                    className="mnt-m-btn-icon mnt-m-btn-reload"
                    aria-label="Làm mới"
                  />
                </Tooltip>
                <Tooltip title={hasActiveFilters ? 'Xuất TXT theo bộ lọc' : 'Xuất toàn bộ log TXT'}>
                  <Button
                    icon={<FileTextOutlined />}
                    onClick={handleExportTxt}
                    loading={exporting}
                    className="mnt-m-btn-icon mnt-m-btn-export"
                    aria-label="Xuất TXT"
                  />
                </Tooltip>
              </div>
            </div>
          </div>

          <MaintenanceFilterDrawer
            open={filterOpen}
            onClose={() => setFilterOpen(false)}
            activeCount={activeFilterCount}
            onClear={() => {
              handleReset()
              setFilterOpen(false)
            }}
            onApply={() => {
              handleFilter()
              setFilterOpen(false)
            }}
          >
            {filterFields}
          </MaintenanceFilterDrawer>

          <div style={{ marginBottom: 8, fontSize: 13, color: '#888' }}>
            Hiển thị <strong>{logs.length}</strong> / <strong>{total}</strong> sự kiện
          </div>

          <LogMobileList items={logs} loading={loading} />

          {total > 0 && (
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
              <Pagination
                size="small"
                current={page}
                pageSize={pageSize}
                total={total}
                showSizeChanger
                pageSizeOptions={['20', '50', '100']}
                onChange={(p, ps) => handleTableChange({ current: p, pageSize: ps })}
              />
            </div>
          )}
        </>
      ) : (
        <>
          {/* Bộ lọc */}
          <Card
            className="fade-in glass"
            size="small"
            style={{ borderRadius: 12, marginBottom: 12, boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}
            styles={{ body: { padding: '12px 14px' } }}
          >
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, color: '#333', whiteSpace: 'nowrap' }}>
                <FilterOutlined style={{ color: '#1890ff' }} />
                Bộ lọc
              </span>

              <Button.Group size="middle">
                <Tooltip title="Khoảng ngày">
                  <Button
                    type={filterMode === 'range' ? 'primary' : 'default'}
                    icon={<CalendarOutlined />}
                    onClick={() => setFilterMode('range')}
                  />
                </Tooltip>
                <Tooltip title="Theo tháng">
                  <Button
                    type={filterMode === 'month' ? 'primary' : 'default'}
                    icon={<ScheduleOutlined />}
                    onClick={() => setFilterMode('month')}
                  />
                </Tooltip>
              </Button.Group>

              {filterMode === 'range' ? (
                <RangePicker
                  size="middle"
                  style={{ width: 240 }}
                  format="DD/MM/YYYY"
                  placeholder={['Từ ngày', 'Đến ngày']}
                  value={filters.dateRange}
                  onChange={(val) => setFilters((f) => ({ ...f, dateRange: val }))}
                  allowClear
                />
              ) : (
                <Space.Compact>
                  <Select
                    style={{ width: 110 }}
                    placeholder="Tháng"
                    value={filters.month || undefined}
                    onChange={(val) => setFilters((f) => ({ ...f, month: val || '' }))}
                    allowClear
                    options={MONTHS.map((m) => ({ value: m.value, label: m.label }))}
                  />
                  <Select
                    style={{ width: 90 }}
                    placeholder="Năm"
                    value={filters.year || undefined}
                    onChange={(val) => setFilters((f) => ({ ...f, year: val || '' }))}
                    allowClear
                    options={YEARS.map((y) => ({ value: y, label: String(y) }))}
                  />
                </Space.Compact>
              )}

              <Select
                style={{ width: 150 }}
                value={filters.module}
                onChange={(val) => setFilters((f) => ({ ...f, module: val }))}
                options={MODULE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />

              <Select
                style={{ width: 150 }}
                value={filters.action}
                onChange={(val) => setFilters((f) => ({ ...f, action: val }))}
                options={ACTION_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />

              <Input
                style={{ width: 200, flex: '1 1 160px', minWidth: 140, maxWidth: 280 }}
                placeholder="Tìm theo tên, mô tả..."
                prefix={<SearchOutlined style={{ color: '#bbb' }} />}
                value={filters.search}
                onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                onPressEnter={handleFilter}
                allowClear
              />

              <Space size={6} style={{ marginLeft: 'auto' }}>
                <Button
                  type="primary"
                  icon={<SearchOutlined />}
                  onClick={handleFilter}
                  className="btn-ripple"
                >
                  Lọc
                </Button>
                <Tooltip title="Đặt lại bộ lọc">
                  <Button
                    icon={<ClearOutlined />}
                    onClick={handleReset}
                    className="btn-ripple"
                  />
                </Tooltip>
                <Tooltip title="Làm mới">
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={() => fetchLogs(page, pageSize, filters)}
                    loading={loading}
                    className="btn-ripple"
                  />
                </Tooltip>
              </Space>
            </div>

            {/* Hiển thị filter đang áp dụng */}
            {hasActiveFilters && (
              <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#888' }}>Đang lọc:</span>
                {filterMode === 'range' && filters.dateRange && (
                  <Tag color="blue" closable onClose={() => setFilters((f) => ({ ...f, dateRange: null }))}>
                    {filters.dateRange[0].format('DD/MM')} → {filters.dateRange[1].format('DD/MM/YYYY')}
                  </Tag>
                )}
                {filterMode === 'month' && filters.month && (
                  <Tag color="blue" closable onClose={() => setFilters((f) => ({ ...f, month: '' }))}>
                    Tháng {filters.month}
                  </Tag>
                )}
                {filterMode === 'month' && filters.year && (
                  <Tag color="blue" closable onClose={() => setFilters((f) => ({ ...f, year: '' }))}>
                    Năm {filters.year}
                  </Tag>
                )}
                {filters.module && (
                  <Tag color="cyan" closable onClose={() => setFilters((f) => ({ ...f, module: '' }))}>
                    {MODULE_OPTIONS.find((o) => o.value === filters.module)?.label}
                  </Tag>
                )}
                {filters.action && (
                  <Tag
                    color={ACTION_TAG[filters.action]?.color || 'default'}
                    closable
                    onClose={() => setFilters((f) => ({ ...f, action: '' }))}
                  >
                    {ACTION_OPTIONS.find((o) => o.value === filters.action)?.label}
                  </Tag>
                )}
                {filters.search && (
                  <Tag closable onClose={() => setFilters((f) => ({ ...f, search: '' }))}>
                    "{filters.search}"
                  </Tag>
                )}
              </div>
            )}
          </Card>

          {/* Bảng dữ liệu */}
          <Card
            className="fade-in glass"
            style={{ borderRadius: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
          >
            <div style={{ marginBottom: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: '#888' }}>
                Hiển thị <strong>{logs.length}</strong> / <strong>{total}</strong> sự kiện
                <span style={{ marginLeft: 8, fontSize: 12, color: '#aaa' }}>
                  (lưu trữ tối đa 3 tháng gần nhất)
                </span>
              </span>
              <Tooltip title={
                hasActiveFilters
                  ? 'Xuất file TXT theo điều kiện lọc hiện tại'
                  : 'Xuất toàn bộ log ra file TXT'
              }>
                <Button
                  icon={<DownloadOutlined />}
                  onClick={handleExportTxt}
                  loading={exporting}
                  className="btn-ripple"
                >
                  Xuất TXT
                </Button>
              </Tooltip>
            </div>
            <Table
              columns={columns}
              dataSource={logs}
              rowKey="id"
              loading={loading}
              scroll={{ x: 1280 }}
              pagination={{
                current: page,
                pageSize,
                total,
                showSizeChanger: true,
                pageSizeOptions: ['20', '50', '100'],
                showTotal: (t) => `Tổng ${t} sự kiện`,
                onChange: (p, ps) => handleTableChange({ current: p, pageSize: ps }),
              }}
              rowClassName={(record) => {
                if (record.action === 'delete') return 'activity-log-row-delete'
                if (record.action === 'login') return 'activity-log-row-login'
                return ''
              }}
            />
          </Card>
        </>
      )}
    </div>
  )
}

export default Log
