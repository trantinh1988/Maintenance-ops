import { Card, Select, Space, Spin, Typography, Button } from 'antd'
import {
  ProjectOutlined,
  ApartmentOutlined,
  SyncOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  FundProjectionScreenOutlined,
  ArrowRightOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import { PROJECT_STATUS_OPTIONS } from '../projects/constants'
import { CONSTRUCTION_STATUS_STATS } from '../../utils/constructionWorkDisplayUtils'
import { useIsMobile } from '../../hooks/useIsMobile'
import StatusDonutChart from './components/StatusDonutChart'
import StatusBarChart from './components/StatusBarChart'
import OverviewStatCard from './components/OverviewStatCard'
import {
  ConstructionAttentionLists,
  ProjectAttentionLists,
} from './components/AttentionLists'
import { useConstructionOverview } from './hooks/useConstructionOverview'
import './constructionOverview.css'

const { Text } = Typography

const PROJECT_CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: '#1677ff', icon: ProjectOutlined, status: null },
  { key: 'planning', title: 'Kế hoạch', color: '#722ed1', icon: FundProjectionScreenOutlined, status: 'planning' },
  { key: 'in_progress', title: 'Đang làm', color: '#1677ff', icon: SyncOutlined, status: 'in_progress' },
  { key: 'pending_acceptance', title: 'Chờ NT', color: '#faad14', icon: ClockCircleOutlined, status: 'pending_acceptance' },
  { key: 'accepted', title: 'Đã NT', color: '#52c41a', icon: CheckCircleOutlined, status: 'accepted' },
  { key: 'closed', title: 'Đã đóng', color: '#8c8c8c', icon: CloseCircleOutlined, status: 'closed' },
]

const CONSTRUCTION_CARD_DEFS = [
  { key: 'all', title: 'Tổng', color: '#1677ff', icon: ApartmentOutlined, status: null },
  ...CONSTRUCTION_STATUS_STATS.map((s) => ({
    key: s.key,
    title:
      s.key === 'pending'
        ? 'Chưa bắt đầu'
        : s.key === 'in_progress'
          ? 'Đang làm'
          : s.key === 'completed'
            ? 'Hoàn thành'
            : 'Đã hủy',
    color: s.color,
    icon:
      s.key === 'pending'
        ? ClockCircleOutlined
        : s.key === 'in_progress'
          ? SyncOutlined
          : s.key === 'completed'
            ? CheckCircleOutlined
            : CloseCircleOutlined,
    status: s.key,
  })),
  {
    key: 'converted_to_warranty',
    title: 'Chuyển BH',
    color: '#13c2c2',
    icon: SafetyCertificateOutlined,
    status: null,
    valueKey: 'converted_to_warranty',
    filter: 'converted_to_warranty',
  },
]

const PROJECT_CHART_COLORS = {
  planning: '#722ed1',
  in_progress: '#1677ff',
  pending_acceptance: '#faad14',
  accepted: '#52c41a',
  closed: '#8c8c8c',
  behind_schedule: '#ff4d4f',
}

function buildProjectChartItems(kpi) {
  return PROJECT_STATUS_OPTIONS.filter((o) => o.value !== 'cancelled').map((o) => ({
    key: o.value,
    label: o.label,
    value: kpi?.by_status?.[o.value] ?? 0,
    color: PROJECT_CHART_COLORS[o.value] || '#bfbfbf',
  })).concat({
    key: 'behind_schedule',
    label: 'Chậm tiến độ',
    value: kpi?.behind_schedule_count ?? 0,
    color: PROJECT_CHART_COLORS.behind_schedule,
  })
}

function buildConstructionChartItems(kpi) {
  return CONSTRUCTION_STATUS_STATS.map((s) => ({
    key: s.key,
    label: s.label,
    value: kpi?.by_status?.[s.key] ?? 0,
    color: s.color,
  }))
}

function OverviewPanel({
  title,
  icon: Icon,
  cards,
  opsCards,
  chartItems,
  centerLabel,
  centerValue,
  loading,
  onOpenList,
  onCardClick,
  attention,
  statsCols,
  opsCols,
  isMobile = false,
}) {
  return (
    <Card
      size="small"
      className={`construction-overview-section glass is-scrollable${isMobile ? ' is-mobile' : ''}`}
      title={
        <Space size={6}>
          <Icon />
          <span>{title}</span>
        </Space>
      }
      extra={
        <Button type="link" size="small" onClick={onOpenList} icon={<ArrowRightOutlined />}>
          {isMobile ? 'Xem' : 'Danh sách'}
        </Button>
      }
    >
      <Spin spinning={loading}>
        <div className="construction-overview-panel-body is-scrollable">
          <div
            className={`construction-overview-stats${statsCols ? ` is-row-${statsCols}` : ''}${isMobile ? ' is-mobile' : ''}`}
          >
            {cards.map((card) => (
              <OverviewStatCard
                key={card.key}
                title={card.title}
                value={card.value}
                color={card.color}
                icon={card.icon}
                compact={isMobile}
                onClick={() => onCardClick?.(card)}
              />
            ))}
          </div>

          {opsCards?.length > 0 && (
            <div
              className={`construction-overview-stats is-ops${opsCols ? ` is-row-${opsCols}` : ''}${isMobile ? ' is-mobile' : ''}`}
            >
              {opsCards.map((card) => (
                <OverviewStatCard
                  key={card.key}
                  title={card.title}
                  value={card.value}
                  color={card.color}
                  icon={card.icon}
                  compact
                  onClick={card.onClick}
                />
              ))}
            </div>
          )}

          <div className="construction-overview-charts is-fixed">
            <div className={`construction-overview-chart-box is-combined${isMobile ? ' is-mobile' : ''}`}>
              <StatusDonutChart
                items={chartItems}
                size={isMobile ? 120 : 160}
                thickness={isMobile ? 14 : 18}
                centerLabel={centerLabel}
                centerValue={centerValue}
                fillHeight={false}
                stackedLegend={isMobile}
              />
              <StatusBarChart items={chartItems} fillHeight={false} />
            </div>
          </div>

          {attention}
        </div>
      </Spin>
    </Card>
  )
}

