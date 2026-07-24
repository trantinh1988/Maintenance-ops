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
  Segmented,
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
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'
import useIsMobile from '../../../hooks/useIsMobile'
import TabToolbar from './TabToolbar'
import ExportMenuButton from './ExportMenuButton'
import MaintenanceStatCard from './MaintenanceStatCard'
import TablePagination from './TablePagination'
import MaintenanceFilterDrawer from './mobile/MaintenanceFilterDrawer'
import PlanBatchMobileList from './mobile/PlanBatchMobileList'

const { TextArea } = Input

export default function PlanBatchesTab() {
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
    if (batchFilters.category && batchFilters.category !== 'all') n += 1
    if (batchFilters.zone && batchFilters.zone !== 'all') n += 1
    if (batchFilters.building && batchFilters.building !== 'all') n += 1
    if (Array.isArray(batchFilters.system_type) ? batchFilters.system_type.length : batchFilters.system_type) n += 1
    if (batchFilters.dot && batchFilters.dot !== 'all') n += 1
    if (batchFilters.trang_thai && batchFilters.trang_thai !== 'all') n += 1
    if (batchFilters.month) n += 1
    if (batchFilters.search?.trim()) n += 1
    return n
  }, [batchFilters])

  const planBuildingsForFilter = useMemo(() => {
    if (batchFilters.zone) return getBuildingsByZoneId(batchFilters.zone)
    if (batchFilters.category) return getBuildingsByCategory(buildingsTree, batchFilters.category)
    return allBuildings || []
  }, [batchFilters.zone, batchFilters.category, buildingsTree, allBuildings, getBuildingsByZoneId])

  const resetBatchFilters = () => {
    setBatchFilters({
      category: null,
      zone: null,
      building: null,
      system_type: null,
      dot: null,
      trang_thai: null,
      month: null,
      search: '',
    })
    clearAllDotsSearchParam()
  }

  const statsRow = (
    <Row gutter={[8, 8]} className="mnt-m-stats" style={{ marginBottom: 8 }}>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#52c41a"
          title="Tổng"
          value={planStatsForCurrentDotFiltered.total}
          onClick={() => {
            setBatchFilters((prev) => ({ ...prev, trang_thai: null }))
            clearAllDotsSearchParam()
          }}
        />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#1890ff"
          title="Đã xong"
          value={planStatsForCurrentDotFiltered.done}
          prefix={<CheckCircleOutlined />}
          onClick={() => {
            setBatchFilters((prev) => {
              const nextStatus = prev.trang_thai === 'done' ? null : 'done'
              if (!nextStatus) clearAllDotsSearchParam()
              return { ...prev, trang_thai: nextStatus }
            })
          }}
        />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#faad14"
          title="Đang làm"
          value={planStatsForCurrentDotFiltered.inProgress}
          prefix={<ClockCircleOutlined />}
          onClick={() => {
            setBatchFilters((prev) => {
              const nextStatus = prev.trang_thai === 'in_progress' ? null : 'in_progress'
              if (!nextStatus) clearAllDotsSearchParam()
              return { ...prev, trang_thai: nextStatus }
            })
          }}
        />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#d9d9d9"
          valueColor="#999"
          title="Chưa làm"
          value={planStatsForCurrentDotFiltered.planned}
          prefix={<CalendarOutlined />}
          onClick={() => {
            setBatchFilters((prev) => {
              const nextStatus = prev.trang_thai === 'planned' ? null : 'planned'
              if (!nextStatus) clearAllDotsSearchParam()
              return { ...prev, trang_thai: nextStatus }
            })
          }}
        />
      </Col>
    </Row>
  )

  const filterDrawerFields = (
    <>
      <div className="mnt-m-filter-field">
        <label>Danh mục</label>
        <Select
          placeholder="Chọn danh mục"
          value={batchFilters.category}
          onChange={(value) =>
            setBatchFilters((prev) => ({
              ...prev,
              category: value === 'all' ? undefined : value,
              zone: null,
              building: null,
            }))
          }
          style={{ width: '100%' }}
          allowClear
          showSearch
          optionFilterProp="label"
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
          value={batchFilters.zone}
          onChange={(value) =>
            setBatchFilters((prev) => ({
              ...prev,
              zone: value === 'all' ? null : value,
              building: null,
            }))
          }
          style={{ width: '100%' }}
          allowClear
          showSearch
          optionFilterProp="label"
          options={[
            { value: 'all', label: 'Tất cả' },
            ...getZonesListForBatch().map((z) => ({ value: z.id, label: z.name })),
          ]}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Công trình</label>
        <Select
          placeholder="Chọn công trình"
          value={batchFilters.building}
          onChange={(value) =>
            setBatchFilters((prev) => ({ ...prev, building: value === 'all' ? null : value }))
          }
          style={{ width: '100%' }}
          allowClear
          showSearch
          optionFilterProp="label"
          options={[
            { value: 'all', label: 'Tất cả' },
            ...planBuildingsForFilter.map((b) => ({ value: b.id, label: b.name })),
          ]}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Hệ thống</label>
        <Select
          mode="multiple"
          placeholder="Chọn hệ thống"
          value={
            Array.isArray(batchFilters.system_type)
              ? batchFilters.system_type
              : batchFilters.system_type
                ? [batchFilters.system_type]
                : []
          }
          onChange={(values) => setBatchFilters((prev) => ({ ...prev, system_type: values || [] }))}
          style={{ width: '100%' }}
          allowClear
          showSearch
          optionFilterProp="label"
          maxTagCount="responsive"
          options={systemTypes.map((st) => ({ value: st.id, label: st.name }))}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Đợt</label>
        <Select
          placeholder="Chọn đợt"
          value={batchFilters.dot}
          onChange={(value) =>
            setBatchFilters((prev) => ({ ...prev, dot: value === 'all' ? null : value }))
          }
          style={{ width: '100%' }}
          allowClear
          options={[
            { value: 'all', label: 'Tất cả' },
            ...batchDots.map((dot) => ({ value: dot, label: `Đợt ${dot}` })),
          ]}
        />
      </div>
      <div className="mnt-m-filter-field">
        <label>Trạng thái</label>
        <Select
          placeholder="Chọn trạng thái"
          value={batchFilters.trang_thai}
          onChange={(value) => {
            const next = value === 'all' ? null : value
            setBatchFilters((prev) => ({ ...prev, trang_thai: next }))
            if (!next) clearAllDotsSearchParam()
          }}
          style={{ width: '100%' }}
          allowClear
          options={[
            { value: 'all', label: 'Tất cả' },
            { value: 'planned', label: 'Chưa làm' },
            { value: 'in_progress', label: 'Đang làm' },
            { value: 'done', label: 'Đã xong' },
          ]}
        />
      </div>
    </>
  )

  if (isMobile) {
    return (
      <>
        {statsRow}
        <div className="mnt-m-toolbar">
          <div className="mnt-m-toolbar-row">
            <Select
              className="mnt-m-year-select"
              value={activeOperatingYear ?? OPERATING_YEAR_ALL}
              onChange={(year) => setActiveOperatingYear(year === OPERATING_YEAR_ALL ? null : year)}
              options={operatingYearSelectOptions}
            />
            <Badge count={activeFilterCount} size="small" offset={[-4, 4]}>
              <Button icon={<FilterOutlined />} onClick={() => setFilterOpen(true)}>
                Lọc
              </Button>
            </Badge>
            <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
              <Tooltip title="Làm mới">
                <Button
                  icon={<ReloadOutlined />}
                  onClick={() => {
                    refetchPlanItems()
                    refetchCycles()
                    fetchBatches({ force: true })
                  }}
                  className="mnt-m-btn-icon mnt-m-btn-reload"
                  aria-label="Làm mới"
                />
              </Tooltip>
              <ExportMenuButton
                iconOnly
                onPrint={handlePrintPlan}
                onExcel={handleExportPlanExcel}
                onPdf={handleExportPlanPDF}
                loading={exportLoading}
              />
            </div>
          </div>
        </div>

        <MaintenanceFilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={activeFilterCount}
          onClear={resetBatchFilters}
        >
          {filterDrawerFields}
        </MaintenanceFilterDrawer>

        {isAllDotsBatchView && (
          <Alert
            type="info"
            showIcon
            message={
              batchFilters.month
                ? `Đang lọc theo tháng ${batchFilters.month}${
                    batchFilters.trang_thai && batchFilters.trang_thai !== 'all'
                      ? ` · "${planBatchStatusFilterLabel}"`
                      : ''
                  } (tất cả đợt)`
                : `Hiển thị "${planBatchStatusFilterLabel}" ở tất cả các đợt`
            }
            style={{ marginBottom: 12 }}
          />
        )}

        {!isAllDotsBatchView && batchDots.length > 0 && (
          <div className="mnt-m-dot-scroll">
            <Segmented
              value={String(activeBatchTab)}
              onChange={(key) => setActiveBatchTab(Number(key))}
              options={batchDots.map((dot) => ({
                value: String(dot),
                label: (
                  <span>
                    Đợt {dot}{' '}
                    <Badge
                      count={uniqueBuildingsCountByDot[dot] || 0}
                      overflowCount={999}
                      size="small"
                      style={{ backgroundColor: '#52c41a' }}
                    />
                  </span>
                ),
              }))}
            />
          </div>
        )}

        {batchDots.length > 0 ? (
          <>
            <PlanBatchMobileList
              items={paginatedCurrentBatches}
              loading={loading}
              showDot={isAllDotsBatchView}
              emptyDescription={
                isAllDotsBatchView
                  ? 'Không có công trình nào phù hợp bộ lọc'
                  : `Chưa có công trình nào trong Đợt ${activeBatchTab}`
              }
            />
            {currentBatches.length > 0 && (
              <TablePagination
                total={currentBatches.length}
                current={planPagination.current}
                pageSize={planPagination.pageSize}
                onChange={setPlanPagination}
                unitLabel={isAllDotsBatchView ? 'mục' : 'công trình'}
              />
            )}
          </>
        ) : (
          <Empty description="Chưa có đợt bảo trì nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )}
      </>
    )
  }

  return (
                <>
                  {/* Statistics Cards - Theo đợt hiện tại (Real-time) */}
                  {statsRow}

                  {/* Bộ lọc + Actions - Tab Đợt bảo trì */}
                  <TabToolbar
                    right={
                      <>
                        <span className="mnt-year-group">
                          <span className="mnt-year-label">Năm:</span>
                          <Select
                            value={activeOperatingYear ?? OPERATING_YEAR_ALL}
                            onChange={(year) =>
                              setActiveOperatingYear(year === OPERATING_YEAR_ALL ? null : year)
                            }
                            style={{ minWidth: 140 }}
                            options={operatingYearSelectOptions}
                          />
                        </span>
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
                          onClick={() => { refetchPlanItems(); refetchCycles(); fetchBatches({ force: true }); }}
                          className="page-pill-btn page-pill-btn-reload btn-ripple"
                        >
                          Làm mới
                        </Button>
                        <ExportMenuButton
                          onPrint={handlePrintPlan}
                          onExcel={handleExportPlanExcel}
                          onPdf={handleExportPlanPDF}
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
                          value={batchFilters.category}
                          onChange={(value) => setBatchFilters(prev => ({ 
                            ...prev, 
                            category: value === 'all' ? undefined : value,
                            zone: null,
                            building: null 
                          }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {buildingsTree && Array.isArray(buildingsTree) && getCategoriesList().length > 0 ? (
                            getCategoriesList().map(category => (
                              <Select.Option key={category.id} value={category.id} label={category.name}>
                                {category.name || category.label || `Danh mục ${category.id}`}
                            </Select.Option>
                            ))
                          ) : null}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Khu vực</div>
                        <Select
                          placeholder={batchFilters.category ? "Chọn khu vực trong danh mục" : "Chọn khu vực"}
                          value={batchFilters.zone}
                          onChange={(value) => setBatchFilters(prev => ({ ...prev, zone: value === 'all' ? null : value, building: null }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {getZonesListForBatch().map(zone => (
                            <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                              {zone.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Công trình</div>
                        <Select
                          placeholder="Chọn công trình"
                          value={batchFilters.building}
                          onChange={(value) => setBatchFilters(prev => ({ ...prev, building: value === 'all' ? null : value }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {batchFilters.zone
                            ? getBuildingsByZoneId(batchFilters.zone).map(building => (
                                <Select.Option key={building.id} value={building.id} label={building.name}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : batchFilters.category
                            ? getBuildingsByCategory(buildingsTree, batchFilters.category).map(building => (
                                <Select.Option key={building.id} value={building.id} label={building.name}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : (allBuildings || []).map(building => (
                                <Select.Option key={building.id} value={building.id} label={building.name}>
                                  {building.name}
                                </Select.Option>
                              ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Hệ thống</div>
                        <Select
                          mode="multiple"
                          placeholder="Chọn 1 hoặc nhiều hệ thống"
                          value={batchFilters.system_type}
                          onChange={(values) =>
                            setBatchFilters(prev => ({
                              ...prev,
                              system_type: Array.isArray(values) ? values : [],
                            }))
                          }
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          {systemTypes.map(st => (
                            <Select.Option key={st.id} value={st.id} label={st.name}>
                              {st.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Đợt</div>
                        <Select
                          placeholder="Chọn đợt"
                          value={batchFilters.dot}
                          onChange={(value) => setBatchFilters(prev => ({ ...prev, dot: value === 'all' ? null : value }))}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {batchDots.map(dot => (
                            <Select.Option key={dot} value={dot} label={`Đợt ${dot}`}>
                              Đợt {dot}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Trạng thái</div>
                        <Select
                          placeholder="Chọn trạng thái"
                          value={batchFilters.trang_thai}
                          onChange={(value) => {
                            const nextStatus = value === 'all' ? null : value
                            setBatchFilters((prev) => ({ ...prev, trang_thai: nextStatus }))
                            if (!nextStatus) clearAllDotsSearchParam()
                          }}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          filterOption={(input, option) =>
                            (option?.label ?? option?.children ?? '').toString().toLowerCase().includes(input.toLowerCase())
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          <Select.Option value="planned" label="Chưa làm">Chưa làm</Select.Option>
                          <Select.Option value="in_progress" label="Đang làm">Đang làm</Select.Option>
                          <Select.Option value="done" label="Đã xong">Đã xong</Select.Option>
                        </Select>
                      </Col>
                      <Col flex="0 0 auto" style={{ minWidth: 120 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: 'transparent' }}>Đặt lại</div>
                        <Button icon={<ReloadOutlined />} onClick={() => {
                          setBatchFilters({
                            category: null,
                            zone: null,
                            building: null,
                            system_type: null,
                            dot: null,
                            trang_thai: null,
                            month: null,
                            search: '',
                          })
                          clearAllDotsSearchParam()
                        }} style={{ width: '100%' }}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}


                  {isAllDotsBatchView && (
                    <Alert
                      type="info"
                      showIcon
                      message={
                        batchFilters.month
                          ? `Đang lọc theo Ngày bắt đầu thuộc tháng ${batchFilters.month}${
                              batchFilters.trang_thai && batchFilters.trang_thai !== 'all'
                                ? ` · trạng thái "${planBatchStatusFilterLabel}"`
                                : ''
                            } (tất cả đợt)`
                          : `Đang hiển thị công trình trạng thái "${planBatchStatusFilterLabel}" ở tất cả các đợt`
                      }
                      style={{ marginBottom: 16 }}
                    />
                  )}

                  {/* Danh sách gộp tất cả đợt khi lọc theo trạng thái */}
                  {isAllDotsBatchView ? (
                    batchDots.length > 0 ? (
                      <Card
                        className="fade-in glass"
                        style={{
                          borderRadius: 16,
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                        }}
                      >
                        {renderPlanBatchesTable('Không có công trình nào phù hợp bộ lọc')}
                      </Card>
                    ) : (
                      <Empty description="Chưa có đợt bảo trì nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                    )
                  ) : batchDots.length > 0 ? (
                    <Card
                      className="fade-in glass"
                      style={{
                        borderRadius: 16,
                        boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                      }}
                    >
                      <Tabs
                        destroyInactiveTabPane
                        activeKey={String(activeBatchTab)}
                        onChange={(key) => setActiveBatchTab(Number(key))}
                        items={batchDots.map(dot => ({
                          key: String(dot),
                          label: (
                            <Space>
                              <span>Đợt {dot}</span>
                                <Badge count={uniqueBuildingsCountByDot[dot] || 0} overflowCount={999999} style={{ backgroundColor: '#52c41a' }} />
                            </Space>
                          ),
                          children: renderPlanBatchesTable(`Chưa có công trình nào trong Đợt ${dot}`),
                        }))}
                      />
                    </Card>
                  ) : (
                    <Empty description="Chưa có đợt bảo trì nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </>
  )
}
