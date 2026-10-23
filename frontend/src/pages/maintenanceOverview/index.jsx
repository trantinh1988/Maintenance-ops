import { useMemo } from 'react'
import { Alert, Card, Select, Button, Typography } from 'antd'
import {
  HomeOutlined,
  SettingOutlined,
  SyncOutlined,
  FolderOutlined,
  EnvironmentOutlined,
  CheckCircleOutlined,
  StopOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  FundProjectionScreenOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { useIsMobile } from '../../hooks/useIsMobile'
import OverviewPanel from './components/OverviewPanel'
import AlertLists from './components/AlertLists'
import { useMaintenanceOverview } from './hooks/useMaintenanceOverview'
import { mergeAlertItems } from './utils/mergeAlertItems'
import '../constructionOverview/constructionOverview.css'
import './maintenanceOverview.css'
import { BRAND, NODE_TYPE_COLOR, TONE } from '../../theme'

const { Text } = Typography

// Màu theo ý nghĩa (src/theme TONE): chưa làm = xám, đang làm = xanh, xong = xanh lá
const PLAN_STATUS_HEX = {
  planned: TONE.neutral.color,
  in_progress: TONE.info.color,
  done: TONE.success.color,
}

const MONTH_BAR_COLOR = '#1677ff'
const MONTH_BAR_ACTIVE = BRAND.primaryActive

const BUILDING_CARD_DEFS = [
  { key: 'categories', title: 'Danh mục', color: NODE_TYPE_COLOR.category, icon: FolderOutlined },
  { key: 'zones', title: 'Khu vực', color: NODE_TYPE_COLOR.zone, icon: EnvironmentOutlined },
  { key: 'buildings', title: 'Công trình', color: NODE_TYPE_COLOR.building, icon: HomeOutlined },
  { key: 'active', title: 'Hoạt động', color: TONE.success.color, icon: CheckCircleOutlined },
  { key: 'inactive', title: 'Ngừng', color: TONE.neutral.color, icon: StopOutlined },
]

/** Ưu tiên tới hạn / quá hạn trước các chỉ số đợt. */
const PLAN_PRIORITY_CARD_DEFS = [
  {
    key: 'due',
    title: 'Bảo trì tới hạn',
    color: TONE.warning.color,
    icon: ClockCircleOutlined,
    tab: 'due',
    trang_thai: null,
  },
  {
    key: 'overdue',
    title: 'Bảo trì quá hạn',
    color: TONE.danger.color,
    icon: WarningOutlined,
    tab: 'overdue',
    trang_thai: null,
  },
]

const PLAN_STATUS_CARD_DEFS = [
  {
    key: 'all',
    title: 'Tổng CT',
    color: '#1677ff',
    icon: FundProjectionScreenOutlined,
    tab: 'plan',
    trang_thai: null,
  },
  {
    key: 'planned',
    title: 'Chưa làm',
    color: PLAN_STATUS_HEX.planned,
    icon: ClockCircleOutlined,
    tab: 'plan',
    trang_thai: 'planned',
  },
  {
    key: 'in_progress',
    title: 'Đang làm',
    color: PLAN_STATUS_HEX.in_progress,
    icon: SyncOutlined,
    tab: 'plan',
    trang_thai: 'in_progress',
  },
  {
    key: 'done',
    title: 'Đã xong',
    color: PLAN_STATUS_HEX.done,
    icon: CheckCircleOutlined,
    tab: 'plan',
    trang_thai: 'done',
  },
]

function buildingCardValue(kpi, key) {
  if (!kpi) return 0
  switch (key) {
    case 'categories':
      return kpi.total_categories ?? 0
    case 'zones':
      return kpi.total_zones ?? 0
    case 'buildings':
      return kpi.total_buildings ?? 0
    case 'active':
      return kpi.active_buildings ?? 0
    case 'inactive':
      return kpi.inactive_buildings ?? 0
    default:
      return 0
  }
}

function planCardValue(summary, statusKpi, key) {
  switch (key) {
    case 'due':
      return summary?.due_count ?? 0
    case 'overdue':
      return summary?.overdue_count ?? 0
    case 'all':
      return statusKpi?.total_batches ?? 0
    case 'planned':
    case 'in_progress':
    case 'done':
      return statusKpi?.by_status?.[key] ?? 0
    default:
      return 0
  }
}

function buildPlanStatusChartItems(statusKpi) {
  return [
    {
      key: 'planned',
      label: 'Chưa làm',
      value: statusKpi?.by_status?.planned ?? 0,
      color: PLAN_STATUS_HEX.planned,
    },
    {
      key: 'in_progress',
      label: 'Đang làm',
      value: statusKpi?.by_status?.in_progress ?? 0,
      color: PLAN_STATUS_HEX.in_progress,
    },
    {
      key: 'done',
      label: 'Đã xong',
      value: statusKpi?.by_status?.done ?? 0,
      color: PLAN_STATUS_HEX.done,
    },
  ]
}

function buildMonthChartItems(byMonth, activeMonth) {
  const rows = Array.isArray(byMonth) ? byMonth : []
  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1
    const row = rows.find((r) => r.month === month) || {}
    return {
      key: `m-${month}`,
      month,
      label: `T${month}`,
      value: row.total ?? 0,
      active: activeMonth === month,
      color: activeMonth === month ? MONTH_BAR_ACTIVE : MONTH_BAR_COLOR,
    }
  })
}

