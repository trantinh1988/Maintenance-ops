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
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'

const { TextArea } = Input

export default function PlanBatchesTab() {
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
    planBatchScopeLabel,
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

  return (
                <>
                  {/* Statistics Cards - Theo đợt hiện tại (Real-time) */}
                  <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #52c41a',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #52c41a15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setBatchFilters((prev) => ({
                            ...prev,
                            trang_thai: null, // Tổng = bỏ lọc trạng thái
                          }))
                          clearAllDotsSearchParam()
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(82, 196, 26, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title={`Tổng ${planBatchScopeLabel}`}
                          value={planStatsForCurrentDotFiltered.total}
                          valueStyle={{ color: '#52c41a', fontSize: 24 }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #1890ff',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #1890ff15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setBatchFilters((prev) => {
                            const nextStatus = prev.trang_thai === 'done' ? null : 'done'
                            if (!nextStatus) clearAllDotsSearchParam()
                            return { ...prev, trang_thai: nextStatus }
                          })
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(24, 144, 255, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title={`Đã xong ${planBatchScopeLabel}`}
                          value={planStatsForCurrentDotFiltered.done}
                          valueStyle={{ color: '#1890ff', fontSize: 24 }}
                          prefix={<CheckCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #faad14',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setBatchFilters((prev) => {
                            const nextStatus = prev.trang_thai === 'in_progress' ? null : 'in_progress'
                            if (!nextStatus) clearAllDotsSearchParam()
                            return { ...prev, trang_thai: nextStatus }
                          })
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(250, 173, 20, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title={`Đang làm ${planBatchScopeLabel}`}
                          value={planStatsForCurrentDotFiltered.inProgress}
                          valueStyle={{ color: '#faad14', fontSize: 24 }}
                          prefix={<ClockCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #d9d9d9',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #f5f5f5 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setBatchFilters((prev) => {
                            const nextStatus = prev.trang_thai === 'planned' ? null : 'planned'
                            if (!nextStatus) clearAllDotsSearchParam()
                            return { ...prev, trang_thai: nextStatus }
                          })
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(0,0,0,0.2)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title={`Chưa làm ${planBatchScopeLabel}`}
                          value={planStatsForCurrentDotFiltered.planned}
                          valueStyle={{ color: '#999', fontSize: 24 }}
                          prefix={<CalendarOutlined />}
                        />
                      </Card>
                    </Col>
                  </Row>

                  {/* Bộ lọc + Actions - Tab Đợt bảo trì */}
                  <div className="page-action-bar page-action-bar-with-year">
                    <div className="page-pill-toolbar page-pill-toolbar-left" />
                    <div className="page-pill-toolbar page-pill-toolbar-center">
                      <span style={{ fontSize: 13, color: 'rgba(0,0,0,0.65)' }}>Năm:</span>
                      <Select
                        value={activeOperatingYear ?? OPERATING_YEAR_ALL}
                        onChange={(year) =>
                          setActiveOperatingYear(year === OPERATING_YEAR_ALL ? null : year)
                        }
                        style={{ minWidth: 140 }}
                        options={operatingYearSelectOptions}
                      />
                      <Tooltip title="Bộ lọc">
                        <Button
                          icon={<FilterOutlined />}
                          onClick={() => setFilterVisible(!filterVisible)}
                          className={`page-pill-btn equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
                          aria-label="Bộ lọc"
                        />
                      </Tooltip>
                    </div>
                    <div className="page-pill-toolbar page-pill-toolbar-right">
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={() => { refetchPlanItems(); refetchCycles(); fetchBatches({ force: true }); }}
                        className="page-pill-btn page-pill-btn-reload btn-ripple"
                      >
                        Làm mới
                      </Button>
                    </div>
                  </div>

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
