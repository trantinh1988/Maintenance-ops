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
  Checkbox,
} from 'antd'
import {
  ToolOutlined,
  ClockCircleOutlined,
  CheckCircleOutlined,
  WarningOutlined,
  CalendarOutlined,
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
import { ReloadButton } from '../../../components/ui'
import TabToolbar from './TabToolbar'
import ExportMenuButton from './ExportMenuButton'
import MaintenanceStatCard from './MaintenanceStatCard'
import TablePagination from './TablePagination'
import FilterBar from '../../../components/filters/FilterBar'
import { buildPlaceTreeData, placePatch, placeValue } from '../../../components/filters/filterBarModel'
import PlanBatchMobileList from './mobile/PlanBatchMobileList'

const { TextArea } = Input

export default function PlanBatchesTab() {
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
    uniqueBuildingsCountByDot,
    showOldContracts,
    setShowOldContracts,
    oldContractBatchCount,
  } = useMaintenancePage()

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

  // Thanh lọc chung (thay nút Bộ lọc + khung 6 ô lọc / drawer Lọc cũ); có thêm ô tìm
  const batchFilterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: batchFilters.search,
        options: [],
        placeholder: 'Công trình, khu vực, danh mục, hệ thống',
        onChange: (v) => setBatchFilters((prev) => ({ ...prev, search: v || '' })),
      }}
      fields={[
        {
          key: 'place',
          label: 'Nơi',
          type: 'tree',
          width: 170,
          treeData: buildPlaceTreeData(buildingsTree),
          value: placeValue(batchFilters),
          onChange: (v) => setBatchFilters((prev) => ({ ...prev, ...placePatch(v) })),
        },
        {
          key: 'system_type',
          label: 'Hệ thống',
          multiple: true,
          width: 180,
          value: Array.isArray(batchFilters.system_type)
            ? batchFilters.system_type
            : batchFilters.system_type ? [batchFilters.system_type] : [],
          options: systemTypes.map((st) => ({ value: st.id, label: st.name })),
          onChange: (v) => setBatchFilters((prev) => ({ ...prev, system_type: v || [] })),
        },
        {
          key: 'dot',
          label: 'Đợt',
          width: 110,
          value: batchFilters.dot,
          options: batchDots.map((dot) => ({ value: dot, label: `Đợt ${dot}` })),
          onChange: (v) => setBatchFilters((prev) => ({ ...prev, dot: v ?? null })),
        },
        {
          key: 'trang_thai',
          label: 'Trạng thái',
          value: batchFilters.trang_thai,
          options: [
            { value: 'planned', label: 'Chưa làm' },
            { value: 'in_progress', label: 'Đang làm' },
            { value: 'done', label: 'Đã xong' },
          ],
          onChange: (v) => {
            setBatchFilters((prev) => ({ ...prev, trang_thai: v ?? null }))
            if (!v) clearAllDotsSearchParam()
          },
        },
      ]}
      tags={[
        batchFilters.month && {
          key: 'month',
          label: `Tháng ${batchFilters.month} (từ Tổng quan)`,
          onClear: () => {
            setBatchFilters((prev) => ({ ...prev, month: null }))
            clearAllDotsSearchParam()
          },
        },
      ]}
      onReset={resetBatchFilters}
    />
  )

  const statsRow = (
    <Row gutter={[8, 8]} className="mnt-m-stats" style={{ marginBottom: 8 }}>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="var(--c-tx-52c41a)"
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
          color="#1677ff"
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

        {batchFilterBar}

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
                    left={
                      oldContractBatchCount > 0 ? (
                        <Tooltip title="Đợt của hợp đồng đã được gia hạn bằng hợp đồng mới cùng công trình và hệ thống">
                          <Checkbox checked={showOldContracts} onChange={(e) => setShowOldContracts(e.target.checked)}>
                            Gồm đợt HĐ cũ ({oldContractBatchCount})
                          </Checkbox>
                        </Tooltip>
                      ) : null
                    }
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
                        <ReloadButton onClick={() => { refetchPlanItems(); refetchCycles(); fetchBatches({ force: true }); }} />
                        <ExportMenuButton
                          onPrint={handlePrintPlan}
                          onExcel={handleExportPlanExcel}
                          onPdf={handleExportPlanPDF}
                          loading={exportLoading}
                        />
                      </>
                    }
                  />

                  {batchFilterBar}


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
                      >
                        {renderPlanBatchesTable('Không có công trình nào phù hợp bộ lọc')}
                      </Card>
                    ) : (
                      <Empty description="Chưa có đợt bảo trì nào" image={Empty.PRESENTED_IMAGE_SIMPLE} />
                    )
                  ) : batchDots.length > 0 ? (
                    <Card
                      className="fade-in glass"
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
