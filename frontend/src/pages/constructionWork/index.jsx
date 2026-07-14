import { Card } from 'antd'
import './constructionWork.css'
import { useConstructionWork } from './hooks/useConstructionWork'
import ConstructionWorkStatsBar from './components/ConstructionWorkStatsBar'
import ConstructionWorkToolbar from './components/ConstructionWorkToolbar'
import ConstructionWorkFilters from './components/ConstructionWorkFilters'
import ConstructionWorkList from './components/ConstructionWorkList'
import ConstructionWorkFormModal from './components/ConstructionWorkFormModal'
import ConstructionWorkViewModal from './components/ConstructionWorkViewModal'
import DispatchTableCard from '../../components/workDispatch/DispatchTableCard'
import { useModulePermission } from '../../hooks/useModulePermission'

const cardStyle = {
  borderRadius: 16,
  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
}

const ConstructionWorkPage = () => {
  const { canCreate } = useModulePermission('assignments_construction')
  const {
    loading,
    constructionWorks,
    sortedConstructionWorks,
    users,
    modalVisible,
    viewModalVisible,
    editingWork,
    viewingWork,
    exportLoading,
    form,
    pagination,
    filterVisible,
    activeOperatingYear,
    operatingYearsList,
    filters,
    buildingOptionsFromWorks,
    systemOptionsFromWorks,
    statusCounts,
    setModalVisible,
    setViewModalVisible,
    setFilterVisible,
    setActiveOperatingYear,
    setPagination,
    fetchConstructionWorks,
    handleAdd,
    handleEdit,
    handleDelete,
    handleView,
    handleSubmit,
    handleFilterChange,
    handleReset,
    handlePrint,
    handleExportExcel,
    handleExportPDF,
  } = useConstructionWork()

  return (
    <div>
      <ConstructionWorkStatsBar statusCounts={statusCounts} />

      <Card className="fade-in glass" style={{ ...cardStyle, marginBottom: 16 }}>
        <ConstructionWorkToolbar
          filterVisible={filterVisible}
          onToggleFilter={() => setFilterVisible(!filterVisible)}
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
        {filterVisible && (
          <div style={{ marginTop: 12 }}>
            <ConstructionWorkFilters
              filters={filters}
              buildingOptions={buildingOptionsFromWorks}
              systemOptions={systemOptionsFromWorks}
              users={users}
              onFilterChange={handleFilterChange}
              onReset={handleReset}
            />
          </div>
        )}
      </Card>

      <DispatchTableCard
        title="Danh sách công việc thi công"
        subtitle="Giám sát tiến độ thi công, phân bổ nhân sự và xử lý trạng thái theo thời gian thực"
        summaryItems={[
          { key: 'total', label: 'Tổng công việc', value: sortedConstructionWorks.length },
          { key: 'pending', label: 'Chưa bắt đầu', value: statusCounts.pending || 0 },
          { key: 'in_progress', label: 'Đang thực hiện', value: statusCounts.in_progress || 0 },
          { key: 'completed', label: 'Hoàn thành', value: statusCounts.completed || 0 },
        ]}
        toolbarRight={<span className="dispatch-table-total-pill">Tổng: {sortedConstructionWorks.length}</span>}
      >
        <ConstructionWorkList
          data={sortedConstructionWorks}
          users={users}
          loading={loading}
          pagination={pagination}
          stickyOffsetHeader={0}
          onPaginationChange={setPagination}
          onView={handleView}
          onEdit={handleEdit}
          onDelete={handleDelete}
        />
      </DispatchTableCard>

      <ConstructionWorkFormModal
        open={modalVisible}
        editingWork={editingWork}
        form={form}
        users={users}
        onCancel={() => setModalVisible(false)}
        onSubmit={handleSubmit}
      />

      <ConstructionWorkViewModal
        open={viewModalVisible}
        viewingWork={viewingWork}
        users={users}
        onClose={() => setViewModalVisible(false)}
      />
    </div>
  )
}

export default ConstructionWorkPage
