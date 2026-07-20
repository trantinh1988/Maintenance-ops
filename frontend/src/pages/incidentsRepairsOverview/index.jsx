import { Card, Select, Button, Typography } from 'antd'
import {
  AlertOutlined,
  ToolOutlined,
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
import {
  INCIDENT_STATUS_LABELS,
  REPAIR_STATUS_LABELS,
} from '../../constants/incidentRepairLabels'
import OverviewPanel from './components/OverviewPanel'
import { useIncidentsRepairsOverview } from './hooks/useIncidentsRepairsOverview'
import '../constructionOverview/constructionOverview.css'
import './incidentsRepairsOverview.css'

const { Text } = Typography

const INCIDENT_STATUS_HEX = {
  open: '#cf1322',
  in_progress: '#0958d9',
  resolved: '#389e0d',
  closed: '#434343',
  transferred: '#d46b08',
}

const REPAIR_STATUS_HEX = {
  received: '#0958d9',
  in_progress: '#08979c',
  completed: '#389e0d',
  returned: '#434343',
  cancelled: '#cf1322',
}

const RANK_COLORS = ['#0958d9', '#08979c', '#d48806', '#d4380d', '#531dab']

const INCIDENT_CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: '#0958d9', icon: AlertOutlined, status: null },
  { key: 'open', title: 'Mở', color: INCIDENT_STATUS_HEX.open, icon: AlertOutlined, status: 'open' },
  { key: 'in_progress', title: 'Đang XL', color: INCIDENT_STATUS_HEX.in_progress, icon: SyncOutlined, status: 'in_progress' },
  { key: 'resolved', title: 'Đã XL', color: INCIDENT_STATUS_HEX.resolved, icon: CheckCircleOutlined, status: 'resolved' },
  { key: 'closed', title: 'Đã đóng', color: INCIDENT_STATUS_HEX.closed, icon: CloseCircleOutlined, status: 'closed' },
  { key: 'transferred', title: 'Chuyển', color: INCIDENT_STATUS_HEX.transferred, icon: SwapOutlined, status: 'transferred' },
]

const REPAIR_CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: '#0958d9', icon: ToolOutlined, status: null },
  { key: 'received', title: 'Tiếp nhận', color: REPAIR_STATUS_HEX.received, icon: InboxOutlined, status: 'received' },
  { key: 'in_progress', title: 'Đang SC', color: REPAIR_STATUS_HEX.in_progress, icon: SyncOutlined, status: 'in_progress' },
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

function buildIncidentChartItems(kpi) {
  return Object.keys(INCIDENT_STATUS_LABELS).map((key) => ({
    key,
    label: INCIDENT_STATUS_LABELS[key],
    value: kpi?.by_status?.[key] ?? 0,
    color: INCIDENT_STATUS_HEX[key] || '#8c8c8c',
  }))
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
    incidentKpi,
    repairKpi,
    revenueKpi,
    canViewIncidents,
    canViewRepairs,
    canViewRevenue,
    refresh,
  } = useIncidentsRepairsOverview()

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
    if (buildingName) params.set('building_name', buildingName)
    const qs = params.toString()
    navigate(qs ? `/repairs/revenue?${qs}` : '/repairs/revenue')
  }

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

  const visiblePanels = [canViewIncidents, canViewRepairs, canViewRevenue].filter(Boolean).length
  const hasTopPair = canViewIncidents && canViewRepairs
  const monthLabel = month ? `tháng ${month}` : 'năm'
  const panelsClass = [
    'construction-overview-panels',
    'ir-overview-panels',
    hasTopPair && canViewRevenue ? 'is-ir-grid' : '',
    hasTopPair && !canViewRevenue ? 'is-ir-pair' : '',
    !hasTopPair && visiblePanels >= 2 ? 'is-stacked' : '',
    visiblePanels === 1 ? 'is-single' : '',
    isMobile ? 'is-mobile' : '',
  ].filter(Boolean).join(' ')

  return (
    <div className={`construction-overview-page ir-overview-page fade-in${isMobile ? ' is-mobile' : ''}`}>
      <div className={`construction-overview-toolbar${isMobile ? ' is-mobile' : ''}`}>
        <Text strong className="construction-overview-title ir-overview-title">
          Tổng quan Sự cố - Sửa chữa
        </Text>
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

      {!canViewIncidents && !canViewRepairs && !canViewRevenue && (
        <Card size="small">
          <Text type="secondary">Bạn chưa có quyền xem Sự cố, Sửa chữa hoặc Doanh thu sửa chữa.</Text>
        </Card>
      )}

      <div className={panelsClass}>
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
