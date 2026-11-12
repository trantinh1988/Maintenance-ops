import {
  Tag,
  Space,
  Row,
  Col,
  Button,
  Empty,
  Table,
  Input,
  Tooltip,
} from 'antd'
import {
  ClockCircleOutlined,
  CheckCircleOutlined,
  ReloadOutlined,
  EditOutlined,
  DeleteOutlined,
  PlusOutlined,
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
import { ReloadButton, RowActions } from '../../../components/ui'
import TabToolbar from './TabToolbar'
import MaintenanceStatCard from './MaintenanceStatCard'
import CyclesMobileList from './mobile/CyclesMobileList'

const { TextArea } = Input

export default function CyclesTab() {
  const isMobile = useIsMobile()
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

  const statsRow = (
    <Row gutter={[8, 8]} className="mnt-m-stats" style={{ marginBottom: 8 }}>
      <Col xs={8} sm={8} md={8}>
        <MaintenanceStatCard color="#722ed1" title="Tổng" value={cycleStats.total} />
      </Col>
      <Col xs={8} sm={8} md={8}>
        <MaintenanceStatCard
          color="var(--c-tx-52c41a)"
          title="Đang dùng"
          value={cycleStats.active}
          prefix={<CheckCircleOutlined />}
        />
      </Col>
      <Col xs={8} sm={8} md={8}>
        <MaintenanceStatCard
          color="#d9d9d9"
          valueColor="#999"
          title="Không dùng"
          value={cycleStats.inactive}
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
            {canCreate && (
              <Tooltip title="Thêm">
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={handleCreateCycle}
                  className="mnt-m-btn-icon mnt-m-btn-add"
                  aria-label="Thêm"
                />
              </Tooltip>
            )}
            <div className="mnt-m-toolbar-actions" style={{ marginLeft: 'auto' }}>
              <Tooltip title="Làm mới">
                <Button
                  icon={<ReloadOutlined />}
                  onClick={() => refetchCycles()}
                  className="mnt-m-btn-icon mnt-m-btn-reload"
                  aria-label="Làm mới"
                />
              </Tooltip>
            </div>
          </div>
        </div>

        <CyclesMobileList
          items={cycles}
          canEdit={canEdit}
          canDelete={canDelete}
          onEdit={handleEditCycle}
          onDelete={handleDeleteCycle}
        />
      </>
    )
  }

  return (
                <>
                  {/* Statistics Cards */}
                  {statsRow}

                  {/* Actions */}
                  <TabToolbar
                    left={
                      canCreate && (
                        <Button
                          type="primary"
                          icon={<PlusOutlined />}
                          onClick={handleCreateCycle}
                          className="page-pill-btn page-pill-btn-add btn-ripple"
                        >
                          Thêm chu kỳ
                        </Button>
                      )
                    }
                    right={
                      <ReloadButton onClick={() => refetchCycles()} />
                    }
                  />

                  {/* Table */}
                  {cycles.length > 0 ? (
                    <Table
                      columns={[
                        {
                          title: 'Tên chu kỳ',
                          dataIndex: 'ten_chu_ky',
                          key: 'ten_chu_ky',
                          width: 250,
                          render: (text) => (
                            <Space>
                              <ClockCircleOutlined style={{ color: '#722ed1' }} />
                              <span style={{ fontWeight: 500 }}>{text}</span>
                            </Space>
                          ),
                        },
                        {
                          title: 'Số tháng',
                          dataIndex: 'so_thang_moi_dot',
                          key: 'so_thang_moi_dot',
                          width: 150,
                          align: 'center',
                          render: (months) => (
                            <Tag color="blue">{months} tháng</Tag>
                          ),
                        },
                        {
                          title: 'Số đợt/năm',
                          dataIndex: 'so_dot_trong_nam',
                          key: 'so_dot_trong_nam',
                          width: 150,
                          align: 'center',
                          render: (dots) => (
                            <Tag>{dots} đợt/năm</Tag>
                          ),
                        },
                        {
                          title: 'Mô tả',
                          dataIndex: 'mo_ta_chi_tiet',
                          key: 'mo_ta_chi_tiet',
                          ellipsis: true,
                          render: (text) => text || '-',
                        },
                        {
                          title: 'Trạng thái',
                          dataIndex: 'trang_thai',
                          key: 'trang_thai',
                          width: 120,
                          render: (status) => (
                            <Tag color={status === 'active' ? 'success' : 'default'}>
                              {status === 'active' ? 'Hoạt động' : 'Ngừng'}
                            </Tag>
                          ),
                        },
                        {
                          title: 'Thao tác',
                          key: 'action',
                          fixed: 'right',
                          width: 88,
                          align: 'right',
                          render: (_, record) => (
                            <RowActions
                              actions={[
                                { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => handleEditCycle(record) },
                                {
                                  key: 'delete',
                                  label: 'Xóa',
                                  icon: <DeleteOutlined />,
                                  danger: true,
                                  hidden: !canDelete,
                                  confirm: 'Xóa chu kỳ này?',
                                  onClick: () => handleDeleteCycle(record.id),
                                },
                              ]}
                            />
                          ),
                        },
                      ]}
                      dataSource={cycles}
                      rowKey="id"
                      loading={false}
                      sticky={{ offsetHeader: 64 }}
                      pagination={{
                        pageSize: 20,
                        showSizeChanger: true,
                        showTotal: (total) => `Tổng ${total} chu kỳ`,
                      }}
                      scroll={{ 
                        x: 1000,
                      }}
                    />
                  ) : (
                    <Empty description="Chưa có chu kỳ nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                  )}
                </>
  )
}
