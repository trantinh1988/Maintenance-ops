import { useMemo, useState } from 'react'
import {
  Tag,
  Space,
  Card,
  Row,
  Col,
  Badge,
  Button,
  Empty,
  Drawer,
  Form,
  DatePicker,
  Popconfirm,
  Table,
  Select,
  Input,
  InputNumber,
  Tooltip,
  Alert,
  Statistic,
  Tabs,
} from 'antd'
import {
  ToolOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  CalendarOutlined,
  FilterOutlined,
  ReloadOutlined,
  SyncOutlined,
  HomeOutlined,
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
  SearchOutlined,
  EnvironmentOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  AppstoreOutlined,
  RedoOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { OPERATING_YEAR_ALL, TAB_KEYS } from '../constants'
import {
  getCategories,
  getZonesByCategory,
  getZones,
  getBuildingsByCategory,
  formatMaintenanceContractPeriod,
  getMaintenanceScheduleStatus,
  isMaintenanceContractExpired,
  formatOverdueDaysLabel,
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'
import useIsMobile from '../../../hooks/useIsMobile'
import TabToolbar from './TabToolbar'
import ExportMenuButton from './ExportMenuButton'
import MaintenanceStatCard from './MaintenanceStatCard'
import TablePagination from './TablePagination'
import MaintenanceFilterDrawer from './mobile/MaintenanceFilterDrawer'
import OverdueMobileList from './mobile/OverdueMobileList'

const { TextArea } = Input

export default function OverdueTab() {
  const isMobile = useIsMobile()
  const [filterOpen, setFilterOpen] = useState(false)
  const {
    DUE_EXPORT_HEADERS,
    activeBatchTab,
    activeOperatingYear,
    activeTab,
    allBuildings,
    batchDots,
    batchFilters,
    batchForm,
    batchSaveLoading,
    batches,
    batchesByDot,
    batchesCacheRef,
    batchesExcludingStopped,
    batchesFetchingRef,
    batchesFilteredByYear,
    buildingColumns,
    buildingSystemTypes,
    buildingsPagination,
    buildingsTree,
    calculatePhases,
    canCreate,
    canDelete,
    canEdit,
    clearAllDotsSearchParam,
    closeCycleDrawer,
    closeScheduleDrawer,
    currentBatches,
    currentTime,
    cycleForm,
    cycleModalVisible,
    cycleStats,
    cycles,
    cyclesByMonths,
    cyclesEnabled,
    dueDaysThreshold,
    dueFilters,
    dueItems,
    dueItemsFiltered,
    dueItemsStatsBase,
    duePagination,
    dueStats,
    dueStatsFilter,
    dueStatsGrouped,
    editBatchModalVisible,
    editingBatch,
    editingCycle,
    editingSchedule,
    enrichedRawSchedules,
    exportLoading,
    fetchBatches,
    filterVisible,
    filteredDueBatches,
    filteredOverdueBatches,
    filteredPlanBatches,
    filteredSchedules,
    filters,
    form,
    formatDueExportDate,
    getBuildingsByZoneId,
    getCategoriesList,
    getCategoryNameByBuildingId,
    getCompletedPhases,
    getDueDateForExport,
    getDueDateSortValue,
    getInitialOperatingYear,
    getSortedDueReportItems,
    getSortedOverdueReportItems,
    getSortedPlanBatchesForExport,
    getUniqueBuildingsCount,
    getZoneNameByBuildingId,
    getZonesList,
    getZonesListForBatch,
    getZonesListForDue,
    getZonesListForOverdue,
    handleCreate,
    handleCreateCycle,
    handleDelete,
    handleDeleteCycle,
    handleDeleteSelected,
    handleDueFilterChange,
    handleEdit,
    handleEditBatch,
    handleEditCycle,
    handleExportDueExcel,
    handleExportDuePDF,
    handleExportExcel,
    handleExportOverdueExcel,
    handleExportOverduePDF,
    handleExportPDF,
    handleExportPlanExcel,
    handleExportPlanPDF,
    handleFilterChange,
    handleOverdueFilterChange,
    handlePrint,
    handlePrintDue,
    handlePrintPlan,
    handlePrintOverdue,
    handleRenewContract,
    handleResetDueFilters,
    handleResetFilters,
    handleResetOverdueFilters,
    handleSaveBatch,
    handleStatusChange,
    handleSubmit,
    handleSubmitCycle,
    handleSyncMissingSchedules,
    handleViewDetail,
    handleViewSystemDetails,
    initialTab,
    isAllDotsBatchView,
    loading,
    mapDueItemToExportRow,
    modalVisible,
    navigate,
    openScheduleModalFromRecord,
    operatingYearSelectOptions,
    operatingYearsByBuilding,
    operatingYearsList,
    overdueFilters,
    overdueItems,
    overdueItemsFiltered,
    overduePagination,
    overdueStats,
    overdueStatsFilter,
    overdueStatsGrouped,
    paginatedCurrentBatches,
    paginatedDueItems,
    paginatedOverdueItemsFiltered,
    paginatedSchedules,
    planBatchStatusFilterLabel,
    planBatchTableColumns,
    planPagination,
    planStats,
    planStatsForCurrentDot,
    planStatsForCurrentDotFiltered,
    rawSchedules,
    refetchAllBuildings,
    refetchBuildingsTree,
    refetchOperatingYears,
    refetchCycles,
    refetchPlanItems,
    refetchSchedules,
    refetchSystemTypes,
    renderPlanBatchesTable,
    renewalSourceSchedule,
    schedules,
    schedulesEnabled,
    schedulesLoading,
    searchParams,
    selectedBuildingInModal,
    selectedCategoryInModal,
    selectedRowKeys,
    selectedZoneInModal,
    setActiveBatchTab,
    setActiveOperatingYear,
    setActiveTab,
    setBatchFilters,
    setBatchSaveLoading,
    setBatches,
    setBuildingSystemTypes,
    setBuildingsPagination,
    setCurrentTime,
    setCycleModalVisible,
    setDueFilters,
    setDuePagination,
    setDueStatsFilter,
    setEditBatchModalVisible,
    setEditingBatch,
    setEditingCycle,
    setEditingSchedule,
    setExportLoading,
    setFilterVisible,
    setFilters,
    setLoading,
    setModalVisible,
    setOverdueFilters,
    setOverduePagination,
    setOverdueStatsFilter,
    setPlanPagination,
    setRenewalSourceSchedule,
    setSearchParams,
    setSelectedBuildingInModal,
    setSelectedCategoryInModal,
    setSelectedRowKeys,
    setSelectedZoneInModal,
    setSyncSchedulesLoading,
    sortedSchedules,
    syncSchedulesLoading,
    systemTypes,
    tabBarExtraContent,
    tabExportActions,
    tabFromUrl,
    totalBatchesCount,
    uniqueBuildingsCount,
    uniqueBuildingsCountByDot
  } = useMaintenancePage()

  const activeFilterCount = useMemo(() => {
    let n = 0
    if (overdueFilters.category && overdueFilters.category !== 'all') n += 1
    if (overdueFilters.zone && overdueFilters.zone !== 'all') n += 1
    if (overdueFilters.building && overdueFilters.building !== 'all') n += 1
    if (overdueFilters.system_type && overdueFilters.system_type !== 'all') n += 1
    return n
  }, [overdueFilters])

  const overdueBuildingsForFilter = useMemo(() => {
    if (overdueFilters.zone) return getBuildingsByZoneId(overdueFilters.zone)
    if (overdueFilters.category) return getBuildingsByCategory(buildingsTree, overdueFilters.category)
    return allBuildings || []
  }, [overdueFilters.zone, overdueFilters.category, buildingsTree, allBuildings, getBuildingsByZoneId])

  const statsRow = (
    <Row gutter={[8, 8]} className="mnt-m-stats" style={{ marginBottom: 8 }}>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#ff4d4f"
          title="Tổng"
          value={overdueStats.total}
          onClick={() => setOverdueStatsFilter('all')}
        />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#ff7875"
          title="< 7 ngày"
          value={overdueStats.under7Days}
          prefix={<ExclamationCircleOutlined />}
          onClick={() => setOverdueStatsFilter((prev) => (prev === 'under7' ? 'all' : 'under7'))}
        />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#ff4d4f"
          title="7–30 ngày"
          value={overdueStats.between7And30Days}
          prefix={<ExclamationCircleOutlined />}
          onClick={() => setOverdueStatsFilter((prev) => (prev === 'between7and30' ? 'all' : 'between7and30'))}
        />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#cf1322"
          title="> 30 ngày"
          value={overdueStats.over30Days}
          prefix={<ExclamationCircleOutlined />}
          onClick={() => setOverdueStatsFilter((prev) => (prev === 'over30' ? 'all' : 'over30'))}
        />
      </Col>
    </Row>
  )

  if (isMobile) {
    return (
      <>
        {statsRow}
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
                  onClick={() => { refetchSchedules(); refetchCycles() }}
                  className="mnt-m-btn-icon mnt-m-btn-reload"
                  aria-label="Làm mới"
                />
              </Tooltip>
              <ExportMenuButton
                iconOnly
                onPrint={handlePrintOverdue}
                onExcel={handleExportOverdueExcel}
                onPdf={handleExportOverduePDF}
                loading={exportLoading}
              />
            </div>
          </div>
        </div>

        <MaintenanceFilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={activeFilterCount}
          onClear={handleResetOverdueFilters}
        >
          <div className="mnt-m-filter-field">
            <label>Danh mục</label>
            <Select
              placeholder="Chọn danh mục"
              value={overdueFilters.category}
              onChange={(value) => handleOverdueFilterChange('category', value)}
              style={{ width: '100%' }}
              allowClear
              options={[
                { value: 'all', label: 'Tất cả' },
                ...getCategoriesList().map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
          </div>
          <div className="mnt-m-filter-field">
            <label>Khu vực</label>
            <Select
              placeholder="Chọn khu vực"
              value={overdueFilters.zone}
              onChange={(value) => handleOverdueFilterChange('zone', value)}
              style={{ width: '100%' }}
              allowClear
              options={[
                { value: 'all', label: 'Tất cả' },
                ...getZonesListForOverdue().map((z) => ({ value: z.id, label: z.name })),
              ]}
            />
          </div>
          <div className="mnt-m-filter-field">
            <label>Công trình</label>
            <Select
              placeholder="Chọn công trình"
              value={overdueFilters.building}
              onChange={(value) => handleOverdueFilterChange('building', value)}
              style={{ width: '100%' }}
              allowClear
              showSearch
              optionFilterProp="label"
              options={[
                { value: 'all', label: 'Tất cả' },
                ...overdueBuildingsForFilter.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </div>
          <div className="mnt-m-filter-field">
            <label>Hệ thống</label>
            <Select
              placeholder="Chọn hệ thống"
              value={overdueFilters.system_type}
              onChange={(value) => handleOverdueFilterChange('system_type', value)}
              style={{ width: '100%' }}
              allowClear
              options={[
                { value: 'all', label: 'Tất cả' },
                ...systemTypes.map((st) => ({ value: st.id, label: st.name })),
              ]}
            />
          </div>
        </MaintenanceFilterDrawer>

        {overdueItemsFiltered.length > 0 ? (
          <>
            <OverdueMobileList items={paginatedOverdueItemsFiltered} loading={loading} onView={handleViewDetail} />
            <TablePagination
              total={overdueItemsFiltered.length}
              current={overduePagination.current}
              pageSize={overduePagination.pageSize}
              onChange={setOverduePagination}
              unitLabel="đợt quá hạn"
            />
          </>
        ) : (
          <Empty
            description={
              overdueStatsFilter === 'all'
                ? 'Không có đợt bảo trì nào quá hạn'
                : 'Không có đợt bảo trì nào phù hợp bộ lọc'
            }
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        )}
      </>
    )
  }

  return (
                <>
                  {/* Statistics Cards */}
                  {statsRow}

                  {/* Bộ lọc + Actions - Tab Bảo trì quá hạn */}
                  <TabToolbar
                    right={
                      <>
                        <Tooltip title="Bộ lọc">
                          <Button
                            icon={<FilterOutlined />}
                            onClick={() => setFilterVisible(!filterVisible)}
                            className={`page-pill-btn equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
                            aria-label="Bộ lọc"
                          />
                        </Tooltip>
                        <Button
                          icon={<ReloadOutlined />}
                          onClick={() => { refetchSchedules(); refetchCycles(); }}
                          className="page-pill-btn page-pill-btn-reload btn-ripple"
                        >
                          Làm mới
                        </Button>
                        <ExportMenuButton
                          onPrint={handlePrintOverdue}
                          onExcel={handleExportOverdueExcel}
                          onPdf={handleExportOverduePDF}
                          loading={exportLoading}
                        />
                      </>
                    }
                  />

                  {filterVisible && (
                  <Card
                    size="small"
                    className="fade-in glass filter-row-horizontal"
                    style={{
                      marginBottom: 16,
                      borderRadius: 16,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      backgroundColor: '#f5f5f5',
                    }}
                  >
                    <Row gutter={[12, 12]} align="middle">
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Danh mục</div>
                        <Select
                          placeholder="Chọn danh mục"
                          value={overdueFilters.category}
                          onChange={(value) => handleOverdueFilterChange('category', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {getCategoriesList().map(category => (
                            <Select.Option key={category.id} value={category.id}>
                              {category.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Khu vực</div>
                        <Select
                          placeholder={overdueFilters.category ? "Chọn khu vực trong danh mục" : "Chọn khu vực"}
                          value={overdueFilters.zone}
                          onChange={(value) => handleOverdueFilterChange('zone', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {getZonesListForOverdue().map(zone => (
                            <Select.Option key={zone.id} value={zone.id}>
                              {zone.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Công trình</div>
                        <Select
                          placeholder="Chọn công trình"
                          value={overdueFilters.building}
                          onChange={(value) => handleOverdueFilterChange('building', value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="children"
                          filterOption={(input, option) => {
                            const raw = option?.label ?? option?.children ?? ''
                            return String(raw).toLowerCase().includes(String(input).toLowerCase())
                          }}
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {overdueFilters.zone
                            ? getBuildingsByZoneId(overdueFilters.zone).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : overdueFilters.category
                            ? getBuildingsByCategory(buildingsTree, overdueFilters.category).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : (allBuildings || []).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Hệ thống</div>
                        <Select
                          placeholder="Chọn hệ thống"
                          value={overdueFilters.system_type}
                          onChange={(value) => handleOverdueFilterChange('system_type', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {systemTypes.map(st => (
                            <Select.Option key={st.id} value={st.id}>
                              {st.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="0 0 auto" style={{ minWidth: 120 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: 'transparent' }}>Đặt lại</div>
                        <Button icon={<ReloadOutlined />} onClick={handleResetOverdueFilters} style={{ width: '100%' }}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}


                  {/* Table */}
                  {overdueItemsFiltered.length > 0 ? (
                    <>
                    <Table
                      columns={[
                        {
                          title: 'STT',
                          key: 'stt',
                          width: 60,
                          fixed: 'left',
                          render: (_value, _record, index) => {
                            const start = (overduePagination.current - 1) * overduePagination.pageSize
                            return start + index + 1
                          },
                        },
                        {
                          title: 'Danh mục',
                          dataIndex: 'category_name',
                          key: 'category_name',
                          width: 150,
                          render: (text) => (
                            <Space>
                              <AppstoreOutlined style={{ color: '#722ed1' }} />
                              <span>{text || '-'}</span>
                            </Space>
                          ),
                        },
                        {
                          title: 'Tên công trình',
                          dataIndex: 'building_name',
                          key: 'building_name',
                          width: 200,
                          render: (text) => (
                            <Space>
                              <HomeOutlined style={{ color: '#1890ff' }} />
                              <span style={{ fontWeight: 500 }}>{text}</span>
                            </Space>
                          ),
                        },
                        {
                          title: 'Hệ thống',
                          dataIndex: 'system_type_name',
                          key: 'system_type_name',
                          width: 150,
                        },
                        {
                          title: 'Đợt',
                          dataIndex: 'so_thu_tu_dot',
                          key: 'so_thu_tu_dot',
                          width: 100,
                          render: (dot) => (
                            <Tag color="red">Đợt {dot}</Tag>
                          ),
                        },
                        {
                          title: 'Chu kỳ',
                          dataIndex: 'cycle_months',
                          key: 'cycle_months',
                          width: 120,
                          render: (months) => `${months || '-'} tháng`,
                        },
                        {
                          title: 'Ngày dự kiến',
                          dataIndex: 'ngay_du_kien',
                          key: 'ngay_du_kien',
                          width: 150,
                          render: (date) => {
                            if (!date) return '-'
                            return (
                              <Space>
                                <CalendarOutlined style={{ color: '#ff4d4f' }} />
                                <span>{dayjs(date).format('DD/MM/YYYY')}</span>
                              </Space>
                            )
                          },
                        },
                        {
                          title: 'Quá hạn',
                          key: 'daysOverdue',
                          width: 120,
                          render: (_, record) => {
                            const days = record.daysOverdue || 0
                            return (
                              <Tag color="error">
                                {formatOverdueDaysLabel(days)}
                              </Tag>
                            )
                          },
                        },
                        {
                          title: 'Thao tác',
                          key: 'action',
                          fixed: 'right',
                          width: 100,
                          render: (_, record) => (
                            <Button
                              type="link"
                              icon={<EyeOutlined />}
                              onClick={(e) => {
                                e.stopPropagation()
                                handleViewDetail(record)
                              }}
                            >
                              Chi tiết
                            </Button>
                          ),
                        },
                      ]}
                      dataSource={paginatedOverdueItemsFiltered}
                      rowKey={(record) => `${record.schedule_id}-${record.so_thu_tu_dot}`}
                      loading={loading}
                      sticky={{ offsetHeader: 64 }}
                      pagination={false}
                      scroll={{ 
                        x: 1000,
                      }}
                      onRow={(record) => ({
                        onClick: () => handleViewDetail(record),
                        style: { cursor: 'pointer' },
                      })}
                    />
                    {/* Thanh phân trang tùy chỉnh cho tab Bảo trì quá hạn */}
                    <TablePagination
                      total={overdueItemsFiltered.length}
                      current={overduePagination.current}
                      pageSize={overduePagination.pageSize}
                      onChange={setOverduePagination}
                      unitLabel="đợt quá hạn"
                    />
                    </>
                  ) : (
                    <Empty
                      description={
                        overdueStatsFilter === 'all'
                          ? 'Không có đợt bảo trì nào quá hạn'
                          : 'Không có đợt bảo trì nào phù hợp bộ lọc'
                      }
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                    />
                  )}
                </>
  )
}
