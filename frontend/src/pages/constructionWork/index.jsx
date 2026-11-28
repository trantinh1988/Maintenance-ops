import useCustomerFilters from '../../components/customers/useCustomerFilters'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card } from 'antd'
import dayjs from 'dayjs'
import { PlusOutlined } from '@ant-design/icons'
import './constructionWork.css'
import { useConstructionWork } from './hooks/useConstructionWork'
import { useIsMobile } from '../../hooks/useIsMobile'
import ConstructionWorkStatsBar from './components/ConstructionWorkStatsBar'
import ConstructionWorkToolbar from './components/ConstructionWorkToolbar'
import FilterBar, { peopleOptions } from '../../components/filters/FilterBar'
import { CONSTRUCTION_DUE_LABELS } from '../../utils/constructionWorkDisplayUtils'
import { dateFiltersFromPeriod, periodFromDateFilters } from '../../components/incidentsRepairs/dateFilterUtils'
import ConstructionWorkList from './components/ConstructionWorkList'
import ConstructionWorkMobileList from './components/ConstructionWorkMobileList'
import ConstructionWorkFormModal from './components/ConstructionWorkFormModal'
import ConstructionWorkViewModal from './components/ConstructionWorkViewModal'
import ConstructionWorkWarrantyModal from './components/ConstructionWorkWarrantyModal'
import ConstructionWorkDocumentsModal from './components/ConstructionWorkDocumentsModal'
import ExportOptionsModal from '../assignments/components/ExportOptionsModal'
import { useModulePermission } from '../../hooks/useModulePermission'

// Khung trang: bo góc/viền lấy từ CSS chung (.app-layout-content .ant-card.glass)
const cardStyle = {}

