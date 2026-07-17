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
import StatusDonutChart from './components/StatusDonutChart'
import StatusBarChart from './components/StatusBarChart'
import OverviewStatCard from './components/OverviewStatCard'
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
    status: 'completed',
    valueKey: 'converted_to_warranty',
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
  chartItems,
  centerLabel,
  centerValue,
  loading,
  onOpenList,
  onCardClick,
  extraStat,
  statsCols,
}) {
  return (
    <Card
      size="small"
      className="construction-overview-section glass"
      title={
        <Space size={6}>
          <Icon />
          <span>{title}</span>
        </Space>
      }
      extra={
        <Button type="link" size="small" onClick={onOpenList} icon={<ArrowRightOutlined />}>
          Danh sách
        </Button>
      }
    >
      <Spin spinning={loading}>
        <div className="construction-overview-panel-body">
          <div
            className={`construction-overview-stats${statsCols ? ` is-row-${statsCols}` : ''}`}
          >
            {cards.map((card) => (
              <OverviewStatCard
                key={card.key}
                title={card.title}
                value={card.value}
                color={card.color}
                icon={card.icon}
                onClick={() => onCardClick(card.status)}
              />
            ))}
            {extraStat}
          </div>
          <div className="construction-overview-charts">
            <div className="construction-overview-chart-box is-combined">
              <StatusDonutChart
                items={chartItems}
                size={200}
                thickness={22}
                centerLabel={centerLabel}
                centerValue={centerValue}
                fillHeight
              />
              <StatusBarChart items={chartItems} fillHeight />
            </div>
          </div>
        </div>
      </Spin>
    </Card>
  )
}

const ConstructionOverviewPage = () => {
  const navigate = useNavigate()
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

  const goConstruction = (status) => {
    const params = new URLSearchParams()
    if (year) params.set('operating_year', String(year))
    if (month) params.set('month', String(month))
    if (status) params.set('status', status)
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
    <div className="construction-overview-page fade-in">
      <div className="construction-overview-toolbar">
        <Text strong className="construction-overview-title">
          Tổng quan công trình
        </Text>
        <Space size={8}>
          <Select
            size="small"
            value={year}
            onChange={setYear}
            options={yearOptions}
            style={{ width: 100 }}
            placeholder="Năm"
          />
          <Select
            size="small"
            value={month ?? undefined}
            onChange={(v) => setMonth(v ?? null)}
            options={monthOptions}
            style={{ width: 130 }}
            placeholder="Tất cả tháng"
            allowClear
          />
          <Button size="small" icon={<SyncOutlined />} onClick={refresh} loading={loading}>
            Làm mới
          </Button>
        </Space>
      </div>

      {!canViewProjects && !canViewConstruction && (
        <Card size="small">
          <Text type="secondary">Bạn chưa có quyền xem Dự án hoặc Hạng mục nhỏ.</Text>
        </Card>
      )}

      <div className={`construction-overview-panels${bothPanels ? ' is-stacked' : ''}`}>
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
            onCardClick={goProjects}
            statsCols={7}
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
            onOpenList={() => goConstruction(null)}
            onCardClick={goConstruction}
            statsCols={6}
          />
        )}
      </div>
    </div>
  )
}

export default ConstructionOverviewPage
