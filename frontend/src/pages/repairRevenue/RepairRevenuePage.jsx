import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Table,
  Button,
  Card,
  Row,
  Col,
  Select,
  DatePicker,
  message,
  Empty,
  Badge,
  Tooltip,
} from 'antd'
import {
  PrinterOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  FilterOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getAllPaginatedData, getResponseObject } from '../../utils/api'
import { useOperatingYears, OPERATING_YEAR_STORAGE_KEY } from '../Maintenance/hooks'
import ModuleActionBar from '../../components/incidentsRepairs/ModuleActionBar'
import AdvancedFilterPanel from '../../components/incidentsRepairs/AdvancedFilterPanel'
import ListPaginationBar from '../../components/incidentsRepairs/ListPaginationBar'
import { DEFAULT_LIST_PAGE_SIZE, parsePaginatedList } from '../../utils/incidentRepairQuery'
import RevenueKpiCards from './components/RevenueKpiCards'
import RevenueTopBuildings from './components/RevenueTopBuildings'
import RevenueMobileList from './components/mobile/RevenueMobileList'
import MaintenanceFilterDrawer from '../Maintenance/components/mobile/MaintenanceFilterDrawer'
import { exportRevenueExcel, exportRevenuePdf, printRevenueReport, resolveRevenueFilterLabels } from './exportHelpers'
import { formatReturnDate, formatVnd, getRevenueDate, getRevenueTitle } from './utils'
import { isChargeableRepair } from '../repairs/utils'
import '../repairs/repairs.css'
import useIsMobile from '../../hooks/useIsMobile'
import './repairRevenue.css'
import '../Maintenance/maintenance.css'

