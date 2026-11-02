import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Button,
  Card,
  Col,
  DatePicker,
  Empty,
  Row,
  Select,
  Spin,
  Table,
  Tag,
  Tooltip,
  message,
} from 'antd'
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  ClockCircleOutlined,
  DollarOutlined,
  FileTextOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getAllPaginatedData, getResponseObject } from '../../utils/api'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from '../Maintenance/hooks'
import { ExportMenu, FilterButton, PageToolbar, ReloadButton, StatCards } from '../../components/ui'
import AdvancedFilterPanel from '../../components/incidentsRepairs/AdvancedFilterPanel'
import ListPaginationBar from '../../components/incidentsRepairs/ListPaginationBar'
import MaintenanceFilterDrawer from '../Maintenance/components/mobile/MaintenanceFilterDrawer'
import { DEFAULT_LIST_PAGE_SIZE, parsePaginatedList } from '../../utils/incidentRepairQuery'
import useIsMobile from '../../hooks/useIsMobile'
import { CHART_SERIES, TONE } from '../../theme'
import RevenueTopBuildings from './components/RevenueTopBuildings'
import RevenueMobileList from './components/mobile/RevenueMobileList'
import { exportRevenueExcel, exportRevenuePdf, printRevenueReport, resolveRevenueFilterLabels } from './exportHelpers'
import { formatReturnDate, formatVnd, formatVndCompact, getRevenueDate, getRevenueTitle } from './utils'
import { isChargeableRepair } from '../repairs/utils'
import '../repairs/repairs.css'
import './repairRevenue.css'
import '../Maintenance/maintenance.css'

const MONTH_OPTIONS = Array.from({ length: 12 }, (_, i) => ({ value: i + 1, label: `Tháng ${i + 1}` }))

const parseMonth = (raw) => {
  const m = parseInt(raw, 10)
  return Number.isFinite(m) && m >= 1 && m <= 12 ? m : null
}

const getInitialOperatingYear = (searchParams) => {
  const fromUrl = parseInt(searchParams.get('operating_year'), 10)
  if (Number.isFinite(fromUrl)) return fromUrl
  try {
    const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
    if (Number.isFinite(v)) return v
  } catch (_) {}
  return dayjs().year()
}

/** Doanh thu theo tháng (cột) — bấm cột để lọc tháng, bấm lại để bỏ. */
const RevenueMonthChart = ({ months = [], year, month, loading, onSelect }) => {
  const max = Math.max(1, ...months.map((m) => Number(m.total_cost) || 0))
  const total = months.reduce((s, m) => s + (Number(m.total_cost) || 0), 0)
  return (
    <Card
      size="small"
      className="revenue-side-card"
      loading={loading && !months.length}
      title={`Theo tháng · ${year}`}
      extra={<span className="revenue-muted">{formatVndCompact(total)}</span>}
    >
      {total === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có doanh thu trong năm" />
      ) : (
        <div className="revenue-months" role="img" aria-label={`Doanh thu theo tháng năm ${year}`}>
          {months.map((m) => {
            const v = Number(m.total_cost) || 0
            return (
              <Tooltip key={m.month} title={`Tháng ${m.month}: ${formatVnd(v)} · ${m.count} phiếu`}>
                <button
                  type="button"
                  className={`revenue-month${month === m.month ? ' is-active' : ''}${month && month !== m.month ? ' is-dim' : ''}`}
                  onClick={() => onSelect(month === m.month ? null : m.month)}
                >
                  <span className="revenue-month-bar" style={{ height: `${(v / max) * 100}%`, background: CHART_SERIES.repair }} />
                  <span className="revenue-month-label">{m.month}</span>
                </button>
              </Tooltip>
            )
          })}
        </div>
      )}
    </Card>
  )
}

/**
 * Tab Doanh thu (trang Sửa chữa). Doanh thu = phiếu có chi phí thực tế, đã trả hoặc đã Hoàn thành / Đã trả,
 * tính theo **ngày ghi nhận doanh thu** (ngày trả → dự kiến → cập nhật), không theo ngày nhận phiếu.
 * Năm / tháng / công trình / hệ thống / thiết bị lọc chung cho bảng, thẻ, biểu đồ (backend `revenue-summary`).
 */
