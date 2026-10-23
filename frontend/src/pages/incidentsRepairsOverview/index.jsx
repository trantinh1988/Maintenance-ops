import { Card, Select, Button, Typography } from 'antd'
import {
  AlertOutlined,
  ToolOutlined,
  CalendarOutlined,
  BarChartOutlined,
  SyncOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  SwapOutlined,
  InboxOutlined,
  DollarOutlined,
  FileTextOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { useIsMobile } from '../../hooks/useIsMobile'
import { REPAIR_STATUS_LABELS } from '../../constants/incidentRepairLabels'
import OverviewPanel from './components/OverviewPanel'
import { useIncidentsRepairsOverview } from './hooks/useIncidentsRepairsOverview'
import '../constructionOverview/constructionOverview.css'
import './incidentsRepairsOverview.css'
import { TONE } from '../../theme'
import { workStatusColor } from '../../constants/statusTones'

const { Text } = Typography

// Màu trạng thái lấy từ bảng tông chung (constants/statusTones.js) — khớp Tag ở trang danh sách
const statusHex = (keys) => Object.fromEntries(keys.map((k) => [k, workStatusColor(k)]))
const MAINTENANCE_STATUS_HEX = statusHex(['planned', 'in_progress', 'done'])
const INCIDENT_STATUS_HEX = statusHex(['open', 'in_progress', 'resolved', 'closed', 'transferred'])
const REPAIR_STATUS_HEX = statusHex(['received', 'in_progress', 'completed', 'returned', 'cancelled'])

const RANK_COLORS = ['#0958d9', '#08979c', '#d48806', '#d4380d', '#531dab']

const MAINTENANCE_CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: TONE.info.color, icon: CalendarOutlined, status: null },
  {
    key: 'planned',
    title: 'Chưa làm',
    color: MAINTENANCE_STATUS_HEX.planned,
    icon: ClockCircleOutlined,
    status: 'planned',
  },
  {
    key: 'in_progress',
    title: 'Đang BT',
    color: MAINTENANCE_STATUS_HEX.in_progress,
    icon: SyncOutlined,
    status: 'in_progress',
  },
  {
    key: 'done',
    title: 'Hoàn thành',
    color: MAINTENANCE_STATUS_HEX.done,
    icon: CheckCircleOutlined,
    status: 'done',
  },
]

const INCIDENT_CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: TONE.info.color, icon: AlertOutlined, status: null },
  { key: 'open', title: 'Mở', color: INCIDENT_STATUS_HEX.open, icon: AlertOutlined, status: 'open' },
  { key: 'in_progress', title: 'Đang làm', color: INCIDENT_STATUS_HEX.in_progress, icon: SyncOutlined, status: 'in_progress' },
  { key: 'resolved', title: 'Hoàn thành', color: INCIDENT_STATUS_HEX.resolved, icon: CheckCircleOutlined, status: 'resolved' },
  { key: 'closed', title: 'Đã đóng', color: INCIDENT_STATUS_HEX.closed, icon: CloseCircleOutlined, status: 'closed' },
  { key: 'transferred', title: 'Chuyển', color: INCIDENT_STATUS_HEX.transferred, icon: SwapOutlined, status: 'transferred' },
]

const REPAIR_CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: TONE.info.color, icon: ToolOutlined, status: null },
  { key: 'received', title: 'Chờ thực hiện', color: REPAIR_STATUS_HEX.received, icon: InboxOutlined, status: 'received' },
  { key: 'in_progress', title: 'Đang làm', color: REPAIR_STATUS_HEX.in_progress, icon: SyncOutlined, status: 'in_progress' },
  { key: 'completed', title: 'Hoàn thành', color: REPAIR_STATUS_HEX.completed, icon: CheckCircleOutlined, status: 'completed' },
  { key: 'returned', title: 'Đã trả', color: REPAIR_STATUS_HEX.returned, icon: ClockCircleOutlined, status: 'returned' },
  { key: 'cancelled', title: 'Đã hủy', color: REPAIR_STATUS_HEX.cancelled, icon: CloseCircleOutlined, status: 'cancelled' },
]

function formatVndCompact(value) {
  const n = Number(value) || 0
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} tỷ`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} tr`
  return new Intl.NumberFormat('vi-VN').format(Math.round(n))
}

