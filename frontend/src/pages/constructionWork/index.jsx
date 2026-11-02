import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import './constructionWork.css'
import { useConstructionWork } from './hooks/useConstructionWork'
import { useIsMobile } from '../../hooks/useIsMobile'
import ConstructionWorkStatsBar from './components/ConstructionWorkStatsBar'
import ConstructionWorkToolbar from './components/ConstructionWorkToolbar'
import ConstructionWorkFilters from './components/ConstructionWorkFilters'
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
  const [showMobileSearch, setShowMobileSearch] = useState(false)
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
    handleStatusCardClick,
    handleReset,
    handlePrint,
    handleExportExcel,
    handleExportPDF,
    openSingleExport,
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

  const filtersActive = useMemo(() => {
    if (!filters) return false
    return Boolean(
      filters.keyword ||
      filters.status ||
      filters.due ||
      filters.overviewMonth ||
      filters.converted_to_warranty ||
      filters.leader ||
      filters.filterDate ||
      filters.filterMonth ||
      (filters.dateMode && filters.dateMode !== 'day'),
    )
  }, [filters])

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
      showSearch={showMobileSearch}
      searchActive={filtersActive}
      onToggleSearch={() => {
        setShowMobileSearch((prev) => {
          if (prev) return false
          return true
        })
      }}
    />
  )

  const filterBar = (
    <ConstructionWorkFilters
      filters={filters}
      keywordOptions={keywordSuggestOptions}
      leaderUsers={leaderUsers}
      hideLeaderFilter={lockOwnLeader}
      onFilterChange={handleFilterChange}
      onReset={handleReset}
      isMobile={isMobile}
    />
  )

  return (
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
          {showMobileSearch && filterBar}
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
        onClose={closeViewModal}
        onEdit={(work) => {
          closeViewModal()
          handleEdit(work)
        }}
        onAdvance={async (work) => {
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
        isMobile={isMobile}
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
  )
}

export default ConstructionWorkPage