const MaintenanceOverviewPage = () => {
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
    loadError,
    buildingsKpi,
    plansSummary,
    planStatusKpi,
    canViewBuildings,
    canViewPlans,
    refresh,
  } = useMaintenanceOverview()

  const goBuildings = () => navigate('/buildings/list')

  const goPlans = ({ tab = 'plan', trang_thai = null } = {}) => {
    const params = new URLSearchParams()
    params.set('tab', tab)
    if (year) params.set('operating_year', String(year))
    // Card trạng thái CT: lọc đúng công trình thuộc tháng đang xem
    if (tab === 'plan' && month) {
      params.set('month', String(month))
      params.set('all_dots', '1')
    }
    if (trang_thai) {
      params.set('trang_thai', trang_thai)
      params.set('all_dots', '1')
    }
    navigate(`/maintenance/projects?${params.toString()}`)
  }

  const dueItemsMerged = useMemo(
    () =>
      mergeAlertItems(plansSummary?.due_items, { daysKey: 'daysUntil', prefer: 'min' }).sort(
        (a, b) => (a.daysUntil ?? 0) - (b.daysUntil ?? 0)
      ),
    [plansSummary?.due_items]
  )
  const overdueItemsMerged = useMemo(
    () =>
      mergeAlertItems(plansSummary?.overdue_items, { daysKey: 'daysOverdue', prefer: 'max' }).sort(
        (a, b) => (b.daysOverdue ?? 0) - (a.daysOverdue ?? 0)
      ),
    [plansSummary?.overdue_items]
  )

  const buildingCards = BUILDING_CARD_DEFS.map((def) => ({
    ...def,
    value: buildingCardValue(buildingsKpi, def.key),
  }))

  const planCards = [...PLAN_PRIORITY_CARD_DEFS, ...PLAN_STATUS_CARD_DEFS].map((def) => ({
    ...def,
    value:
      def.key === 'due'
        ? (plansSummary?.due_count ?? dueItemsMerged.length)
        : def.key === 'overdue'
          ? (plansSummary?.overdue_count ?? overdueItemsMerged.length)
          : planCardValue(plansSummary, planStatusKpi, def.key),
  }))

  const monthChartItems = buildMonthChartItems(plansSummary?.by_month, month)
  const statusChartItems = buildPlanStatusChartItems(planStatusKpi)
  const monthLabel = month ? `Tháng ${month}` : 'Cả năm'
  const chartMode = month ? 'status' : 'month'

  const bothPanels = canViewBuildings && canViewPlans
  const panelsClass = [
    'construction-overview-panels',
    'mo-overview-panels',
    bothPanels ? 'is-mo-priority' : '',
    !bothPanels && (canViewBuildings || canViewPlans) ? 'is-single' : '',
    isMobile ? 'is-mobile' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={`construction-overview-page mo-overview-page fade-in${isMobile ? ' is-mobile' : ''}`}>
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

      {loadError && !loading && (
        <Alert
          type="warning"
          showIcon
          message="Không tải được đầy đủ số liệu tổng quan. Các chỉ số đang hiển thị có thể chưa đúng."
          action={
            <Button size="small" onClick={refresh}>
              Thử lại
            </Button>
          }
          style={{ marginBottom: 12 }}
        />
      )}

      {!canViewBuildings && !canViewPlans && (
        <Card size="small">
          <Text type="secondary">
            Bạn chưa có quyền xem Công trình bảo trì hoặc Kế hoạch bảo trì.
          </Text>
        </Card>
      )}

      <div className={panelsClass}>
        {canViewBuildings && (
          <OverviewPanel
            title="Công trình bảo trì"
            icon={HomeOutlined}
            cards={buildingCards}
            loading={loading}
            onOpenList={goBuildings}
            onCardClick={goBuildings}
            statsCols={5}
            isMobile={isMobile}
            compact
            compactCards
            className="mo-buildings-panel"
          />
        )}

        {canViewPlans && (
          <OverviewPanel
            title="Kế hoạch bảo trì"
            icon={SettingOutlined}
            cards={planCards}
            chartItems={statusChartItems}
            monthChartItems={monthChartItems}
            chartMode={chartMode}
            chartTitle={
              chartMode === 'month'
                ? `Số công trình bảo trì theo tháng — ${year}`
                : `Trạng thái công trình — ${monthLabel}/${year}`
            }
            centerLabel="Công trình"
            centerValue={planStatusKpi?.total_batches ?? 0}
            loading={loading}
            onOpenList={() => goPlans({ tab: 'plan' })}
            onCardClick={(card) =>
              goPlans({ tab: card.tab || 'plan', trang_thai: card.trang_thai || null })
            }
            onMonthClick={(m) => setMonth(m)}
            statsCols={6}
            isMobile={isMobile}
            className="mo-plans-panel"
            header={
              <AlertLists
                dueItems={dueItemsMerged}
                overdueItems={overdueItemsMerged}
                onViewDue={() => goPlans({ tab: 'due' })}
                onViewOverdue={() => goPlans({ tab: 'overdue' })}
                isMobile={isMobile}
              />
            }
          />
        )}
      </div>
    </div>
  )
}

export default MaintenanceOverviewPage