function monthDateRange(year, month) {
  if (!year || !month) return null
  const start = dayjs(`${year}-${String(month).padStart(2, '0')}-01`)
  if (!start.isValid()) return null
  return {
    start_date: start.format('YYYY-MM-DD'),
    end_date: start.endOf('month').format('YYYY-MM-DD'),
  }
}

function PreviousMonthUnfinished({ kpi, onOpen }) {
  if (!kpi) return null
  const pending = kpi.total > 0
  return (
    <div className={`ir-overview-carryover${pending ? ' is-pending' : ' is-clear'}`}>
      <span className="ir-overview-carryover-title">
        Quá hạn {kpi.overdueTotal} · trước tháng {kpi.month}/{kpi.year}
      </span>
      <button
        type="button"
        className="ir-overview-carryover-chip"
        onClick={() => onOpen({ status: 'planned' })}
      >
        <span>Chưa làm</span>
        <strong>{kpi.planned}</strong>
      </button>
      <button
        type="button"
        className="ir-overview-carryover-chip"
        onClick={() => onOpen({ status: 'in_progress' })}
      >
        <span>Đang BT</span>
        <strong>{kpi.in_progress}</strong>
      </button>
    </div>
  )
}

function buildMaintenanceChartItems(kpi) {
  return [
    {
      key: 'planned',
      label: 'Chưa làm',
      value: kpi?.by_status?.planned ?? 0,
      color: MAINTENANCE_STATUS_HEX.planned,
    },
    {
      key: 'in_progress',
      label: 'Đang bảo trì',
      value: kpi?.by_status?.in_progress ?? 0,
      color: MAINTENANCE_STATUS_HEX.in_progress,
    },
    {
      key: 'done',
      label: 'Hoàn thành',
      value: kpi?.by_status?.done ?? 0,
      color: MAINTENANCE_STATUS_HEX.done,
    },
  ]
}

function buildRepairChartItems(kpi) {
  return Object.keys(REPAIR_STATUS_LABELS).map((key) => ({
    key,
    label: REPAIR_STATUS_LABELS[key],
    value: kpi?.by_status?.[key] ?? 0,
    color: REPAIR_STATUS_HEX[key] || '#8c8c8c',
  }))
}

function buildIncidentRankItems(kpi) {
  return (kpi?.by_building || []).map((row, index) => ({
    key: String(row.building_id),
    buildingId: row.building_id,
    label: row.building_name || `CT #${row.building_id}`,
    value: row.count ?? 0,
    color: RANK_COLORS[index] || '#0958d9',
  }))
}

function buildRevenueRankItems(kpi) {
  return (kpi?.by_building || []).map((row, index) => ({
    key: row.building_name || `row-${index}`,
    buildingName: row.building_name,
    label: row.building_name || '—',
    value: Number(row.total_cost) || 0,
    color: RANK_COLORS[index] || '#0958d9',
  }))
}