const ConstructionOverviewPage = () => {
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
    projectKpi,
    constructionKpi,
    canViewProjects,
    canViewConstruction,
    refresh,
  } = useConstructionOverview()

  const goProjects = (status) => {
    const params = new URLSearchParams()
    if (year) params.set('year', String(year))
    if (month) params.set('month', String(month))
    if (status === 'behind_schedule') {
      params.set('behind_schedule', 'true')
    } else if (status) {
      params.set('status', status)
    }
    const qs = params.toString()
    navigate(qs ? `/projects?${qs}` : '/projects')
  }

  const goProjectDetail = (projectId) => {
    if (!projectId) return
    navigate(`/projects/${projectId}`)
  }

  const goConstruction = ({ status = null, id = null, convertedToWarranty = false } = {}) => {
    const params = new URLSearchParams()
    if (year) params.set('operating_year', String(year))
    if (month) params.set('month', String(month))
    if (convertedToWarranty) {
      params.set('converted_to_warranty', 'true')
    } else if (status) {
      params.set('status', status)
    }
    if (id) params.set('id', String(id))
    const qs = params.toString()
    navigate(qs ? `/assignments/construction?${qs}` : '/assignments/construction')
  }

  const projectCards = [
    ...PROJECT_CARD_DEFS.map((def) => ({
      ...def,
      value:
        def.key === 'all'
          ? (projectKpi?.total_projects ?? 0)
          : (projectKpi?.by_status?.[def.key] ?? 0),
    })),
    {
      key: 'behind_schedule',
      title: 'Chậm TĐ',
      color: '#ff4d4f',
      icon: ClockCircleOutlined,
      status: 'behind_schedule',
      value: projectKpi?.behind_schedule_count ?? 0,
    },
  ]

  const constructionCards = CONSTRUCTION_CARD_DEFS.map((def) => ({
    ...def,
    value:
      def.valueKey === 'converted_to_warranty'
        ? (constructionKpi?.converted_to_warranty ?? 0)
        : def.key === 'all'
          ? (constructionKpi?.total ?? 0)
          : (constructionKpi?.by_status?.[def.key] ?? 0),
  }))

  const bothPanels = canViewProjects && canViewConstruction

  return (
    <div className={`construction-overview-page fade-in is-scrollable${isMobile ? ' is-mobile' : ''}`}>
      <div className={`construction-overview-toolbar${isMobile ? ' is-mobile' : ''}`}>
        <Text strong className="construction-overview-title">
          Tổng quan công trình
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

      {!canViewProjects && !canViewConstruction && (
        <Card size="small">
          <Text type="secondary">Bạn chưa có quyền xem Dự án hoặc Hạng mục nhỏ.</Text>
        </Card>
      )}

      <div className={`construction-overview-panels is-scrollable${bothPanels ? ' is-stacked' : ''}${isMobile ? ' is-mobile' : ''}`}>
        {canViewProjects && (
          <OverviewPanel
            title="Dự án"
            icon={ProjectOutlined}
            cards={projectCards}
            chartItems={buildProjectChartItems(projectKpi)}
            centerLabel="Dự án"
            centerValue={projectKpi?.total_projects ?? 0}
            loading={loading}
            onOpenList={() => goProjects(null)}
            onCardClick={(card) => goProjects(card.status)}
            statsCols={7}
            isMobile={isMobile}
            attention={(
              <ProjectAttentionLists
                attention={projectKpi?.attention}
                isMobile={isMobile}
                onViewBehind={() => goProjects('behind_schedule')}
                onViewEndingSoon={() => goProjects('in_progress')}
                onViewOverdueTasks={() => goProjects('behind_schedule')}
                onProjectClick={(item) => goProjectDetail(item.id)}
                onOverdueTaskClick={(item) => goProjectDetail(item.project_id)}
              />
            )}
          />
        )}

        {canViewConstruction && (
          <OverviewPanel
            title="Hạng mục nhỏ"
            icon={ApartmentOutlined}
            cards={constructionCards}
            chartItems={buildConstructionChartItems(constructionKpi)}
            centerLabel="Hạng mục"
            centerValue={constructionKpi?.total ?? 0}
            loading={loading}
            onOpenList={() => goConstruction()}
            onCardClick={(card) => {
              if (card.filter === 'converted_to_warranty' || card.key === 'converted_to_warranty') {
                goConstruction({ convertedToWarranty: true })
                return
              }
              goConstruction({ status: card.status })
            }}
            statsCols={6}
            isMobile={isMobile}
            attention={(
              <ConstructionAttentionLists
                attention={constructionKpi?.attention}
                isMobile={isMobile}
                onViewOverdue={() => goConstruction({ status: 'in_progress' })}
                onViewEndingSoon={() => goConstruction({ status: 'in_progress' })}
                onViewNoEnd={() => goConstruction({ status: 'in_progress' })}
                onItemClick={(item) => goConstruction({ status: item.status, id: item.id })}
              />
            )}
          />
        )}
      </div>
    </div>
  )
}

export default ConstructionOverviewPage
