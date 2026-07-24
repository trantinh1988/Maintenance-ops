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
import useIsMobile from '../../../hooks/useIsMobile'

const { TextArea } = Input

export default function CycleDrawer() {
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
      <Drawer
        className="mnt-form-drawer"
        title={
          <Space>
            <ClockCircleOutlined style={{ color: '#722ed1' }} />
            <span>{editingCycle ? 'Sửa chu kỳ bảo trì' : 'Thêm chu kỳ bảo trì mới'}</span>
          </Space>
        }
        open={cycleModalVisible}
        onClose={closeCycleDrawer}
        width={isMobile ? '100%' : 'min(600px, 96vw)'}
        destroyOnClose
        footer={
          <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button onClick={closeCycleDrawer}>Đóng</Button>
            {!editingCycle && (
              <Button
                onClick={() =>
                  cycleForm.validateFields().then((values) => handleSubmitCycle(values, { keepOpen: true }))
                }
              >
                Thêm mới
              </Button>
            )}
            <Button type="primary" onClick={() => cycleForm.submit()}>
              Lưu
            </Button>
          </Space>
        }
      >
        <Form form={cycleForm} layout="vertical" onFinish={(values) => handleSubmitCycle(values)}>
          <Form.Item
            name="ten_chu_ky"
            label="Tên chu kỳ"
            rules={[{ required: true, message: 'Vui lòng nhập tên chu kỳ' }]}
          >
            <Input placeholder="Ví dụ: Chu kỳ 3 tháng" />
          </Form.Item>

          <Form.Item
            name="so_thang_moi_dot"
            label="Số tháng mỗi đợt"
            rules={[
              { required: true, message: 'Vui lòng nhập số tháng' },
              { type: 'number', min: 1, max: 12, message: 'Số tháng phải từ 1 đến 12' },
            ]}
          >
            <InputNumber
              min={1}
              max={12}
              placeholder="Ví dụ: 3, 4, 6"
              style={{ width: '100%' }}
              onChange={(value) => {
                const months = value ? parseInt(value) : null
                if (months && months > 0 && months <= 12) {
                  const dotsPerYear = Math.floor(12 / months)
                  cycleForm.setFieldsValue({ so_dot_trong_nam: dotsPerYear })
                } else {
                  cycleForm.setFieldsValue({ so_dot_trong_nam: null })
                }
              }}
            />
          </Form.Item>

          <Form.Item
            name="so_dot_trong_nam"
            label="Số đợt trong năm (tự động tính)"
          >
            <Input disabled placeholder="Tự động tính = 12 / số tháng" />
          </Form.Item>

          <Form.Item
            name="mo_ta_chi_tiet"
            label="Mô tả chi tiết"
          >
            <TextArea
              rows={4}
              placeholder="Nhập mô tả chi tiết về chu kỳ bảo trì..."
            />
          </Form.Item>

          <Form.Item
            name="trang_thai"
            label="Trạng thái"
            initialValue="active"
          >
            <Select>
              <Select.Option value="active">Hoạt động</Select.Option>
              <Select.Option value="inactive">Ngừng</Select.Option>
            </Select>
          </Form.Item>
        </Form>
      </Drawer>
  )
}