const IncidentsRepairsOverviewPage = () => {
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const {
    year,
    setYear,
    month,
    setMonth,
    yearOptions,
    monthOptions,
    loading,
    maintenanceKpi,
    previousMonthKpi,
    overdueTotal,
    incidentKpi,
    repairKpi,
    revenueKpi,
    canViewMaintenance,
    canViewIncidents,
    canViewRepairs,
    canViewRevenue,
    refresh,
  } = useIncidentsRepairsOverview()

  const goMaintenance = ({ status, year: targetYear, month: targetMonth } = {}) => {
    const params = new URLSearchParams()
    const oy = targetYear ?? year
    const om = targetMonth !== undefined ? targetMonth : month
    if (status === 'in_progress') {
      params.set('tab', 'plan')
      params.set('trang_thai', 'in_progress')
      params.set('all_dots', '1')
      if (oy) params.set('operating_year', String(oy))
      if (om) params.set('month', String(om))
      navigate(`/maintenance/projects?${params.toString()}`)
      return
    }
    if (status === 'planned') {
      params.set('tab', 'overdue')
      if (oy) params.set('operating_year', String(oy))
      if (oy) params.set('overdue_year', String(oy))
      if (om) params.set('overdue_month', String(om))
      params.set('overdue_status', status)
      navigate(`/maintenance/projects?${params.toString()}`)
      return
    }
    params.set('tab', 'plan')
    if (oy) params.set('operating_year', String(oy))
    if (om) {
      params.set('month', String(om))
      params.set('all_dots', '1')
    }
    if (status) {
      params.set('trang_thai', status)
      params.set('all_dots', '1')
    }
    navigate(`/maintenance/projects?${params.toString()}`)
  }

  const goEarlierOverdue = ({ status } = {}) => {
    const params = new URLSearchParams()
    params.set('tab', 'overdue')
    if (year) {
      params.set('operating_year', String(year))
      params.set('overdue_year', String(year))
    }
    if (month) {
      params.set('overdue_month', String(month))
      params.set('overdue_before', '1')
    }
    if (status) params.set('overdue_status', status)
    navigate(`/maintenance/projects?${params.toString()}`)
  }

  const goIncidents = ({ status, buildingId } = {}) => {
    const params = new URLSearchParams()
    if (year) params.set('operating_year', String(year))
    if (status) params.set('status', status)
    if (buildingId) params.set('building_ids', String(buildingId))
    const range = monthDateRange(year, month)
    if (range) {
      params.set('start_date', range.start_date)
      params.set('end_date', range.end_date)
    }
    const qs = params.toString()
    navigate(qs ? `/incidents?${qs}` : '/incidents')
  }

  const goRepairs = ({ status } = {}) => {
    const params = new URLSearchParams()
    if (year) params.set('operating_year', String(year))
    if (status) params.set('status', status)
    const range = monthDateRange(year, month)
    if (range) {
      params.set('start_date', range.start_date)
      params.set('end_date', range.end_date)
    }
    const qs = params.toString()
    navigate(qs ? `/repairs?${qs}` : '/repairs')
  }

  const goRevenue = ({ buildingName } = {}) => {
    const params = new URLSearchParams()
    params.set('tab', 'revenue')
    if (buildingName) params.set('building_name', buildingName)
    navigate(`/repairs?${params.toString()}`)
  }

  const maintenanceCards = MAINTENANCE_CARD_DEFS.map((def) => ({
    ...def,
    value:
      def.key === 'all'
        ? (maintenanceKpi?.total ?? 0)
        : (maintenanceKpi?.by_status?.[def.key] ?? 0),
  }))

  const incidentCards = INCIDENT_CARD_DEFS.map((def) => ({
    ...def,
    value:
      def.key === 'all'
        ? (incidentKpi?.total ?? 0)
        : (incidentKpi?.by_status?.[def.key] ?? 0),
  }))

  const repairCards = REPAIR_CARD_DEFS.map((def) => ({
    ...def,
    value:
      def.key === 'all'
        ? (repairKpi?.total ?? 0)
        : (repairKpi?.by_status?.[def.key] ?? 0),
  }))

  const revenueCount = revenueKpi?.count ?? 0
  const revenueTotal = Number(revenueKpi?.total_cost) || 0
  const revenueAvg = revenueCount > 0 ? revenueTotal / revenueCount : 0
  const revenueCards = [
    {
      key: 'count',
      title: 'Số phiếu',
      color: '#0958d9',
      icon: FileTextOutlined,
      value: revenueCount,
    },
    {
      key: 'total',
      title: 'Tổng DT',
      color: '#389e0d',
      icon: DollarOutlined,
      value: formatVndCompact(revenueTotal),
    },
    {
      key: 'avg',
      title: 'TB / phiếu',
      color: '#d48806',
      icon: BarChartOutlined,
      value: formatVndCompact(revenueAvg),
    },
  ]

  const visiblePanels = [
    canViewMaintenance,
    canViewIncidents,
    canViewRepairs,
    canViewRevenue,
  ].filter(Boolean).length
  const monthLabel = month ? `tháng ${month}` : 'năm'
  const panelsClass = [
    'construction-overview-panels',
    'ir-overview-panels',
    visiblePanels === 4 ? 'is-ir-quad' : '',
    visiblePanels === 3 ? 'is-ir-triple' : '',
    visiblePanels === 2 ? 'is-ir-pair' : '',
    visiblePanels === 1 ? 'is-single' : '',
    isMobile ? 'is-mobile' : '',
  ].filter(Boolean).join(' ')

  const canViewAny =
    canViewMaintenance || canViewIncidents || canViewRepairs || canViewRevenue

  return (
    <div className={`construction-overview-page ir-overview-page fade-in${isMobile ? ' is-mobile' : ''}`}>
      <div className={`construction-overview-toolbar${isMobile ? ' is-mobile' : ''}`}>
        <div className="construction-overview-toolbar-filters">
          <Select
            size="small"
            value={year}
            onChange={setYear}
            options={yearOptions}
            style={{ width: isMobile ? '100%' : 100 }}
            placeholder="Năm"
          />
          <Select
            size="small"
            value={month ?? undefined}
            onChange={(v) => setMonth(v ?? null)}
            options={monthOptions}
            style={{ width: isMobile ? '100%' : 130 }}
            placeholder="Tất cả tháng"
            allowClear
          />
          <Button
            size="small"
            icon={<SyncOutlined />}
            onClick={refresh}
            loading={loading}
            title="Làm mới"
            aria-label="Làm mới"
            className={isMobile ? 'construction-overview-refresh-btn' : undefined}
          >
            {isMobile ? null : 'Làm mới'}
          </Button>
        </div>
      </div>

      {!canViewAny && (
        <Card size="small">
          <Text type="secondary">
            Bạn chưa có quyền xem Bảo trì, Sự cố, Sửa chữa hoặc Doanh thu sửa chữa.
          </Text>
        </Card>
      )}

      <div className={panelsClass}>
        {canViewMaintenance && (
          <OverviewPanel
            title="Bảo trì"
            icon={CalendarOutlined}
            cards={maintenanceCards}
            chartItems={buildMaintenanceChartItems(maintenanceKpi)}
            centerLabel="Công trình"
            centerValue={maintenanceKpi?.total ?? 0}
            loading={loading}
            onOpenList={() => goMaintenance()}
            onCardClick={(card) => goMaintenance({ status: card.status })}
            afterStats={
              <PreviousMonthUnfinished
                kpi={previousMonthKpi ? { ...previousMonthKpi, overdueTotal } : null}
                onOpen={({ status }) => goEarlierOverdue({ status })}
              />
            }
            statsCols={4}
            isMobile={isMobile}
          />
        )}

        {canViewIncidents && (
          <OverviewPanel
            title="Sự cố"
            icon={AlertOutlined}
            cards={incidentCards}
            chartMode="ranking"
            rankingTitle={`Top 5 công trình — ${monthLabel}/${year}`}
            rankingItems={buildIncidentRankItems(incidentKpi)}
            rankingEmptyText={`Chưa có sự cố trong ${monthLabel}`}
            onRankingClick={(item) => goIncidents({ buildingId: item.buildingId })}
            loading={loading}
            onOpenList={() => goIncidents()}
            onCardClick={(card) => goIncidents({ status: card.status })}
            statsCols={6}
            isMobile={isMobile}
          />
        )}

        {canViewRepairs && (
          <OverviewPanel
            title="Sửa chữa"
            icon={ToolOutlined}
            cards={repairCards}
            chartItems={buildRepairChartItems(repairKpi)}
            centerLabel="Phiếu SC"
            centerValue={repairKpi?.total ?? 0}
            loading={loading}
            onOpenList={() => goRepairs()}
            onCardClick={(card) => goRepairs({ status: card.status })}
            statsCols={6}
            isMobile={isMobile}
          />
        )}

        {canViewRevenue && (
          <div className="ir-overview-revenue">
            <OverviewPanel
              title="Doanh thu sửa chữa"
              icon={DollarOutlined}
              cards={revenueCards}
              chartMode="ranking"
              rankingTitle={`Top 5 công trình theo doanh thu — ${monthLabel}/${year}`}
              rankingItems={buildRevenueRankItems(revenueKpi)}
              rankingEmptyText={`Chưa có doanh thu trong ${monthLabel}`}
              rankingValueFormatter={formatVndCompact}
              onRankingClick={(item) => goRevenue({ buildingName: item.buildingName })}
              loading={loading}
              onOpenList={() => goRevenue()}
              onCardClick={() => goRevenue()}
              statsCols={3}
              isMobile={isMobile}
            />
          </div>
        )}
      </div>
    </div>
  )
}

export default IncidentsRepairsOverviewPage
