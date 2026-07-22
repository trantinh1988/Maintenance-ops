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
  getZones,
  getBuildingsByCategory,
  formatMaintenanceContractPeriod,
  getMaintenanceScheduleStatus,
  isMaintenanceContractExpired,
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'

const { TextArea } = Input

export default function BuildingsTab() {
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
                  {/* Bộ lọc + Actions - Tab Danh sách công trình bảo trì */}
                  <div className="page-action-bar page-action-bar-with-year">
                    <div className="page-pill-toolbar page-pill-toolbar-left">
                      {canDelete && selectedRowKeys.length > 0 && (
                        <Popconfirm
                          title="Xác nhận xóa"
                          description={`Bạn có chắc chắn muốn xóa ${selectedRowKeys.length} công trình bảo trì đã chọn?`}
                          onConfirm={handleDeleteSelected}
                          okText="Xóa"
                          okType="danger"
                          cancelText="Hủy"
                        >
                          <Button
                            danger
                            icon={<DeleteOutlined />}
                            loading={loading}
                            className="page-pill-btn page-pill-btn-danger btn-ripple"
                          >
                            Xóa đã chọn ({selectedRowKeys.length})
                          </Button>
                        </Popconfirm>
                      )}
                    </div>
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
                      {canEdit && (
                        <Tooltip title="Đồng bộ hệ thiếu — Tạo lịch bảo trì cho các hệ đã gán trên công trình (vd. PCCC) nhưng chưa có trong danh sách. Áp dụng theo bộ lọc Danh mục / Hệ thống hiện tại.">
                          <Button
                            icon={<SyncOutlined />}
                            loading={syncSchedulesLoading}
                            onClick={handleSyncMissingSchedules}
                            className="page-pill-btn btn-ripple"
                            aria-label="Đồng bộ hệ thiếu"
                          />
                        </Tooltip>
                      )}
                    </div>
                    <div className="page-pill-toolbar page-pill-toolbar-right">
                      <Button
                        icon={<ReloadOutlined />}
                        onClick={() => refetchSchedules({ force: true })}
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
                          value={filters.category}
                          onChange={(value) => handleFilterChange('category', value === 'all' ? undefined : value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {getCategoriesList().map(category => (
                            <Select.Option key={category.id} value={category.id} label={category.name}>
                              {category.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Khu vực</div>
                        <Select
                          placeholder={filters.category ? "Chọn khu vực trong danh mục" : "Chọn khu vực"}
                          value={filters.zone}
                          onChange={(value) => handleFilterChange('zone', value === 'all' ? undefined : value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {getZonesList().map(zone => (
                            <Select.Option key={zone.id} value={zone.id} label={zone.name}>
                              {zone.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Công trình</div>
                        <Select
                          mode="multiple"
                          placeholder={filters.zone ? "Chọn công trình (1 hoặc nhiều)" : filters.category ? "Chọn công trình trong danh mục" : "Chọn công trình (1 hoặc nhiều)"}
                          value={Array.isArray(filters.building) ? filters.building : (filters.building ? [filters.building] : [])}
                          onChange={(value) => handleFilterChange('building', value || [])}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                          maxTagCount="responsive"
                        >
                          {(() => {
                            // Logic cascade: Danh mục → Khu vực → Công trình
                            let buildingsToShow = []
                            
                            if (filters.zone) {
                              // Nếu đã chọn khu vực, hiển thị các công trình trong khu vực đó
                              buildingsToShow = getBuildingsByZoneId(filters.zone)
                            } else if (filters.category) {
                              // Nếu chỉ chọn danh mục (chưa chọn khu vực), hiển thị tất cả công trình trong danh mục đó
                              buildingsToShow = getBuildingsByCategory(buildingsTree, filters.category)
                            } else {
                              buildingsToShow = allBuildings || []
                            }

                            return buildingsToShow.map(building => {
                              if (!building || !building.id) return null
                              return (
                                <Select.Option key={building.id} value={building.id} label={building.name}>
                                  {building.name}
                                </Select.Option>
                              )
                            }).filter(Boolean)
                          })()}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Hệ thống</div>
                        <Select
                          mode="multiple"
                          placeholder="Chọn hệ thống (1 hoặc nhiều)"
                          value={Array.isArray(filters.system_type) ? filters.system_type : (filters.system_type ? [filters.system_type] : [])}
                          onChange={(values) => handleFilterChange('system_type', values || [])}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                          maxTagCount="responsive"
                        >
                          {systemTypes.map(st => (
                            <Select.Option key={st.id} value={st.id} label={st.name}>
                              {st.name}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col xs={24} sm={12} md={8} lg={0} flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Chu kỳ</div>
                        <Select
                          placeholder="Chọn chu kỳ"
                          value={filters.cycle_months}
                          onChange={(value) => handleFilterChange('cycle_months', value === 'all' ? undefined : value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          {cycles.map(cycle => (
                            <Select.Option key={cycle.id} value={cycle.so_thang_moi_dot} label={cycle.ten_chu_ky}>
                              {cycle.ten_chu_ky}
                            </Select.Option>
                          ))}
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Trạng thái</div>
                        <Select
                          placeholder="Chọn trạng thái"
                          value={filters.status}
                          onChange={(value) => handleFilterChange('status', value === 'all' ? undefined : value)}
                          style={{ width: '100%' }}
                          allowClear
                          showSearch
                          filterOption={(input, option) =>
                            (option?.label || option?.children || '').toLowerCase().indexOf(input.toLowerCase()) >= 0
                          }
                        >
                          <Select.Option value="all" label="Tất cả">Tất cả</Select.Option>
                          <Select.Option value="active" label="Đang hoạt động">Đang hoạt động</Select.Option>
                          <Select.Option value="expired" label="Hết hạn HĐ">Hết hạn HĐ</Select.Option>
                          <Select.Option value="renewed" label="Đã gia hạn">Đã gia hạn</Select.Option>
                          <Select.Option value="inactive" label="Ngừng">Ngừng</Select.Option>
                        </Select>
                      </Col>
                      <Col flex="1 1 0" style={{ minWidth: 0 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: '#666' }}>Tìm kiếm</div>
                        <Input
                          allowClear
                          placeholder="Tên công trình, hệ thống, danh mục..."
                          prefix={<SearchOutlined style={{ color: '#bfbfbf' }} />}
                          value={filters.search}
                          onChange={(e) => handleFilterChange('search', e.target.value)}
                        />
                      </Col>
                      <Col xs={24} sm={12} md={8} lg={0} flex="0 0 auto" style={{ minWidth: 120 }}>
                        <div style={{ marginBottom: 4, fontSize: 12, color: 'transparent' }}>Đặt lại</div>
                        <Button icon={<ReloadOutlined />} onClick={handleResetFilters} style={{ width: '100%' }}>
                          Đặt lại
                        </Button>
                      </Col>
                    </Row>
                  </Card>
                  )}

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
                      x: 1100,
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
                        {(buildingsPagination.current - 1) * buildingsPagination.pageSize + 1}-{Math.min(
                          buildingsPagination.current * buildingsPagination.pageSize,
                          schedules.length
                        )} của {uniqueBuildingsCount} công trình
                      </span>
                      <Space>
                        <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
                        <Select
                          value={buildingsPagination.pageSize}
                          onChange={(size) => {
                            setBuildingsPagination({ current: 1, pageSize: Number(size) })
                          }}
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
                          disabled={buildingsPagination.current <= 1}
                          onClick={() => setBuildingsPagination((p) => ({ ...p, current: p.current - 1 }))}
                        >
                          Trước
                        </Button>
                        <span style={{ fontSize: 14 }}>
                          Trang {buildingsPagination.current} / {Math.max(1, Math.ceil(schedules.length / buildingsPagination.pageSize))}
                        </span>
                        <Button
                          size="small"
                          disabled={buildingsPagination.current >= Math.ceil(schedules.length / buildingsPagination.pageSize)}
                          onClick={() => setBuildingsPagination((p) => ({ ...p, current: p.current + 1 }))}
                        >
                          Sau
                        </Button>
                      </Space>
                    </div>
                  )}
                </>
  )
}
