import { Card } from 'antd'
import './constructionWork.css'
import { useConstructionWork } from './hooks/useConstructionWork'
import ConstructionWorkStatsBar from './components/ConstructionWorkStatsBar'
import ConstructionWorkToolbar from './components/ConstructionWorkToolbar'
import ConstructionWorkFilters from './components/ConstructionWorkFilters'
import ConstructionWorkList from './components/ConstructionWorkList'
import ConstructionWorkFormModal from './components/ConstructionWorkFormModal'
import ConstructionWorkViewModal from './components/ConstructionWorkViewModal'
import ConstructionWorkWarrantyModal from './components/ConstructionWorkWarrantyModal'
import ConstructionWorkDocumentsModal from './components/ConstructionWorkDocumentsModal'
import { useModulePermission } from '../../hooks/useModulePermission'

const cardStyle = {
  borderRadius: 16,
  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
}

const ConstructionWorkPage = () => {
  const { canCreate } = useModulePermission('assignments_construction')
  const {
    loading,
    sortedConstructionWorks,
    users,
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
    activeOperatingYear,
    operatingYearsList,
    filters,
    keywordSuggestOptions,
    buildingSuggestOptions,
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
    handleFilterChange,
    handleReset,
    handlePrint,
    handleExportExcel,
    handleExportPDF,
  } = useConstructionWork()

  return (
    <div className="construction-work-page">
      <ConstructionWorkStatsBar statusCounts={statusCounts} />

      <Card className="fade-in glass" style={{ ...cardStyle, marginBottom: 16 }}>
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
        />
        <div style={{ marginTop: 12 }}>
          <ConstructionWorkFilters
            filters={filters}
            keywordOptions={keywordSuggestOptions}
            users={users}
            onFilterChange={handleFilterChange}
            onReset={handleReset}
          />
        </div>
      </Card>

      <Card className="fade-in glass construction-work-table-card" style={cardStyle}>
        <ConstructionWorkList
          data={sortedConstructionWorks}
          users={users}
          loading={loading}
          pagination={pagination}
          stickyOffsetHeader={64}
          onPaginationChange={setPagination}
          onView={handleView}
          onEdit={handleEdit}
          onDelete={handleDelete}
          onComplete={handleComplete}
          onConvertToWarranty={openWarrantyModal}
          onOpenDocuments={openWorkDocuments}
        />
      </Card>

      <ConstructionWorkFormModal
        open={modalVisible}
        editingWork={editingWork}
        form={form}
        users={users}
        buildingOptions={buildingSuggestOptions}
        systemOptions={systemSuggestOptions}
        pendingFiles={pendingFiles}
        existingFiles={existingFiles}
        filesToDelete={filesToDelete}
        onPendingFilesChange={setPendingFiles}
        onMarkFileDelete={(id) => setFilesToDelete((prev) => [...prev, id])}
        onCancel={closeFormModal}
        onSubmit={handleSubmit}
      />

      <ConstructionWorkViewModal
        open={viewModalVisible}
        viewingWork={viewingWork}
        users={users}
        files={viewFiles}
        filesLoading={viewFilesLoading}
        onClose={closeViewModal}
      />

      <ConstructionWorkWarrantyModal
        open={warrantyModalOpen}
        work={warrantyTargetWork}
        form={warrantyForm}
        confirming={warrantySubmitting}
        onCancel={closeWarrantyModal}
        onSubmit={handleConvertToWarranty}
      />

      <ConstructionWorkDocumentsModal
        work={documentsModalWork}
        documents={workDocuments}
        loading={documentsLoading}
        onClose={closeWorkDocuments}
      />
    </div>
  )
}

export default ConstructionWorkPage