const RepairRevenuePage = () => {
  const isMobile = useIsMobile()
  const [searchParams, setSearchParams] = useSearchParams()
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterVisible, setFilterVisible] = useState(false)
  const [repairs, setRepairs] = useState([])
  const [loading, setLoading] = useState(false)
  const [summary, setSummary] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [exportLoading, setExportLoading] = useState(false)
  const [filterOptions, setFilterOptions] = useState({ buildingNames: [], systemTypeNames: [], equipmentNames: [] })
  const [filters, setFilters] = useState(() => ({
    building_name: searchParams.get('building_name') || null,
    month: parseMonth(searchParams.get('month')),
  }))
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_LIST_PAGE_SIZE })
  const [totalCount, setTotalCount] = useState(0)
  const [activeOperatingYear, setActiveOperatingYear] = useState(() => getInitialOperatingYear(searchParams))
  const { years: operatingYearsList } = useOperatingYears()

  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  // Deep link từ Tổng quan: ?tab=revenue&operating_year=&month=&building_name=
  useEffect(() => {
    const name = searchParams.get('building_name')
    const month = searchParams.has('month') ? parseMonth(searchParams.get('month')) : undefined
    setFilters((prev) => {
      const next = { ...prev }
      if (name && prev.building_name !== name) next.building_name = name
      if (month !== undefined && prev.month !== month) next.month = month
      return next.building_name === prev.building_name && next.month === prev.month ? prev : next
    })
    const y = parseInt(searchParams.get('operating_year'), 10)
    if (Number.isFinite(y)) setActiveOperatingYear(y)
  }, [searchParams])

  const buildParams = useCallback(({ includePagination = true } = {}) => {
    const params = { cache_ttl: 60, revenue_only: 1 }
    if (includePagination) {
      params.page = pagination.current
      params.page_size = pagination.pageSize
    }
    if (activeOperatingYear) params.operating_year = activeOperatingYear
    if (filters.month) params.month = filters.month
    if (filters.building_name) params.building_name = filters.building_name
    if (filters.system_type_name) params.system_type_name = filters.system_type_name
    if (filters.equipment_name) params.equipment_name = filters.equipment_name
    if (filters.return_start_date) params.return_start_date = filters.return_start_date
    if (filters.return_end_date) params.return_end_date = filters.return_end_date
    return params
  }, [activeOperatingYear, filters, pagination.current, pagination.pageSize])

  const fetchFilterOptions = useCallback(async () => {
    try {
      const params = { cache_ttl: 300, revenue_only: 1 }
      if (activeOperatingYear) params.operating_year = activeOperatingYear
      const response = await api.get('/repairs/revenue-filter-options/', { params })
      const data = response?.data || {}
      setFilterOptions({
        buildingNames: Array.isArray(data.building_names) ? data.building_names : [],
        systemTypeNames: Array.isArray(data.system_type_names) ? data.system_type_names : [],
        equipmentNames: Array.isArray(data.equipment_names) ? data.equipment_names : [],
      })
    } catch (error) {
      console.error('[RepairRevenue] filter options:', error)
      setFilterOptions({ buildingNames: [], systemTypeNames: [], equipmentNames: [] })
    }
  }, [activeOperatingYear])

  const fetchRepairs = useCallback(async () => {
    try {
      setLoading(true)
      const response = await api.get('/repairs/', { params: buildParams({ includePagination: true }) })
      const { results, count } = parsePaginatedList(response)
      setRepairs(results)
      setTotalCount(count)
    } catch (error) {
      message.error('Lỗi khi tải danh sách doanh thu sửa chữa')
      setRepairs([])
      setTotalCount(0)
    } finally {
      setLoading(false)
    }
  }, [buildParams])

  const fetchSummary = useCallback(async () => {
    try {
      setSummaryLoading(true)
      const response = await api.get('/repairs/revenue-summary/', { params: buildParams({ includePagination: false }) })
      setSummary(getResponseObject(response) || null)
    } catch (error) {
      console.error('[RepairRevenue] summary:', error)
      setSummary(null)
    } finally {
      setSummaryLoading(false)
    }
  }, [buildParams])

  useEffect(() => {
    fetchFilterOptions()
  }, [fetchFilterOptions])

  useEffect(() => {
    setPagination((p) => ({ ...p, current: 1 }))
  }, [filters, activeOperatingYear])

  useEffect(() => {
    fetchRepairs()
  }, [fetchRepairs])

  // Thẻ / biểu đồ không phụ thuộc trang đang xem
  useEffect(() => {
    fetchSummary()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, activeOperatingYear])

  const reload = () => {
    fetchRepairs()
    fetchSummary()
  }

  const yearOptions = useMemo(() => {
    const currentYear = dayjs().year()
    const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
    return [...new Set([currentYear, activeOperatingYear, ...fromApi, currentYear - 1, currentYear - 2])]
      .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
      .sort((a, b) => b - a)
      .map((y) => ({ label: String(y), value: y }))
  }, [operatingYearsList, activeOperatingYear])

  const totalCost = Number(summary?.total_cost) || 0
  const count = Number(summary?.count) || 0
  const previousTotal = Number(summary?.previous?.total_cost) || 0
  const change = previousTotal > 0 ? Math.round(((totalCost - previousTotal) / previousTotal) * 100) : null
  const periodLabel = filters.month ? `T${filters.month}/${activeOperatingYear}` : `năm ${activeOperatingYear}`

  const goRepairsAttention = (attention) => {
    setSearchParams(() => {
      const next = new URLSearchParams()
      next.set('attention', attention)
      return next
    })
  }

  const kpis = [
    {
      key: 'total',
      label: `Doanh thu ${periodLabel}`,
      value: formatVndCompact(totalCost),
      tone: 'success',
      icon: <DollarOutlined />,
      hint: formatVnd(totalCost),
    },
    {
      key: 'count',
      label: 'Số phiếu',
      value: count,
      tone: 'info',
      icon: <FileTextOutlined />,
      hint: count ? `TB ${formatVndCompact(totalCost / count)}/phiếu` : null,
    },
    {
      key: 'change',
      label: `So cùng kỳ ${activeOperatingYear - 1}`,
      value: change == null ? '—' : `${change >= 0 ? '+' : ''}${change}%`,
      tone: change == null ? 'neutral' : change >= 0 ? 'success' : 'danger',
      icon: change != null && change < 0 ? <ArrowDownOutlined /> : <ArrowUpOutlined />,
      hint: previousTotal > 0 ? `Cùng kỳ: ${formatVndCompact(previousTotal)}` : 'Chưa có số liệu cùng kỳ',
    },
    {
      key: 'pipeline',
      label: 'Sắp có',
      value: formatVndCompact(summary?.pipeline?.estimated),
      tone: 'neutral',
      icon: <ClockCircleOutlined />,
      hint: `${summary?.pipeline?.count ?? 0} phiếu thu phí đang sửa (dự kiến)`,
    },
    {
      key: 'missing',
      label: 'Thu phí chưa nhập giá',
      value: summary?.missing_cost ?? 0,
      tone: summary?.missing_cost ? 'warning' : 'neutral',
      icon: <WarningOutlined />,
      hint: summary?.missing_cost ? 'Bấm để mở danh sách và nhập giá' : 'Đã nhập đủ',
    },
  ]

  const handleExport = async (type) => {
    try {
      setExportLoading(true)
      const rows = await getAllPaginatedData('/repairs', buildParams({ includePagination: false }))
      if (!rows.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      const filterLabels = resolveRevenueFilterLabels({ filters, operatingYear: activeOperatingYear, totalCost })
      if (type === 'excel') await exportRevenueExcel(rows, totalCost, { filterLabels })
      else if (type === 'pdf') await exportRevenuePdf(rows, { totalCost, filterLabels, year: activeOperatingYear })
      else await printRevenueReport(rows, { totalCost, filterLabels, year: activeOperatingYear, mode: 'print' })
    } catch (error) {
      message.error('Lỗi khi xuất dữ liệu')
    } finally {
      setExportLoading(false)
    }
  }

  const openRepair = (record) => setSearchParams(() => new URLSearchParams({ id: String(record.id) }))

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 52,
      align: 'center',
      render: (_, __, index) => (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Ngày ghi nhận',
      key: 'revenue_date',
      width: 112,
      align: 'center',
      render: (_, record) => formatReturnDate(getRevenueDate(record)),
    },
    {
      title: 'Nội dung phiếu',
      key: 'title',
      ellipsis: true,
      render: (_, record) => (
        <div className="revenue-title-cell">
          <span className="revenue-title-main" title={getRevenueTitle(record)}>{getRevenueTitle(record)}</span>
          <span className="revenue-title-sub">
            {[record.building_name, record.system_type_name].filter(Boolean).join(' · ') || '—'}
          </span>
        </div>
      ),
    },
    {
      title: 'Thiết bị',
      key: 'equipment',
      width: '16%',
      ellipsis: true,
      render: (_, r) => r.equipment_name || '—',
    },
    {
      title: 'Nơi SC',
      dataIndex: 'repair_location',
      key: 'repair_location',
      width: 96,
      align: 'center',
      render: (loc) => (loc === 'at_company' ? <Tag>Công ty</Tag> : loc === 'at_site' ? <Tag>Công trình</Tag> : '—'),
    },
    {
      title: 'Dự kiến',
      dataIndex: 'estimated_cost',
      key: 'estimated_cost',
      width: 110,
      align: 'right',
      render: (val) => (Number(val) > 0 ? <span className="revenue-muted">{formatVndCompact(val)}</span> : '—'),
    },
    {
      title: 'Thực thu',
      dataIndex: 'actual_cost',
      key: 'actual_cost',
      width: 140,
      align: 'right',
      render: (val, record) => {
        const est = Number(record.estimated_cost) || 0
        const act = Number(val) || 0
        const diff = est > 0 ? act - est : 0
        return (
          <span className="revenue-cost-cell" title={diff ? `Lệch dự kiến ${diff > 0 ? '+' : ''}${formatVnd(diff)}` : undefined}>
            {formatVnd(val)}
          </span>
        )
      },
    },
  ]

  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))
  const activeFilterCount = [
    filters.building_name,
    filters.system_type_name,
    filters.equipment_name,
    filters.return_start_date || filters.return_end_date,
  ].filter(Boolean).length

  const selectProps = (key, placeholder, options) => ({
    placeholder,
    style: { width: '100%' },
    allowClear: true,
    showSearch: true,
    filterOption: (input, option) => (option?.label ?? '').toLowerCase().includes(input.toLowerCase()),
    value: filters[key] || undefined,
    onChange: (value) => setFilters((prev) => ({ ...prev, [key]: value || null })),
    options: options.map((name) => ({ label: name, value: name })),
  })

  const rangePicker = (
    <DatePicker.RangePicker
      placeholder={['Ghi nhận từ', 'Ghi nhận đến']}
      style={{ width: '100%' }}
      value={
        filters.return_start_date && filters.return_end_date
          ? [dayjs(filters.return_start_date), dayjs(filters.return_end_date)]
          : null
      }
      onChange={(dates) => setFilters((prev) => ({
        ...prev,
        return_start_date: dates?.[0] ? dates[0].format('YYYY-MM-DD') : null,
        return_end_date: dates?.[1] ? dates[1].format('YYYY-MM-DD') : null,
      }))}
    />
  )

  const filterFields = [
    ['Công trình', <Select {...selectProps('building_name', 'Công trình', filterOptions.buildingNames)} />],
    ['Hệ thống', <Select {...selectProps('system_type_name', 'Hệ thống', filterOptions.systemTypeNames)} />],
    ['Thiết bị', <Select {...selectProps('equipment_name', 'Thiết bị', filterOptions.equipmentNames)} />],
    ['Ngày ghi nhận', rangePicker],
  ]
  const clearFilters = () => setFilters((prev) => ({ month: prev.month }))

  const paginationBar = (
    <ListPaginationBar
      totalCount={totalCount}
      current={pagination.current}
      pageSize={pagination.pageSize}
      totalPages={totalPages}
      noun="phiếu"
      emptyLabel="Không có dữ liệu"
      pageSizeOptions={[10, 20, 50]}
      onPageSizeChange={(size) => setPagination((p) => ({ ...p, pageSize: size, current: 1 }))}
      onPrev={() => setPagination((p) => ({ ...p, current: p.current - 1 }))}
      onNext={() => setPagination((p) => ({ ...p, current: p.current + 1 }))}
    />
  )

  const sidePanels = (
    <>
      <RevenueMonthChart
        months={summary?.by_month || []}
        year={activeOperatingYear}
        month={filters.month}
        loading={summaryLoading}
        onSelect={(m) => setFilters((prev) => ({ ...prev, month: m }))}
      />
      <RevenueTopBuildings
        items={summary?.by_building || []}
        loading={summaryLoading}
        activeName={filters.building_name}
        onSelect={(buildingName) => setFilters((prev) => ({
          ...prev,
          building_name: prev.building_name === buildingName ? null : buildingName,
        }))}
      />
      <Card size="small" className="revenue-side-card" title="Theo nơi sửa">
        {['at_site', 'at_company'].map((loc) => {
          const row = summary?.by_location?.[loc]
          const share = totalCost > 0 ? Math.round(((Number(row?.total_cost) || 0) / totalCost) * 100) : 0
          return (
            <div key={loc} className="revenue-loc-row">
              <span>{loc === 'at_site' ? 'Tại công trình' : 'Tại công ty'}</span>
              <span className="revenue-muted">{row?.count || 0} phiếu</span>
              <strong>{formatVndCompact(row?.total_cost)}</strong>
              <span className="revenue-muted">{share}%</span>
            </div>
          )
        })}
      </Card>
    </>
  )

  return (
    <div className="revenue-page">
      <Card className="fade-in glass">
        <PageToolbar
          left={(
            <>
              <Select value={activeOperatingYear} onChange={setActiveOperatingYear} style={{ width: 96 }} options={yearOptions} aria-label="Năm" />
              <Select
                value={filters.month ?? undefined}
                onChange={(v) => setFilters((prev) => ({ ...prev, month: v ?? null }))}
                options={MONTH_OPTIONS}
                style={{ width: 120 }}
                placeholder="Cả năm"
                allowClear
                aria-label="Tháng"
              />
            </>
          )}
          right={(
            <>
              <FilterButton
                active={isMobile ? filterOpen : filterVisible}
                count={activeFilterCount}
                onClick={() => (isMobile ? setFilterOpen(true) : setFilterVisible((v) => !v))}
              />
              <ReloadButton onClick={reload} />
              <ExportMenu
                loading={exportLoading}
                items={[
                  { key: 'excel', label: 'Xuất Excel', onClick: () => handleExport('excel') },
                  { key: 'pdf', label: 'Xuất PDF', onClick: () => handleExport('pdf') },
                  { key: 'print', label: 'In', onClick: () => handleExport('print') },
                ]}
              />
            </>
          )}
        />

        <StatCards
          className="revenue-kpi-cards"
          items={kpis}
          loading={summaryLoading && !summary}
          onItemClick={(key) => {
            if (key === 'missing' && summary?.missing_cost) goRepairsAttention('no_cost')
          }}
        />

        {isMobile ? (
          <>
            <MaintenanceFilterDrawer
              open={filterOpen}
              onClose={() => setFilterOpen(false)}
              activeCount={activeFilterCount}
              onClear={clearFilters}
            >
              {filterFields.map(([label, field]) => (
                <div key={label} className="mnt-m-filter-field">
                  <label>{label}</label>
                  {field}
                </div>
              ))}
            </MaintenanceFilterDrawer>
            <Spin spinning={loading}>
              <RevenueMobileList items={repairs} totalCost={totalCost} onOpen={openRepair} />
            </Spin>
            {paginationBar}
            <div className="revenue-side-mobile">{sidePanels}</div>
          </>
        ) : (
          <>
            <AdvancedFilterPanel visible={filterVisible}>
              <Row gutter={[12, 12]} align="middle">
                {filterFields.map(([label, field]) => (
                  <Col key={label} xs={24} sm={12} md={6}>{field}</Col>
                ))}
                <Col span={24}>
                  <Button onClick={clearFilters}>Xóa bộ lọc</Button>
                </Col>
              </Row>
            </AdvancedFilterPanel>

            <div className="revenue-layout">
              <div className="revenue-main">
                <Table
                  className="revenue-table"
                  columns={columns}
                  dataSource={repairs}
                  loading={loading}
                  sticky={{ offsetHeader: 64 }}
                  rowKey="id"
                  tableLayout="fixed"
                  pagination={false}
                  rowClassName={(record) => (isChargeableRepair(record) ? 'task-row-chargeable' : '')}
                  onRow={(record) => ({ onClick: () => openRepair(record), title: 'Mở phiếu sửa chữa' })}
                  locale={{ emptyText: <Empty description={`Không có doanh thu ${periodLabel}`} /> }}
                  summary={() => (
                    <Table.Summary fixed>
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0} colSpan={6} align="right">
                          <strong>Tổng thực thu (theo bộ lọc)</strong>
                        </Table.Summary.Cell>
                        <Table.Summary.Cell index={1} align="right">
                          <strong className="revenue-cost-cell" style={{ color: TONE.success.color }}>{formatVnd(totalCost)}</strong>
                        </Table.Summary.Cell>
                      </Table.Summary.Row>
                    </Table.Summary>
                  )}
                />
                {paginationBar}
              </div>
              <aside className="revenue-side">{sidePanels}</aside>
            </div>
          </>
        )}
      </Card>
    </div>
  )
}

export default RepairRevenuePage
