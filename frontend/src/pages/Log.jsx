import { useEffect, useState, useCallback } from 'react'
import {
  Table, Card, Button, Space, Tag, Select, DatePicker,
  Row, Col, Statistic, Input, Tooltip, Badge,
} from 'antd'
import {
  ReloadOutlined, SearchOutlined, FilterOutlined,
  ClearOutlined, LoginOutlined, LogoutOutlined,
  PlusCircleOutlined, EditOutlined, DeleteOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons'
import api, { getResponseData } from '../utils/api'
import dayjs from 'dayjs'

const { RangePicker } = DatePicker
const { Option } = Select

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
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(false)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [filters, setFilters] = useState(defaultFilters)
  const [filterMode, setFilterMode] = useState('range') // 'range' | 'month'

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
      ellipsis: true,
      render: (name) => name || <span style={{ color: '#bbb' }}>—</span>,
    },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      key: 'description',
      ellipsis: true,
      render: (desc) => (
        <Tooltip title={desc}>
          <span style={{ color: '#555', fontSize: 13 }}>{desc || '—'}</span>
        </Tooltip>
      ),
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

  return (
    <div style={{ background: 'transparent', minHeight: '100%' }}>

      {/* Thống kê nhanh */}
      <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
        {[
          { label: 'Tổng sự kiện', value: total, color: '#1890ff' },
          { label: 'Đăng nhập', value: countByAction('login'), color: '#722ed1' },
          { label: 'Tạo mới', value: countByAction('create'), color: '#52c41a' },
          { label: 'Cập nhật', value: countByAction('update'), color: '#1890ff' },
          { label: 'Xóa', value: countByAction('delete'), color: '#ff4d4f' },
        ].map(({ label, value, color }) => (
          <Col xs={12} sm={4} key={label}>
            <Card
              size="small"
              className="fade-in"
              style={{ borderTop: `3px solid ${color}`, borderRadius: 12, textAlign: 'center' }}
              styles={{ body: { padding: '10px 12px' } }}
            >
              <div style={{ fontSize: 22, fontWeight: 'bold', color }}>{value}</div>
              <div style={{ fontSize: 12, color: '#888' }}>{label}</div>
            </Card>
          </Col>
        ))}
      </Row>

      {/* Bộ lọc */}
      <Card
        className="fade-in glass"
        style={{ borderRadius: 16, marginBottom: 16, boxShadow: '0 2px 8px rgba(0,0,0,0.06)' }}
      >
        <div style={{ marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center' }}>
          <FilterOutlined style={{ color: '#1890ff' }} />
          <span style={{ fontWeight: 600, color: '#333' }}>Bộ lọc</span>
          <div style={{ marginLeft: 'auto' }}>
            <Button.Group size="small">
              <Button
                type={filterMode === 'range' ? 'primary' : 'default'}
                onClick={() => setFilterMode('range')}
              >
                Khoảng ngày
              </Button>
              <Button
                type={filterMode === 'month' ? 'primary' : 'default'}
                onClick={() => setFilterMode('month')}
              >
                Theo tháng
              </Button>
            </Button.Group>
          </div>
        </div>

        <Row gutter={[10, 10]} align="middle">
          {filterMode === 'range' ? (
            <Col xs={24} sm={8}>
              <RangePicker
                style={{ width: '100%' }}
                format="DD/MM/YYYY"
                placeholder={['Từ ngày', 'Đến ngày']}
                value={filters.dateRange}
                onChange={(val) => setFilters((f) => ({ ...f, dateRange: val }))}
                allowClear
              />
            </Col>
          ) : (
            <>
              <Col xs={12} sm={4}>
                <Select
                  style={{ width: '100%' }}
                  placeholder="Tháng"
                  value={filters.month || undefined}
                  onChange={(val) => setFilters((f) => ({ ...f, month: val || '' }))}
                  allowClear
                >
                  {MONTHS.map((m) => (
                    <Option key={m.value} value={m.value}>{m.label}</Option>
                  ))}
                </Select>
              </Col>
              <Col xs={12} sm={4}>
                <Select
                  style={{ width: '100%' }}
                  placeholder="Năm"
                  value={filters.year || undefined}
                  onChange={(val) => setFilters((f) => ({ ...f, year: val || '' }))}
                  allowClear
                >
                  {YEARS.map((y) => (
                    <Option key={y} value={y}>{y}</Option>
                  ))}
                </Select>
              </Col>
            </>
          )}

          <Col xs={12} sm={4}>
            <Select
              style={{ width: '100%' }}
              value={filters.module}
              onChange={(val) => setFilters((f) => ({ ...f, module: val }))}
            >
              {MODULE_OPTIONS.map((o) => (
                <Option key={o.value} value={o.value}>{o.label}</Option>
              ))}
            </Select>
          </Col>

          <Col xs={12} sm={4}>
            <Select
              style={{ width: '100%' }}
              value={filters.action}
              onChange={(val) => setFilters((f) => ({ ...f, action: val }))}
            >
              {ACTION_OPTIONS.map((o) => (
                <Option key={o.value} value={o.value}>{o.label}</Option>
              ))}
            </Select>
          </Col>

          <Col xs={24} sm={filterMode === 'range' ? 5 : 8}>
            <Input
              placeholder="Tìm theo tên, mô tả..."
              prefix={<SearchOutlined style={{ color: '#bbb' }} />}
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
              onPressEnter={handleFilter}
              allowClear
            />
          </Col>

          <Col xs={24} sm={3}>
            <Space>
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
          </Col>
        </Row>

        {/* Hiển thị filter đang áp dụng */}
        {(filters.module || filters.action || filters.search ||
          (filterMode === 'range' && filters.dateRange) ||
          (filterMode === 'month' && (filters.month || filters.year))) && (
          <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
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
        </div>
        <Table
          columns={columns}
          dataSource={logs}
          rowKey="id"
          loading={loading}
          scroll={{ x: 1000 }}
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
    </div>
  )
}

export default Log
