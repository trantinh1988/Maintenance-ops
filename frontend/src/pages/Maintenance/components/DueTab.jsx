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
  formatDueDaysLabel,
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'

const { TextArea } = Input

export default function DueTab() {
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
                          borderTop: '4px solid #faad14',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #faad1415 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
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
                          title="Tổng tới hạn"
                          value={dueStats.total}
                          valueStyle={{ color: '#faad14', fontSize: 24 }}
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
                        onClick={() => setDueStatsFilter((prev) => (prev === 'in7' ? 'all' : 'in7'))}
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
                          title="Trong 7 ngày"
                          value={dueStats.in7Days}
                          valueStyle={{ color: '#ff4d4f', fontSize: 24 }}
                          prefix={<WarningOutlined />}
                        />
                      </Card>
                    </Col>
                    <Col xs={24} sm={12} md={6}>
                      <Card
                        className="fade-in card-hover"
                        size="small"
                        style={{
                          textAlign: 'center',
                          borderTop: '4px solid #ff7a45',
                          borderRadius: 16,
                          background: 'linear-gradient(135deg, #ff7a4515 0%, #fff 100%)',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
                          transition: 'all 0.3s ease',
                          cursor: 'pointer',
                        }}
                        onClick={() => setDueStatsFilter((prev) => (prev === 'in14' ? 'all' : 'in14'))}
                        styles={{ body: { padding: '12px 16px' } }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'translateY(-4px)'
                          e.currentTarget.style.boxShadow = '0 8px 24px rgba(255, 122, 69, 0.4)'
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'translateY(0)'
                          e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.08)'
                        }}
                      >
                        <Statistic
                          title="Trong 14 ngày"
                          value={dueStats.in14Days}
                          valueStyle={{ color: '#ff7a45', fontSize: 24 }}
                          prefix={<WarningOutlined />}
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
                        onClick={() => setDueStatsFilter((prev) => (prev === 'in20' ? 'all' : 'in20'))}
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
                          title="Trong 20 ngày"
                          value={dueStats.in20Days}
                          valueStyle={{ color: '#faad14', fontSize: 24 }}
                          prefix={<WarningOutlined />}
                        />
                      </Card>
                    </Col>
                  </Row>

                  {/* Bộ lọc + Actions - Tab Bảo trì tới hạn */}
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
                          value={dueFilters.category}
                          onChange={(value) => handleDueFilterChange('category', value)}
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
                          placeholder={dueFilters.category ? "Chọn khu vực trong danh mục" : "Chọn khu vực"}
                          value={dueFilters.zone}
                          onChange={(value) => handleDueFilterChange('zone', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {getZonesListForDue().map(zone => (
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
                          value={dueFilters.building}
                          onChange={(value) => handleDueFilterChange('building', value)}
                          style={{ width: '100%' }}
                          allowClear
                        >
                          <Select.Option value="all">Tất cả</Select.Option>
                          {dueFilters.zone
                            ? getBuildingsByZoneId(dueFilters.zone).map(building => (
                                <Select.Option key={building.id} value={building.id}>
                                  {building.name}
                                </Select.Option>
                              ))
                            : dueFilters.category
                            ? getBuildingsByCategory(buildingsTree, dueFilters.category).map(building => (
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
                          value={dueFilters.system_type}
                          onChange={(value) => handleDueFilterChange('system_type', value)}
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
                        <Button icon={<ReloadOutlined />} onClick={handleResetDueFilters} style={{ width: '100%' }}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}


                  {/* Table */}
                  {dueItemsFiltered.length > 0 ? (
                    <>
                    <Table
                                  columns={[
                                    {
                                      title: 'STT',
                                      key: 'stt',
                                      width: 60,
                                      fixed: 'left',
                                      render: (_value, _record, index) => {
                                        const start = (duePagination.current - 1) * duePagination.pageSize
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
                                      title: 'Khu vực',
                                      dataIndex: 'zone_name',
                                      key: 'zone_name',
                                      width: 150,
                                      render: (text) => (
                                        <Space>
                                          <EnvironmentOutlined style={{ color: '#1890ff' }} />
                                          <span>{text || '-'}</span>
                                        </Space>
                                      ),
                                    },
                                    {
                                      title: 'Công trình',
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
                                      title: 'Ngày bảo trì (Đợt cũ)',
                                      dataIndex: 'ngay_bat_dau_dot_cu',
                                      key: 'ngay_bat_dau_dot_cu',
                                      width: 180,
                          render: (date) => {
                            if (!date) return '-'
                            return (
                              <Space>
                                <CalendarOutlined style={{ color: '#1890ff' }} />
                                <span>{dayjs(date).format('DD/MM/YYYY')}</span>
                              </Space>
                            )
                          },
                        },
                        {
                                      title: 'Ngày đến hạn (Đợt tiếp theo)',
                                      dataIndex: 'ngay_toi_han',
                                      key: 'ngay_toi_han',
                                      width: 200,
                                      render: (date, record) => {
                                        if (!date) {
                                          // Fallback: tính từ ngay_bat_dau_dot_cu nếu có
                                          if (record.ngay_bat_dau_dot_cu) {
                                            const cycleMonths = record.chu_ky_thang || record.cycle_months || 3
                                            const dueDate = dayjs(record.ngay_bat_dau_dot_cu).add(cycleMonths, 'month')
                            return (
                              <Space>
                                                <CalendarOutlined style={{ color: '#faad14' }} />
                                                <span>{dueDate.format('DD/MM/YYYY')}</span>
                              </Space>
                            )
                                          }
                                          return '-'
                                        }
                            return (
                                          <Space>
                                            <CalendarOutlined style={{ color: '#faad14' }} />
                                            <span>{dayjs(date).format('DD/MM/YYYY')}</span>
                                            {record.daysUntil !== undefined && (
                                              <Tag color={record.daysUntil <= 7 ? 'error' : record.daysUntil <= 15 ? 'warning' : 'default'}>
                                                {formatDueDaysLabel(record.daysUntil)}
                              </Tag>
                                )}
                              </Space>
                            )
                          },
                        },
                                    {
                                      title: 'Hệ thống',
                                      dataIndex: 'system_type_name',
                                      key: 'system_type_name',
                                      width: 150,
                                      render: (text) => (
                                        <Space>
                                          <ToolOutlined style={{ color: '#722ed1' }} />
                                          <span>{text}</span>
                                        </Space>
                          ),
                        },
                      ]}
                      dataSource={paginatedDueItems}
                      rowKey={(record) => `${record.building_id || record.building_name}-${record.system_type_id || record.system_type_name}-${record.ngay_toi_han || record.dueDate || ''}`}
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
                    {/* Thanh phân trang tùy chỉnh cho tab Bảo trì tới hạn */}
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
                        {(duePagination.current - 1) * duePagination.pageSize + 1}-{Math.min(
                          duePagination.current * duePagination.pageSize,
                          dueItemsFiltered.length
                        )} của {dueItemsFiltered.length} đợt tới hạn
                      </span>
                      <Space>
                        <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
                        <Select
                          value={duePagination.pageSize}
                          onChange={(size) => setDuePagination({ current: 1, pageSize: Number(size) })}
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
                          disabled={duePagination.current <= 1}
                          onClick={() => setDuePagination((p) => ({ ...p, current: p.current - 1 }))}
                        >
                          Trước
                        </Button>
                        <span style={{ fontSize: 14 }}>
                          Trang {duePagination.current} / {Math.max(1, Math.ceil(dueItemsFiltered.length / duePagination.pageSize))}
                        </span>
                        <Button
                          size="small"
                          disabled={duePagination.current >= Math.ceil(dueItemsFiltered.length / duePagination.pageSize)}
                          onClick={() => setDuePagination((p) => ({ ...p, current: p.current + 1 }))}
                        >
                          Sau
                        </Button>
                      </Space>
                    </div>
                    </>
                  ) : (
                    <Empty
                      description={
                        dueStatsFilter === 'all'
                          ? 'Không có đợt bảo trì nào tới hạn'
                          : 'Không có đợt bảo trì nào phù hợp bộ lọc'
                      }
                      image={Empty.PRESENTED_IMAGE_SIMPLE}
                    />
                  )}
                </>
  )
}
