import { useMemo, useState } from 'react'
import {
  Button,
  Popconfirm,
  Table,
  Select,
  Input,
  Tooltip,
} from 'antd'
import {
  ReloadOutlined,
  SyncOutlined,
  DeleteOutlined,
  PlusOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { OPERATING_YEAR_ALL, TAB_KEYS } from '../constants'
import {
  getZones,
  getBuildingsByCategory,
  formatMaintenanceContractPeriod,
  getMaintenanceScheduleStatus,
  isMaintenanceContractExpired,
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'
import useIsMobile from '../../../hooks/useIsMobile'
import { BulkBar } from '../../../components/ui'
import TabToolbar from './TabToolbar'
import ExportMenuButton from './ExportMenuButton'
import TablePagination from './TablePagination'
import FilterBar from '../../../components/filters/FilterBar'
import { buildZoneTreeData, placeValue, zonePatch } from '../../../components/filters/filterBarModel'
import BuildingsMobileList from './mobile/BuildingsMobileList'

const { TextArea } = Input

export default function BuildingsTab() {
  const isMobile = useIsMobile()
  const {
    DUE_EXPORT_HEADERS,
    activeBatchTab,
    activeContractKeys,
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

  const buildingsForFilter = useMemo(() => {
    if (filters.zone) return getBuildingsByZoneId(filters.zone)
    if (filters.category) return getBuildingsByCategory(buildingsTree, filters.category)
    return allBuildings || []
  }, [filters.zone, filters.category, buildingsTree, allBuildings, getBuildingsByZoneId])

  // Thanh lọc chung (thay ô tìm + nút Bộ lọc + khung 7 ô lọc / drawer Lọc cũ)
  const setPlace = (v) => {
    const { category, zone } = zonePatch(v)
    handleFilterChange('category', category ?? undefined) // đổi danh mục = bỏ khu vực + công trình
    if (zone) handleFilterChange('zone', zone)
  }
  const contractFilterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: filters.search,
        options: [],
        placeholder: 'Tên công trình, hệ thống, danh mục',
        onChange: (v) => handleFilterChange('search', v || ''),
      }}
      fields={[
        {
          key: 'place',
          label: 'Nơi',
          type: 'tree',
          width: 160,
          treeData: buildZoneTreeData(buildingsTree),
          value: placeValue({ category: filters.category, zone: filters.zone }),
          onChange: setPlace,
        },
        {
          key: 'building',
          label: 'Công trình',
          multiple: true,
          width: 200,
          value: Array.isArray(filters.building) ? filters.building : filters.building ? [filters.building] : [],
          options: buildingsForFilter.filter((b) => b?.id).map((b) => ({ value: b.id, label: b.name })),
          onChange: (v) => handleFilterChange('building', v || []),
        },
        {
          key: 'system_type',
          label: 'Hệ thống',
          multiple: true,
          width: 180,
          value: Array.isArray(filters.system_type) ? filters.system_type : filters.system_type ? [filters.system_type] : [],
          options: systemTypes.map((st) => ({ value: st.id, label: st.name })),
          onChange: (v) => handleFilterChange('system_type', v || []),
        },
        {
          key: 'status',
          label: 'Trạng thái HĐ',
          width: 170,
          value: filters.status,
          options: [
            { value: 'active', label: 'Đang hoạt động' },
            { value: 'expiring', label: 'Sắp hết hạn (≤ 60 ngày)' },
            { value: 'expired', label: 'Hết hạn HĐ' },
            { value: 'renewed', label: 'Đã gia hạn' },
            { value: 'inactive', label: 'Ngừng' },
          ],
          onChange: (v) => handleFilterChange('status', v ?? undefined),
        },
        {
          key: 'cycle_months',
          label: 'Chu kỳ',
          more: true,
          value: filters.cycle_months,
          options: cycles.map((c) => ({ value: c.so_thang_moi_dot, label: c.ten_chu_ky })),
          onChange: (v) => handleFilterChange('cycle_months', v ?? undefined),
        },
      ]}
      onReset={handleResetFilters}
      summary={`${(uniqueBuildingsCount ?? 0).toLocaleString('vi-VN')} công trình`}
    />
  )

  if (isMobile) {
    return (
      <>
        <div className="mnt-m-toolbar">
          <div className="mnt-m-toolbar-row">
            {canCreate && (
              <Tooltip title="Thêm">
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={handleCreate}
                  className="mnt-m-btn-icon mnt-m-btn-add"
                  aria-label="Thêm"
                />
              </Tooltip>
            )}
          </div>
          <div className="mnt-m-toolbar-row">
            <Select
              className="mnt-m-year-select"
              size="middle"
              value={activeOperatingYear ?? OPERATING_YEAR_ALL}
              onChange={(year) => setActiveOperatingYear(year === OPERATING_YEAR_ALL ? null : year)}
              options={operatingYearSelectOptions}
            />
            <div className="mnt-m-toolbar-actions">
              {canEdit && (
                <Tooltip title="Đồng bộ hệ thiếu">
                  <Button
                    icon={<SyncOutlined />}
                    loading={syncSchedulesLoading}
                    onClick={handleSyncMissingSchedules}
                    className="mnt-m-btn-icon mnt-m-btn-reload"
                  />
                </Tooltip>
              )}
              <Tooltip title="Làm mới">
                <Button
                  icon={<ReloadOutlined />}
                  onClick={() => refetchSchedules({ force: true })}
                  className="mnt-m-btn-icon mnt-m-btn-reload"
                  aria-label="Làm mới"
                />
              </Tooltip>
              <ExportMenuButton
                iconOnly
                onPrint={handlePrint}
                onExcel={handleExportExcel}
                onPdf={handleExportPDF}
                loading={exportLoading}
              />
            </div>
          </div>
        </div>

        {canDelete && (
          <BulkBar count={selectedRowKeys.length} onClear={() => setSelectedRowKeys([])}>
            <Popconfirm
              title={`Xóa ${selectedRowKeys.length} công trình bảo trì đã chọn?`}
              description="Hợp đồng đã có lịch sử bảo trì sẽ được giữ lại."
              onConfirm={handleDeleteSelected}
              okText="Xóa"
              okButtonProps={{ danger: true }}
              cancelText="Hủy"
            >
              <Button danger size="small" icon={<DeleteOutlined />} loading={loading}>
                Xóa
              </Button>
            </Popconfirm>
          </BulkBar>
        )}

        {contractFilterBar}

        <BuildingsMobileList
          items={paginatedSchedules}
          loading={schedulesLoading || loading}
          selectedRowKeys={selectedRowKeys}
          setSelectedRowKeys={setSelectedRowKeys}
          canEdit={canEdit}
          canDelete={canDelete}
          activeContractKeys={activeContractKeys}
          cyclesByMonths={cyclesByMonths}
          onView={handleViewSystemDetails}
          onEdit={handleEdit}
          onRenew={handleRenewContract}
        />

        {schedules.length > 0 && (
          <TablePagination
            total={schedules.length}
            displayTotal={uniqueBuildingsCount}
            current={buildingsPagination.current}
            pageSize={buildingsPagination.pageSize}
            onChange={setBuildingsPagination}
            unitLabel="công trình"
          />
        )}
      </>
    )
  }

  return (
                <>
                  {/* Bộ lọc + Actions - Tab Danh sách công trình bảo trì */}
                  <TabToolbar
                    left={
                      <>
                        {canCreate && (
                          <Button
                            type="primary"
                            icon={<PlusOutlined />}
                            onClick={handleCreate}
                            className="page-pill-btn page-pill-btn-add btn-ripple"
                          >
                            Thêm công trình
                          </Button>
                        )}
                        {canEdit && (
                          <Tooltip title="Đồng bộ hệ thiếu — Tạo lịch bảo trì cho các hệ đã gán trên công trình (vd. PCCC) nhưng chưa có trong danh sách. Áp dụng theo bộ lọc Danh mục / Hệ thống hiện tại.">
                            <Button
                              icon={<SyncOutlined />}
                              loading={syncSchedulesLoading}
                              onClick={handleSyncMissingSchedules}
                              className="page-pill-btn btn-ripple"
                            >
                              Đồng bộ
                            </Button>
                          </Tooltip>
                        )}
                      </>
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
                        <Tooltip title="Làm mới">
                          <Button
                            icon={<ReloadOutlined />}
                            onClick={() => refetchSchedules({ force: true })}
                            aria-label="Làm mới"
                          />
                        </Tooltip>
                        <ExportMenuButton
                          onPrint={handlePrint}
                          onExcel={handleExportExcel}
                          onPdf={handleExportPDF}
                          loading={exportLoading}
                        />
                      </>
                    }
                  />

                  {canDelete && (
                    <BulkBar count={selectedRowKeys.length} onClear={() => setSelectedRowKeys([])}>
                      <Popconfirm
                        title={`Xóa ${selectedRowKeys.length} công trình bảo trì đã chọn?`}
                        description="Hợp đồng đã có lịch sử bảo trì sẽ được giữ lại."
                        onConfirm={handleDeleteSelected}
                        okText="Xóa"
                        okButtonProps={{ danger: true }}
                        cancelText="Hủy"
                      >
                        <Button danger size="small" icon={<DeleteOutlined />} loading={loading}>
                          Xóa
                        </Button>
                      </Popconfirm>
                    </BulkBar>
                  )}

                  {contractFilterBar}

                  {/* Table */}
                  <Table
                    className="maintenance-buildings-sticky-table"
                    columns={buildingColumns}
                    dataSource={paginatedSchedules}
                    rowKey="id"
                    loading={schedulesLoading || loading}
                    sticky={{ offsetHeader: 64 }}
                    rowSelection={{
                      selectedRowKeys,
                      onChange: (selectedKeys) => {
                        setSelectedRowKeys(selectedKeys)
                      },
                      onSelectAll: (selected, selectedRows, changeRows) => {
                        // Chỉ chọn các dòng trong trang hiện tại
                        if (selected) {
                          // Khi chọn tất cả, changeRows chứa các dòng được thêm vào
                          const currentPageIds = changeRows.map(item => item.id)
                          setSelectedRowKeys(prev => {
                            const newKeys = [...prev]
                            currentPageIds.forEach(id => {
                              if (!newKeys.includes(id)) {
                                newKeys.push(id)
                              }
                            })
                            return newKeys
                          })
                        } else {
                          // Khi bỏ chọn tất cả, changeRows chứa các dòng bị loại bỏ
                          const currentPageIds = changeRows.map(item => item.id)
                          setSelectedRowKeys(prev => prev.filter(id => !currentPageIds.includes(id)))
                        }
                      },
                      getCheckboxProps: (record) => ({
                        name: record.building_name,
                      }),
                    }}
                    pagination={false}
                    scroll={{ 
                      x: 940,
                    }}
                    onRow={(record) => ({
                      onClick: (e) => {
                        if (
                          e.target.closest('.ant-checkbox-wrapper') ||
                          e.target.closest('button') ||
                          e.target.closest('a')
                        ) {
                          return
                        }
                        handleViewSystemDetails(record)
                      },
                      style: { cursor: 'pointer' },
                    })}
                  />
                  {/* Thanh phân trang tùy chỉnh */}
                  {schedules.length > 0 && (
                    <TablePagination
                      total={schedules.length}
                      displayTotal={uniqueBuildingsCount}
                      current={buildingsPagination.current}
                      pageSize={buildingsPagination.pageSize}
                      onChange={setBuildingsPagination}
                      unitLabel="công trình"
                    />
                  )}
                </>
  )
}