const ConstructionWorkPage = () => {
  const isMobile = useIsMobile()
  const [mobileListView, setMobileListView] = useState(false) // false = dạng thẻ (mặc định mobile)
  const { canCreate } = useModulePermission('assignments_construction')
  const {
    loading,
    sortedConstructionWorks,
    users,
    leaderUsers,
    isProjectManager,
    lockOwnLeader,
    modalVisible,
    viewModalVisible,
    editingWork,
    viewingWork,
    exportLoading,
    form,
    warrantyForm,
    pagination,
    warrantyModalOpen,
    warrantyTargetWork,
    warrantySubmitting,
    pendingFiles,
    existingFiles,
    filesToDelete,
    documentsModalWork,
    workDocuments,
    documentsLoading,
    viewFiles,
    viewFilesLoading,
    exportOptions,
    exportOptionsLoading,
    closeExportOptions,
    handleConfirmExportOptions,
    activeOperatingYear,
    operatingYearsList,
    filters,
    keywordSuggestOptions,
    buildingSuggestOptions,
    buildingAddressByName,
    systemSuggestOptions,
    statusCounts,
    setActiveOperatingYear,
    setPagination,
    setPendingFiles,
    setFilesToDelete,
    fetchConstructionWorks,
    handleAdd,
    handleEdit,
    handleDelete,
    handleComplete,
    openWarrantyModal,
    handleConvertToWarranty,
    closeWarrantyModal,
    handleView,
    closeViewModal,
    closeFormModal,
    openWorkDocuments,
    closeWorkDocuments,
    handleSubmit,
    dailyStaffingChecked,
    setDailyStaffingChecked,
    handleFilterChange,
    patchFilters,
    handleStatusCardClick,
    handleReset,
    handlePrint,
    handleExportExcel,
    handleExportPDF,
    openSingleExport,
    completeModal,
  } = useConstructionWork()

  // ?create=1 (nút Tạo nhanh trên header) → mở form thêm, rồi bỏ tham số khỏi URL
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('create') !== '1') return
    const next = new URLSearchParams(searchParams)
    next.delete('create')
    setSearchParams(next, { replace: true })
    if (canCreate) handleAdd()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, canCreate])

  const listProps = {
    data: sortedConstructionWorks,
    users,
    loading,
    pagination,
    isProjectManager,
    onPaginationChange: setPagination,
    onView: handleView,
    onEdit: handleEdit,
    onDelete: handleDelete,
    onComplete: handleComplete,
    onConvertToWarranty: openWarrantyModal,
    onOpenDocuments: openWorkDocuments,
  }

  const toolbar = (
    <ConstructionWorkToolbar
      onAdd={handleAdd}
      onRefresh={fetchConstructionWorks}
      onPrint={handlePrint}
      onExportExcel={handleExportExcel}
      onExportPDF={handleExportPDF}
      exportLoading={exportLoading}
      activeOperatingYear={activeOperatingYear}
      onOperatingYearChange={setActiveOperatingYear}
      operatingYearsList={operatingYearsList}
      canCreate={canCreate}
      isMobile={isMobile}
      mobileListView={mobileListView}
      onToggleMobileListView={() => setMobileListView((v) => !v)}
    />
  )

  const yearOptions = useMemo(() => {
    const currentYear = dayjs().year()
    const fromApi = Array.isArray(operatingYearsList) ? operatingYearsList : []
    return [...new Set([currentYear, activeOperatingYear, ...fromApi, currentYear - 2, currentYear - 1, currentYear + 1])]
      .filter((y) => Number.isInteger(y) && y >= 2000 && y <= 2100)
      .sort((a, b) => b - a)
      .map((y) => ({ label: String(y), value: y }))
  }, [operatingYearsList, activeOperatingYear])

  // Khách hàng / Nhóm KH (máy chủ lọc qua ?customer= / ?customer_group=)
  const customerFilters = useCustomerFilters({ value: filters, onChange: patchFilters })

  // Thanh lọc mới — luôn hiện, thay khung lọc cũ (Ngày/Tháng + ô chọn)
  const filterBar = (
    <FilterBar
      isMobile={isMobile}
      className="cw-filter-bar"
      search={{
        value: filters.keyword,
        options: keywordSuggestOptions,
        placeholder: 'Mã CT / tên công trình / hệ thống',
        onChange: (v) => patchFilters({ keyword: v || null }),
      }}
      period={{
        value: periodFromDateFilters(filters),
        onChange: (p) => patchFilters(dateFiltersFromPeriod(p)),
        emptyLabel: filters.overviewMonth
          ? `Tháng ${filters.overviewMonth}/${activeOperatingYear}`
          : `Cả năm ${activeOperatingYear || ''}`.trim(),
        // Năm vận hành chọn trong nút Thời gian (bỏ ô Năm rời trên thanh công cụ)
        years: { value: activeOperatingYear, options: yearOptions, onChange: setActiveOperatingYear },
      }}
      fields={[
        {
          key: 'status',
          label: 'Trạng thái',
          value: filters.status,
          options: [
            { label: 'Chờ thực hiện', value: 'pending' },
            { label: 'Đang làm', value: 'in_progress' },
            { label: 'Hoàn thành', value: 'completed' },
            { label: 'Đã hủy', value: 'cancelled' },
          ],
          onChange: (v) => patchFilters({ status: v }),
        },
        {
          key: 'due',
          label: 'Cần xử lý',
          width: 160,
          value: filters.due,
          options: Object.entries(CONSTRUCTION_DUE_LABELS).map(([value, label]) => ({ value, label })),
          onChange: (v) => patchFilters({ due: v }),
        },
        {
          key: 'leader',
          label: 'Phụ trách',
          hidden: lockOwnLeader,
          value: filters.leader,
          options: peopleOptions(leaderUsers),
          onChange: (v) => patchFilters({ leader: v }),
        },
        ...customerFilters.fields,
        {
          key: 'building',
          label: 'Công trình',
          more: true,
          width: 170,
          value: filters.building,
          options: buildingSuggestOptions.map((name) => ({ value: name, label: name })),
          onChange: (v) => patchFilters({ building: v }),
        },
        {
          key: 'system',
          label: 'Hệ thống',
          more: true,
          value: filters.system,
          options: systemSuggestOptions.map((name) => ({ value: name, label: name })),
          onChange: (v) => patchFilters({ system: v }),
        },
      ]}
      tags={[
        filters.overviewMonth && {
          key: 'month',
          label: `Tháng ${filters.overviewMonth} (từ Tổng quan)`,
          onClear: () => handleFilterChange('overviewMonth', null),
        },
        filters.converted_to_warranty && {
          key: 'warranty',
          label: 'Đã chuyển bảo hành',
          onClear: () => handleFilterChange('converted_to_warranty', null),
        },
        filters.focus_id != null && filters.focus_id !== '' && {
          key: 'focus',
          label: 'Chỉ hạng mục mở từ liên kết',
          onClear: () => handleFilterChange('focus_id', null),
        },
      ]}
      onReset={handleReset}
      summary={!loading ? `${sortedConstructionWorks.length.toLocaleString('vi-VN')} hạng mục` : null}
    />
  )

  return (
    <>
    {completeModal}
    <div className={`construction-work-page${isMobile ? ' construction-work-page-mobile construction-work-page-mobile--compact' : ''}`}>
      <ConstructionWorkStatsBar
        statusCounts={statusCounts}
        activeStatus={filters.due || filters.status}
        onStatusClick={handleStatusCardClick}
        isMobile={isMobile}
      />

      {isMobile ? (
        <div className="cw-mobile-controls cw-mobile-controls--compact fade-in">
          {toolbar}
          {filterBar}
        </div>
      ) : (
        <Card className="fade-in glass" style={{ ...cardStyle, marginBottom: 16 }}>
          {toolbar}
          <div style={{ marginTop: 12 }}>{filterBar}</div>
        </Card>
      )}

      {isMobile ? (
        <div className="cw-mobile-list-wrap fade-in">
          <ConstructionWorkMobileList {...listProps} listView={mobileListView} />
        </div>
      ) : (
        <Card className="fade-in glass construction-work-table-card" style={cardStyle}>
          <ConstructionWorkList {...listProps} stickyOffsetHeader={64} />
        </Card>
      )}

      {isMobile && canCreate && (
        <button type="button" className="mpm-fab" onClick={handleAdd}>
          <PlusOutlined />
          <span>Thêm công việc</span>
        </button>
      )}

      <ConstructionWorkFormModal
        open={modalVisible}
        editingWork={editingWork}
        form={form}
        users={users}
        leaderUsers={leaderUsers}
        isProjectManager={lockOwnLeader}
        buildingOptions={buildingSuggestOptions}
        buildingAddressByName={buildingAddressByName}
        systemOptions={systemSuggestOptions}
        pendingFiles={pendingFiles}
        existingFiles={existingFiles}
        filesToDelete={filesToDelete}
        onPendingFilesChange={setPendingFiles}
        onMarkFileDelete={(id) => setFilesToDelete((prev) => [...prev, id])}
        onCancel={closeFormModal}
        onSubmit={handleSubmit}
        isMobile={isMobile}
        dailyStaffingChecked={dailyStaffingChecked}
        onDailyStaffingChange={setDailyStaffingChecked}
      />

      <ConstructionWorkViewModal
        open={viewModalVisible}
        viewingWork={viewingWork}
        users={users}
        files={viewFiles}
        filesLoading={viewFilesLoading}
        isProjectManager={isProjectManager}
        isMobile={isMobile}
        onClose={closeViewModal}
        onEdit={(work) => {
          closeViewModal()
          handleEdit(work)
        }}
        onAdvance={async (work) => {
          if (work.status === 'in_progress') {
            // Hộp «Xác nhận hoàn thành» thay cho cửa sổ chi tiết
            closeViewModal()
            handleComplete(work)
            return
          }
          await handleComplete(work)
          handleView(work)
        }}
        onConvertToWarranty={(work) => {
          closeViewModal()
          openWarrantyModal(work)
        }}
        onPrint={() => openSingleExport('print')}
        onExportExcel={() => openSingleExport('excel')}
        onExportPDF={() => openSingleExport('pdf')}
      />

      <ConstructionWorkWarrantyModal
        open={warrantyModalOpen}
        work={warrantyTargetWork}
        form={warrantyForm}
        confirming={warrantySubmitting}
        onCancel={closeWarrantyModal}
        onSubmit={handleConvertToWarranty}
        isMobile={isMobile}
      />

      <ConstructionWorkDocumentsModal
        work={documentsModalWork}
        documents={workDocuments}
        loading={documentsLoading}
        onClose={closeWorkDocuments}
      />

      <ExportOptionsModal
        open={exportOptions.open}
        mode={exportOptions.mode}
        confirmLoading={exportOptionsLoading}
        onCancel={closeExportOptions}
        onConfirm={handleConfirmExportOptions}
      />
    </div>
    </>
  )
}

export default ConstructionWorkPage
