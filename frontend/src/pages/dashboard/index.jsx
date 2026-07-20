import { useState } from 'react'
import { Row, Col } from 'antd'
import { useDashboardData } from './hooks/useDashboardData'
import ModuleKpiSection from './components/ModuleKpiSection'
import ScheduleTodayCard from './components/ScheduleTodayCard'
import IncidentsListCard from './components/IncidentsListCard'
import RepairsListCard from './components/RepairsListCard'
import ScheduleDetailModal from './components/ScheduleDetailModal'
import IncidentDetailModal from './components/IncidentDetailModal'
import RepairDetailModal from './components/RepairDetailModal'
import './dashboard.css'

const Dashboard = () => {
  const {
    moduleKpis,
    kpiLoading,
    recentIncidents,
    recentRepairs,
    incidentsLoading,
    repairsLoading,
    scheduleTasks,
    scheduleTasksTotal,
    scheduleTasksPagination,
    setScheduleTasksPagination,
    scheduleTasksLoading,
  } = useDashboardData()

  const [scheduleDetailRecord, setScheduleDetailRecord] = useState(null)
  const [scheduleDetailOpen, setScheduleDetailOpen] = useState(false)
  const [incidentDetailId, setIncidentDetailId] = useState(null)
  const [incidentDetailOpen, setIncidentDetailOpen] = useState(false)
  const [repairDetailId, setRepairDetailId] = useState(null)
  const [repairDetailOpen, setRepairDetailOpen] = useState(false)

  return (
    <div className="dashboard-page" style={{ background: 'transparent', minHeight: '100%' }}>
      <ModuleKpiSection moduleKpis={moduleKpis} kpiLoading={kpiLoading} />

      <Row gutter={[16, 16]} className="dashboard-list-row">
        <Col xs={24} md={12} lg={8}>
          <ScheduleTodayCard
            items={scheduleTasks}
            total={scheduleTasksTotal}
            loading={scheduleTasksLoading}
            pagination={scheduleTasksPagination}
            onPaginationChange={setScheduleTasksPagination}
            onItemClick={(item) => {
              setScheduleDetailRecord(item)
              setScheduleDetailOpen(true)
            }}
          />
        </Col>
        <Col xs={24} md={12} lg={8}>
          <RepairsListCard
            items={recentRepairs}
            loading={repairsLoading}
            onItemClick={(id) => {
              setRepairDetailId(id)
              setRepairDetailOpen(true)
            }}
          />
        </Col>
        <Col xs={24} md={12} lg={8}>
          <IncidentsListCard
            items={recentIncidents}
            loading={incidentsLoading}
            onItemClick={(id) => {
              setIncidentDetailId(id)
              setIncidentDetailOpen(true)
            }}
          />
        </Col>
      </Row>

      <ScheduleDetailModal
        open={scheduleDetailOpen}
        record={scheduleDetailRecord}
        onClose={() => {
          setScheduleDetailOpen(false)
          setScheduleDetailRecord(null)
        }}
      />
      <IncidentDetailModal
        open={incidentDetailOpen}
        incidentId={incidentDetailId}
        onClose={() => {
          setIncidentDetailOpen(false)
          setIncidentDetailId(null)
        }}
      />
      <RepairDetailModal
        open={repairDetailOpen}
        repairId={repairDetailId}
        onClose={() => {
          setRepairDetailOpen(false)
          setRepairDetailId(null)
        }}
      />
    </div>
  )
}

export default Dashboard
