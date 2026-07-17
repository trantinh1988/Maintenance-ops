import { Card, Col, Row, Select, Space, Spin, Typography, Button } from 'antd'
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

const { Title, Text } = Typography

const PROJECT_CARD_DEFS = [
  { key: 'all', title: 'Tổng dự án', color: '#1677ff', icon: ProjectOutlined, status: null },
  { key: 'planning', title: 'Lập kế hoạch', color: '#722ed1', icon: FundProjectionScreenOutlined, status: 'planning' },
  { key: 'in_progress', title: 'Đang thực hiện', color: '#1677ff', icon: SyncOutlined, status: 'in_progress' },
  { key: 'pending_acceptance', title: 'Chờ nghiệm thu', color: '#faad14', icon: ClockCircleOutlined, status: 'pending_acceptance' },
  { key: 'accepted', title: 'Đã nghiệm thu', color: '#52c41a', icon: CheckCircleOutlined, status: 'accepted' },
  { key: 'closed', title: 'Đã đóng', color: '#8c8c8c', icon: CloseCircleOutlined, status: 'closed' },
]

const CONSTRUCTION_CARD_DEFS = [
  { key: 'all', title: 'Tổng hạng mục', color: '#1677ff', icon: ApartmentOutlined, status: null },
  ...CONSTRUCTION_STATUS_STATS.map((s) => ({
    key: s.key,
    title: s.label,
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
]

const PROJECT_CHART_COLORS = Object.fromEntries(
  PROJECT_STATUS_OPTIONS.map((o) => {
    const map = {
      planning: '#722ed1',
      in_progress: '#1677ff',
      pending_acceptance: '#faad14',
      accepted: '#52c41a',
      closed: '#8c8c8c',
      cancelled: '#ff4d4f',
    }
    return [o.value, map[o.value] || '#bfbfbf']
  })
)

function buildProjectChartItems(kpi) {
  return PROJECT_STATUS_OPTIONS.map((o) => ({
    key: o.value,
    label: o.label,
    value: kpi?.by_status?.[o.value] ?? 0,
    color: PROJECT_CHART_COLORS[o.value],
  }))
}

function buildConstructionChartItems(kpi) {
  return CONSTRUCTION_STATUS_STATS.map((s) => ({
    key: s.key,
    label: s.label,
    value: kpi?.by_status?.[s.key] ?? 0,
    color: s.color,
  }))
}

const ConstructionOverviewPage = () => {
  const navigate = useNavigate()
  const {
    year,
    setYear,
    yearOptions,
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
    if (status) params.set('status', status)
    const qs = params.toString()
    navigate(qs ? `/projects?${qs}` : '/projects')
  }

  const goConstruction = (status) => {
    const params = new URLSearchParams()
    if (year) params.set('operating_year', String(year))
    if (status) params.set('status', status)
    const qs = params.toString()
    navigate(qs ? `/assignments/construction?${qs}` : '/assignments/construction')
  }

  const projectCards = PROJECT_CARD_DEFS.map((def) => ({
    ...def,
    value:
      def.key === 'all'
        ? (projectKpi?.total_projects ?? 0)
        : (projectKpi?.by_status?.[def.key] ?? 0),
  }))

  const constructionCards = CONSTRUCTION_CARD_DEFS.map((def) => ({
    ...def,
    value:
      def.key === 'all'
        ? (constructionKpi?.total ?? 0)
        : (constructionKpi?.by_status?.[def.key] ?? 0),
  }))

  return (
    <div className="construction-overview-page fade-in">
      <div className="construction-overview-toolbar">
        <div>
          <Title level={4} style={{ margin: 0 }}>
            Tổng quan công trình
          </Title>
          <Text type="secondary">
            Theo dõi nhanh trạng thái Dự án và Hạng mục nhỏ theo năm
          </Text>
        </div>
        <Space wrap>
          <Select
            value={year}
            onChange={setYear}
            options={yearOptions}
            style={{ width: 120 }}
            placeholder="Năm"
          />
          <Button icon={<SyncOutlined />} onClick={refresh} loading={loading}>
            Làm mới
          </Button>
        </Space>
      </div>

      {!canViewProjects && !canViewConstruction && (
        <Card>
          <Text type="secondary">Bạn chưa có quyền xem Dự án hoặc Hạng mục nhỏ.</Text>
        </Card>
      )}

      {canViewProjects && (
        <Card
          className="construction-overview-section glass"
          title={
            <Space>
              <ProjectOutlined />
              <span>Dự án</span>
            </Space>
          }
          extra={
            <Button type="link" onClick={() => goProjects(null)} icon={<ArrowRightOutlined />}>
              Xem danh sách
            </Button>
          }
        >
          <Spin spinning={loading}>
            <Row gutter={[12, 12]} className="construction-overview-stats">
              {projectCards.map((card) => (
                <Col key={card.key} xs={12} sm={8} md={6} lg={4}>
                  <OverviewStatCard
                    title={card.title}
                    value={card.value}
                    color={card.color}
                    icon={card.icon}
                    onClick={() => goProjects(card.status)}
                  />
                </Col>
              ))}
              {typeof projectKpi?.behind_schedule_count === 'number' && (
                <Col xs={12} sm={8} md={6} lg={4}>
                  <OverviewStatCard
                    title="Chậm tiến độ"
                    value={projectKpi.behind_schedule_count}
                    color="#ff4d4f"
                    icon={ClockCircleOutlined}
                    onClick={() => goProjects('in_progress')}
                  />
                </Col>
              )}
            </Row>

            <Row gutter={[16, 16]} className="construction-overview-charts">
              <Col xs={24} md={10}>
                <div className="construction-overview-chart-box">
                  <div className="construction-overview-chart-title">Phân bố trạng thái</div>
                  <StatusDonutChart
                    items={buildProjectChartItems(projectKpi)}
                    centerLabel="Dự án"
                    centerValue={projectKpi?.total_projects ?? 0}
                  />
                </div>
              </Col>
              <Col xs={24} md={14}>
                <div className="construction-overview-chart-box">
                  <div className="construction-overview-chart-title">So sánh theo trạng thái</div>
                  <StatusBarChart items={buildProjectChartItems(projectKpi)} />
                </div>
              </Col>
            </Row>
          </Spin>
        </Card>
      )}

      {canViewConstruction && (
        <Card
          className="construction-overview-section glass"
          title={
            <Space>
              <ApartmentOutlined />
              <span>Hạng mục nhỏ</span>
            </Space>
          }
          extra={
            <Button type="link" onClick={() => goConstruction(null)} icon={<ArrowRightOutlined />}>
              Xem danh sách
            </Button>
          }
        >
          <Spin spinning={loading}>
            <Row gutter={[12, 12]} className="construction-overview-stats">
              {constructionCards.map((card) => (
                <Col key={card.key} xs={12} sm={8} md={6} lg={4}>
                  <OverviewStatCard
                    title={card.title}
                    value={card.value}
                    color={card.color}
                    icon={card.icon}
                    onClick={() => goConstruction(card.status)}
                  />
                </Col>
              ))}
              <Col xs={12} sm={8} md={6} lg={4}>
                <OverviewStatCard
                  title="Đã chuyển BH"
                  value={constructionKpi?.converted_to_warranty ?? 0}
                  color="#13c2c2"
                  icon={SafetyCertificateOutlined}
                  onClick={() => goConstruction('completed')}
                />
              </Col>
            </Row>

            <Row gutter={[16, 16]} className="construction-overview-charts">
              <Col xs={24} md={10}>
                <div className="construction-overview-chart-box">
                  <div className="construction-overview-chart-title">Phân bố trạng thái</div>
                  <StatusDonutChart
                    items={buildConstructionChartItems(constructionKpi)}
                    centerLabel="Hạng mục"
                    centerValue={constructionKpi?.total ?? 0}
                  />
                </div>
              </Col>
              <Col xs={24} md={14}>
                <div className="construction-overview-chart-box">
                  <div className="construction-overview-chart-title">So sánh theo trạng thái</div>
                  <StatusBarChart items={buildConstructionChartItems(constructionKpi)} />
                </div>
              </Col>
            </Row>
          </Spin>
        </Card>
      )}
    </div>
  )
}

export default ConstructionOverviewPage
