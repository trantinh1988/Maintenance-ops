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
  formatDueDaysLabel,
} from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'
import useIsMobile from '../../../hooks/useIsMobile'
import TabToolbar from './TabToolbar'
import ExportMenuButton from './ExportMenuButton'
import MaintenanceStatCard from './MaintenanceStatCard'
import TablePagination from './TablePagination'
import MaintenanceFilterDrawer from './mobile/MaintenanceFilterDrawer'
import DueMobileList from './mobile/DueMobileList'

const { TextArea } = Input

export default function DueTab() {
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
    if (dueFilters.category && dueFilters.category !== 'all') n += 1
    if (dueFilters.zone && dueFilters.zone !== 'all') n += 1
    if (dueFilters.building && dueFilters.building !== 'all') n += 1
    if (dueFilters.system_type && dueFilters.system_type !== 'all') n += 1
    return n
  }, [dueFilters])

  const dueBuildingsForFilter = useMemo(() => {
    if (dueFilters.zone) return getBuildingsByZoneId(dueFilters.zone)
    if (dueFilters.category) return getBuildingsByCategory(buildingsTree, dueFilters.category)
    return allBuildings || []
  }, [dueFilters.zone, dueFilters.category, buildingsTree, allBuildings, getBuildingsByZoneId])

  const statsRow = (
    <Row gutter={[8, 8]} className="mnt-m-stats" style={{ marginBottom: 8 }}>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard color="#faad14" title="Tổng" value={dueStats.total} />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#ff4d4f"
          title="≤7 ngày"
          value={dueStats.in7Days}
          prefix={<WarningOutlined />}
          onClick={() => setDueStatsFilter((prev) => (prev === 'in7' ? 'all' : 'in7'))}
        />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#ff7a45"
          title="≤14 ngày"
          value={dueStats.in14Days}
          prefix={<WarningOutlined />}
          onClick={() => setDueStatsFilter((prev) => (prev === 'in14' ? 'all' : 'in14'))}
        />
      </Col>
      <Col xs={6} sm={6} md={6}>
        <MaintenanceStatCard
          color="#faad14"
          title="≤20 ngày"
          value={dueStats.in20Days}
          prefix={<WarningOutlined />}
          onClick={() => setDueStatsFilter((prev) => (prev === 'in20' ? 'all' : 'in20'))}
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
                onPrint={handlePrintDue}
                onExcel={handleExportDueExcel}
                onPdf={handleExportDuePDF}
                loading={exportLoading}
              />
            </div>
          </div>
        </div>

        <MaintenanceFilterDrawer
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          activeCount={activeFilterCount}
          onClear={handleResetDueFilters}
        >
          <div className="mnt-m-filter-field">
            <label>Danh mục</label>
            <Select
              placeholder="Chọn danh mục"
              value={dueFilters.category}
              onChange={(value) => handleDueFilterChange('category', value)}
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
              value={dueFilters.zone}
              onChange={(value) => handleDueFilterChange('zone', value)}
              style={{ width: '100%' }}
              allowClear
              options={[
                { value: 'all', label: 'Tất cả' },
                ...getZonesListForDue().map((z) => ({ value: z.id, label: z.name })),
              ]}
            />
          </div>
          <div className="mnt-m-filter-field">
            <label>Công trình</label>
            <Select
              placeholder="Chọn công trình"
              value={dueFilters.building}
              onChange={(value) => handleDueFilterChange('building', value)}
              style={{ width: '100%' }}
              allowClear
              showSearch
              optionFilterProp="label"
              options={[
                { value: 'all', label: 'Tất cả' },
                ...dueBuildingsForFilter.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          </div>
          <div className="mnt-m-filter-field">
            <label>Hệ thống</label>
            <Select
              placeholder="Chọn hệ thống"
              value={dueFilters.system_type}
              onChange={(value) => handleDueFilterChange('system_type', value)}
              style={{ width: '100%' }}
              allowClear
              options={[
                { value: 'all', label: 'Tất cả' },
                ...systemTypes.map((st) => ({ value: st.id, label: st.name })),
              ]}
            />
          </div>
        </MaintenanceFilterDrawer>

        {dueItemsFiltered.length > 0 ? (
          <>
            <DueMobileList items={paginatedDueItems} loading={loading} onView={handleViewDetail} />
            <TablePagination
              total={dueItemsFiltered.length}
              current={duePagination.current}
              pageSize={duePagination.pageSize}
              onChange={setDuePagination}
              unitLabel="đợt tới hạn"
            />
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

  return (
                <>
                  {/* Statistics Cards */}
                  {statsRow}

                  {/* Bộ lọc + Actions - Tab Bảo trì tới hạn */}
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
                          onPrint={handlePrintDue}
                          onExcel={handleExportDueExcel}
                          onPdf={handleExportDuePDF}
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
                    <TablePagination
                      total={dueItemsFiltered.length}
                      current={duePagination.current}
                      pageSize={duePagination.pageSize}
                      onChange={setDuePagination}
                      unitLabel="đợt tới hạn"
                    />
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
