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

const { TextArea } = Input

export default function OverdueTab() {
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
                  {/* Statistics Cards */}
                  <Row gutter={[12, 12]} style={{ marginBottom: 16 }}>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff4d4f',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff4d4f15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setOverdueStatsFilter((prev) => (prev === 'all' ? 'all' : 'all'))
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 77, 79, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Tổng quá hạn"
                          value={overdueStats.total}
                          valueStyle={{ color: '#ff4d4f', fontSize: 24 }}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff7875',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff787515 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setOverdueStatsFilter((prev) => (prev === 'under7' ? 'all' : 'under7'))
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 120, 117, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Quá hạn < 7 ngày"
                          value={overdueStats.under7Days}
                          valueStyle={{ color: '#ff7875', fontSize: 24 }}
                          prefix={<ExclamationCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff4d4f',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff4d4f15 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setOverdueStatsFilter((prev) => (prev === 'between7and30' ? 'all' : 'between7and30'))
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 77, 79, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Quá hạn 7-30 ngày"
                          value={overdueStats.between7And30Days}
                          valueStyle={{ color: '#ff4d4f', fontSize: 24 }}
                          prefix={<ExclamationCircleOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #cf1322',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #cf132215 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => {
                          setOverdueStatsFilter((prev) => (prev === 'over30' ? 'all' : 'over30'))
                        }}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(207, 19, 34, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Quá hạn > 30 ngày"
                          value={overdueStats.over30Days}
                          valueStyle={{ color: '#cf1322', fontSize: 24 }}
                          prefix={<ExclamationCircleOutlined />}
                        />
                      </Card>
                    </Col>
                  </Row>

                  {/* Bộ lọc + Actions - Tab Bảo trì quá hạn */}
                  <div className="page-action-bar">
                    <div className="page-pill-toolbar page-pill-toolbar-left">
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={() => { refetchSchedules(); refetchCycles(); }}
                        className="page-pill-btn page-pill-btn-reload btn-ripple"
                      >
                        Làm mới
                      </Button>
                    </div>
                    <div className="page-pill-toolbar page-pill-toolbar-right">
                      <Tooltip title="Bộ lọc">
                        <Button
                          icon={<FilterOutlined />}
                          onClick={() => setFilterVisible(!filterVisible)}
                          className={`page-pill-btn equipment-tab-btn equipment-tab-btn-filter btn-ripple${filterVisible ? ' equipment-tab-btn-filter-active' : ''}`}
                          aria-label="Bộ lọc"
                        />
                      </Tooltip>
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
                              onClick={() => handleViewDetail(record)}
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
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'flex-end',
                        gap: 16,
                        marginTop: 16,
                        flexWrap: 'wrap',
                      }}
                    >
                      <span style={{ color: 'rgba(0,0,0,0.65)' }}>
                        {(overduePagination.current - 1) * overduePagination.pageSize + 1}-{Math.min(
                          overduePagination.current * overduePagination.pageSize,
                          overdueItemsFiltered.length
                        )} của {overdueItemsFiltered.length} đợt quá hạn
                      </span>
                      <Space>
                        <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
                        <Select
                          value={overduePagination.pageSize}
                          onChange={(size) => setOverduePagination({ current: 1, pageSize: Number(size) })}
                          getPopupContainer={(node) => node?.parentElement || document.body}
                          options={[
                            { value: 10, label: '10 / trang' },
                            { value: 20, label: '20 / trang' },
                            { value: 50, label: '50 / trang' },
                            { value: 100, label: '100 / trang' },
                          ]}
                          style={{ width: 120 }}
                        />
                      </Space>
                      <Space>
                        <Button
                          size="small"
                          disabled={overduePagination.current <= 1}
                          onClick={() => setOverduePagination((p) => ({ ...p, current: p.current - 1 }))}
                        >
                          Trước
                        </Button>
                        <span style={{ fontSize: 14 }}>
                          Trang {overduePagination.current} / {Math.max(1, Math.ceil(overdueItemsFiltered.length / overduePagination.pageSize))}
                        </span>
                        <Button
                          size="small"
                          disabled={overduePagination.current >= Math.ceil(overdueItemsFiltered.length / overduePagination.pageSize)}
                          onClick={() => setOverduePagination((p) => ({ ...p, current: p.current + 1 }))}
                        >
                          Sau
                        </Button>
                      </Space>
                    </div>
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