const RepairRevenuePage = () => {
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const [searchParams] = useSearchParams()
  const [repairs, setRepairs] = useState([])
  const [loading, setLoading] = useState(false)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [filterVisible, setFilterVisible] = useState(false)
  const [filterOptions, setFilterOptions] = useState({
    buildingNames: [],
    systemTypeNames: [],
    equipmentNames: [],
  })
  const buildingFromUrl = searchParams.get('building_name')
  const [filters, setFilters] = useState(() => (
    buildingFromUrl ? { building_name: buildingFromUrl } : {}
  ))
  const [pagination, setPagination] = useState({ current: 1, pageSize: DEFAULT_LIST_PAGE_SIZE })
  const [totalCount, setTotalCount] = useState(0)
  const [totalCost, setTotalCost] = useState(0)
  const [summaryCount, setSummaryCount] = useState(0)
  const [topBuildings, setTopBuildings] = useState([])

  const getInitialOperatingYear = () => {
    try {
      const v = parseInt(localStorage.getItem(OPERATING_YEAR_STORAGE_KEY), 10)
      if (Number.isFinite(v)) return v
    } catch (_) {}
    return dayjs().year()
  }
  const [activeOperatingYear, setActiveOperatingYear] = useState(getInitialOperatingYear)
  const { years: operatingYearsList } = useOperatingYears()

  useEffect(() => {
    try {
      localStorage.setItem(OPERATING_YEAR_STORAGE_KEY, String(activeOperatingYear))
    } catch (_) {}
  }, [activeOperatingYear])

  useEffect(() => {
    const name = searchParams.get('building_name')
    if (name) {
      setFilters((prev) => (prev.building_name === name ? prev : { ...prev, building_name: name }))
    }
  }, [searchParams])

  const buildRevenueParams = useCallback(
    ({ includePagination = true } = {}) => {
      const params = {
        cache_ttl: 60,
        revenue_only: 1,
      }
      if (includePagination) {
        params.page = pagination.current
        params.page_size = pagination.pageSize
      }
      if (activeOperatingYear) params.operating_year = activeOperatingYear
      if (filters.building_name) params.building_name = filters.building_name
      if (filters.system_type_name) params.system_type_name = filters.system_type_name
      if (filters.equipment_name) params.equipment_name = filters.equipment_name
      if (filters.return_start_date) params.return_start_date = filters.return_start_date
      if (filters.return_end_date) params.return_end_date = filters.return_end_date
      return params
    },
    [activeOperatingYear, filters, pagination.current, pagination.pageSize],
  )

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
      const response = await api.get('/repairs/', {
        params: buildRevenueParams({ includePagination: true }),
      })
      const { results, count } = parsePaginatedList(response)
      setRepairs(results)
      setTotalCount(count)
    } catch (error) {
      message.error('Lỗi khi tải danh sách doanh thu sửa chữa')
      console.error(error)
      setRepairs([])
      setTotalCount(0)
    } finally {
      setLoading(false)
    }
  }, [buildRevenueParams])

  const fetchRevenueSummary = useCallback(async () => {
    try {
      setSummaryLoading(true)
      const response = await api.get('/repairs/revenue-summary/', {
        params: buildRevenueParams({ includePagination: false }),
      })
      const data = getResponseObject(response) || {}
      setTotalCost(Number(data.total_cost || 0))
      setSummaryCount(Number(data.count || 0))
      setTopBuildings(Array.isArray(data.by_building) ? data.by_building : [])
    } catch (error) {
      console.error('[RepairRevenue] summary:', error)
      setTotalCost(0)
      setSummaryCount(0)
      setTopBuildings([])
    } finally {
      setSummaryLoading(false)
    }
  }, [buildRevenueParams])

  useEffect(() => {
    fetchFilterOptions()
  }, [fetchFilterOptions])

  useEffect(() => {
    setPagination((p) => ({ ...p, current: 1 }))
  }, [filters, activeOperatingYear])

  useEffect(() => {
    fetchRepairs()
    fetchRevenueSummary()
  }, [fetchRepairs, fetchRevenueSummary])

  const yearOptions = useMemo(() => {
    const currentYear = dayjs().year()
    const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
    const fallback = [currentYear - 2, currentYear - 1, currentYear, currentYear + 1, currentYear + 2]
    return [...new Set([currentYear, activeOperatingYear, ...fromApi, ...fallback])]
      .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
      .sort((a, b) => b - a)
      .map((y) => ({ label: String(y), value: y }))
  }, [operatingYearsList, activeOperatingYear])

  const [exportLoading, setExportLoading] = useState(false)

  const getExportDataset = async () =>
    getAllPaginatedData('/repairs', buildRevenueParams({ includePagination: false }))

  const handleExport = async (type) => {
    try {
      setExportLoading(true)
      const rows = await getExportDataset()
      if (!rows.length) {
        message.warning('Không có dữ liệu để xuất')
        return
      }
      const filterLabels = resolveRevenueFilterLabels({
        filters,
        operatingYear: activeOperatingYear,
        totalCost,
      })
      if (type === 'excel') await exportRevenueExcel(rows, totalCost, { filterLabels })
      else if (type === 'pdf') await exportRevenuePdf(rows, { totalCost, filterLabels, year: activeOperatingYear })
      else await printRevenueReport(rows, { totalCost, filterLabels, year: activeOperatingYear, mode: 'print' })
    } catch (error) {
      console.error(error)
      message.error('Lỗi khi xuất dữ liệu')
    } finally {
      setExportLoading(false)
    }
  }

  const columns = [
    {
      title: 'STT',
      key: 'stt',
      width: 52,
      align: 'center',
      render: (_, __, index) =>
        (pagination.current - 1) * pagination.pageSize + index + 1,
    },
    {
      title: 'Ngày trả',
      dataIndex: 'revenue_date',
      key: 'revenue_date',
      width: 104,
      align: 'center',
      render: (_, record) => formatReturnDate(getRevenueDate(record)),
    },
    {
      title: 'Nội dung phiếu',
      key: 'title',
      ellipsis: true,
      render: (_, record) => (
        <div className="revenue-title-cell">
          <span className="revenue-title-main" title={getRevenueTitle(record)}>
            {getRevenueTitle(record)}
          </span>
          <span className="revenue-title-sub">
            {[
              record.building_name || record.equipment?.building?.name,
              record.system_type_name || record.equipment?.system_type?.name,
            ]
              .filter(Boolean)
              .join(' · ') || '—'}
          </span>
        </div>
      ),
    },
    {
      title: 'Thiết bị',
      key: 'equipment',
      width: '16%',
      ellipsis: true,
      render: (_, r) => r.equipment_name || r.equipment?.name || '—',
    },
    {
      title: 'Chi phí',
      dataIndex: 'actual_cost',
      key: 'actual_cost',
      width: 140,
      align: 'right',
      render: (val) => <span className="revenue-cost-cell">{formatVnd(val)}</span>,
    },
  ]

  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))

  const activeFilterCount = useMemo(() => {
    let count = 0
    if (filters.building_name) count += 1
    if (filters.system_type_name) count += 1
    if (filters.equipment_name) count += 1
    if (filters.return_start_date || filters.return_end_date) count += 1
    return count
  }, [filters])

  const handleClearFilters = () => setFilters({})

  const filterFields = (
    <>
      <div className="mnt-m-filter-field">
        <label>Công trình</label>
        <Select
          placeholder="Công trình"
          style={{ width: '100%' }}
          allowClear
          showSearch
          filterOption={(input, option) =>
            (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
          }
          value={filters.building_name}
          onChange={(value) => setFilters((prev) => ({ ...prev, building_name: value || null }))}
          options={filterOptions.buildingNames.map((name) => ({ label: name, value: name }))}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Hệ thống</label>
        <Select
          placeholder="Hệ thống"
          style={{ width: '100%' }}
          allowClear
          showSearch
          filterOption={(input, option) =>
            (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
          }
          value={filters.system_type_name}
          onChange={(value) => setFilters((prev) => ({ ...prev, system_type_name: value || null }))}
          options={filterOptions.systemTypeNames.map((name) => ({ label: name, value: name }))}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Thiết bị</label>
        <Select
          placeholder="Thiết bị"
          style={{ width: '100%' }}
          allowClear
          showSearch
          filterOption={(input, option) =>
            (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
          }
          value={filters.equipment_name}
          onChange={(value) => setFilters((prev) => ({ ...prev, equipment_name: value || null }))}
          options={filterOptions.equipmentNames.map((name) => ({ label: name, value: name }))}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Ngày trả</label>
        <DatePicker.RangePicker
          placeholder={['Ngày trả từ', 'Ngày trả đến']}
          style={{ width: '100%' }}
          value={
            filters.return_start_date && filters.return_end_date
              ? [dayjs(filters.return_start_date), dayjs(filters.return_end_date)]
              : null
          }
          onChange={(dates) => {
            if (dates?.[0] && dates?.[1]) {
              setFilters((prev) => ({
                ...prev,
                return_start_date: dates[0].format('YYYY-MM-DD'),
                return_end_date: dates[1].format('YYYY-MM-DD'),
              }))
            } else {
              setFilters((prev) => ({
                ...prev,
                return_start_date: null,
                return_end_date: null,
              }))
            }
          }}
        />
      </div>
    </>
  )

  return (
    <div className="revenue-page" style={{ background: 'transparent', minHeight: '100%' }}>
      <Card
        className="fade-in glass"
        style={{ borderRadius: 16, boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
      >
        {isMobile ? (
          <>
            <div className="mnt-m-toolbar">
              <div className="mnt-m-toolbar-row">
                <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
                  <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                    Lọc
                  </Button>
                </Badge>
                <Select
                  value={activeOperatingYear}
                  onChange={setActiveOperatingYear}
                  style={{ minWidth: 100, flex: 1 }}
                  options={yearOptions}
                />
                <div className="mnt-m-toolbar-actions">
                  <Tooltip title="Làm mới">
                    <Button
                      icon={<ReloadOutlined />}
                      onClick={() => {
                        fetchRepairs()
                        fetchRevenueSummary()
                      }}
                      className="mnt-m-btn-icon mnt-m-btn-reload"
                      aria-label="Làm mới"
                    />
                  </Tooltip>
                  <Tooltip title="In">
                    <Button
                      icon={<PrinterOutlined />}
                      loading={exportLoading}
                      onClick={() => handleExport('print')}
                      className="mnt-m-btn-icon mnt-m-btn-print"
                      aria-label="In"
                    />
                  </Tooltip>
                  <Tooltip title="Xuất Excel">
                    <Button
                      icon={<FileExcelOutlined />}
                      loading={exportLoading}
                      onClick={() => handleExport('excel')}
                      className="mnt-m-btn-icon mnt-m-btn-excel"
                      aria-label="Xuất Excel"
                    />
                  </Tooltip>
                  <Tooltip title="Xuất PDF">
                    <Button
                      icon={<FilePdfOutlined />}
                      loading={exportLoading}
                      onClick={() => handleExport('pdf')}
                      className="mnt-m-btn-icon mnt-m-btn-pdf"
                      aria-label="Xuất PDF"
                    />
                  </Tooltip>
                </div>
              </div>
            </div>

            <RevenueKpiCards
              count={summaryCount}
              totalCost={totalCost}
              loading={summaryLoading}
            />

            <MaintenanceFilterDrawer
              open={filterOpen}
              onClose={() => setFilterOpen(false)}
              activeCount={activeFilterCount}
              onClear={handleClearFilters}
            >
              {filterFields}
            </MaintenanceFilterDrawer>

            <RevenueMobileList items={repairs} totalCost={totalCost} />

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
          </>
        ) : (
          <>
            <ModuleActionBar
              left={(
                <>
                  <Button
                    icon={<FilterOutlined />}
                    onClick={() => setFilterVisible((v) => !v)}
                    className={`page-pill-btn equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
                  >
                    Bộ lọc
                  </Button>
                  <Button
                    icon={<ReloadOutlined />}
                    onClick={() => {
                      fetchRepairs()
                      fetchRevenueSummary()
                    }}
                    className="page-pill-btn page-pill-btn-reload btn-ripple"
                  >
                    Làm mới
                  </Button>
                </>
              )}
              center={(
                <>
                  <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm:</span>
                  <Select
                    value={activeOperatingYear}
                    onChange={setActiveOperatingYear}
                    style={{ minWidth: 130 }}
                    options={yearOptions}
                  />
                </>
              )}
              right={(
                <>
                  <Button
                    className="page-pill-btn page-pill-btn-export btn-ripple"
                    icon={<PrinterOutlined />}
                    loading={exportLoading}
                    onClick={() => handleExport('print')}
                  >
                    In
                  </Button>
                  <Button
                    className="page-pill-btn page-pill-btn-export btn-ripple"
                    icon={<FileExcelOutlined />}
                    loading={exportLoading}
                    onClick={() => handleExport('excel')}
                  >
                    Xuất Excel
                  </Button>
                  <Button
                    className="page-pill-btn page-pill-btn-export btn-ripple"
                    icon={<FilePdfOutlined />}
                    loading={exportLoading}
                    onClick={() => handleExport('pdf')}
                  >
                    Xuất PDF
                  </Button>
                </>
              )}
            />

            <RevenueKpiCards
              count={summaryCount}
              totalCost={totalCost}
              loading={summaryLoading}
            />

            <AdvancedFilterPanel visible={filterVisible}>
              <Row gutter={[12, 12]} align="middle">
                <Col xs={24} sm={12} md={6}>
                  <Select
                    placeholder="Công trình"
                    style={{ width: '100%' }}
                    allowClear
                    showSearch
                    filterOption={(input, option) =>
                      (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                    value={filters.building_name}
                    onChange={(value) => setFilters((prev) => ({ ...prev, building_name: value || null }))}
                    options={filterOptions.buildingNames.map((name) => ({ label: name, value: name }))}
                  />
                </Col>
                <Col xs={24} sm={12} md={6}>
                  <Select
                    placeholder="Hệ thống"
                    style={{ width: '100%' }}
                    allowClear
                    showSearch
                    filterOption={(input, option) =>
                      (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                    value={filters.system_type_name}
                    onChange={(value) => setFilters((prev) => ({ ...prev, system_type_name: value || null }))}
                    options={filterOptions.systemTypeNames.map((name) => ({ label: name, value: name }))}
                  />
                </Col>
                <Col xs={24} sm={12} md={6}>
                  <Select
                    placeholder="Thiết bị"
                    style={{ width: '100%' }}
                    allowClear
                    showSearch
                    filterOption={(input, option) =>
                      (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                    value={filters.equipment_name}
                    onChange={(value) => setFilters((prev) => ({ ...prev, equipment_name: value || null }))}
                    options={filterOptions.equipmentNames.map((name) => ({ label: name, value: name }))}
                  />
                </Col>
                <Col xs={24} sm={12} md={6}>
                  <DatePicker.RangePicker
                    placeholder={['Ngày trả từ', 'Ngày trả đến']}
                    style={{ width: '100%' }}
                    value={
                      filters.return_start_date && filters.return_end_date
                        ? [dayjs(filters.return_start_date), dayjs(filters.return_end_date)]
                        : null
                    }
                    onChange={(dates) => {
                      if (dates?.[0] && dates?.[1]) {
                        setFilters((prev) => ({
                          ...prev,
                          return_start_date: dates[0].format('YYYY-MM-DD'),
                          return_end_date: dates[1].format('YYYY-MM-DD'),
                        }))
                      } else {
                        setFilters((prev) => ({
                          ...prev,
                          return_start_date: null,
                          return_end_date: null,
                        }))
                      }
                    }}
                  />
                </Col>
                <Col span={24}>
                  <Button onClick={() => setFilters({})}>Xóa bộ lọc</Button>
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
                  onRow={(record) => ({
                    title: isChargeableRepair(record) ? 'Có thu phí' : undefined,
                  })}
                  locale={{ emptyText: <Empty description="Không có dữ liệu doanh thu sửa chữa" /> }}
                  summary={() => (
                    <Table.Summary fixed>
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0} colSpan={4} align="right">
                          <strong>Tổng chi phí (theo bộ lọc)</strong>
                        </Table.Summary.Cell>
                        <Table.Summary.Cell index={1} align="right">
                          <strong className="revenue-cost-cell">{formatVnd(totalCost)}</strong>
                        </Table.Summary.Cell>
                      </Table.Summary.Row>
                    </Table.Summary>
                  )}
                />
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
              </div>

              <aside className="revenue-side">
                <RevenueTopBuildings
                  items={topBuildings}
                  loading={summaryLoading}
                  onSelect={(buildingName) => {
                    setFilters((prev) => ({ ...prev, building_name: buildingName }))
                    setFilterVisible(true)
                  }}
                />
              </aside>
            </div>
          </>
        )}
      </Card>
    </div>
  )
}

export default RepairRevenuePage
