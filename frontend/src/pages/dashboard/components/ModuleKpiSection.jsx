import { Card, Button, Space } from 'antd'
import {
  ProjectOutlined,
  ToolOutlined,
  TeamOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  CalendarOutlined,
  EnvironmentOutlined,
  FileExclamationOutlined,
  StopOutlined,
  HomeOutlined,
  RightOutlined,
} from '@ant-design/icons'
import { useNavigate } from 'react-router-dom'
import OverviewStatCard from '../../constructionOverview/components/OverviewStatCard'
import '../../constructionOverview/constructionOverview.css'
import { NODE_TYPE_COLOR, TONE } from '../../../theme'

const ModuleKpiSection = ({ moduleKpis, kpiLoading }) => {
  const navigate = useNavigate()
  const construction = moduleKpis?.construction || {}
  const maintenance = moduleKpis?.maintenance || {}
  const hr = moduleKpis?.hr || {}

  const panels = [
    {
      key: 'construction',
      title: 'Quản lý công trình',
      overviewPath: '/construction-mgmt/overview',
      loading: kpiLoading?.construction,
      cols: 4,
      cards: [
        {
          key: 'project_in_progress',
          title: 'Dự án · Đang thực hiện',
          value: construction.projectInProgress ?? 0,
          color: TONE.info.color,
          icon: ProjectOutlined,
          onClick: () => navigate('/projects?status=in_progress'),
        },
        {
          key: 'project_planning',
          title: 'Dự án · Lên kế hoạch',
          value: construction.projectPlanning ?? 0,
          color: TONE.neutral.color,
          icon: ProjectOutlined,
          onClick: () => navigate('/projects?status=planning'),
        },
        {
          key: 'work_in_progress',
          title: 'Hạng mục nhỏ · Đang làm',
          value: construction.workInProgress ?? 0,
          color: TONE.info.color,
          icon: ToolOutlined,
          onClick: () => navigate('/assignments/construction?status=in_progress'),
        },
        {
          key: 'work_pending',
          title: 'Hạng mục nhỏ · Chờ thực hiện',
          value: construction.workPending ?? 0,
          color: TONE.warning.color,
          icon: ToolOutlined,
          onClick: () => navigate('/assignments/construction?status=pending'),
        },
      ],
    },
    {
      key: 'maintenance',
      title: 'Quản lý bảo trì',
      overviewPath: '/maintenance/overview',
      loading: kpiLoading?.maintenance,
      cols: 3,
      cards: [
        {
          key: 'due',
          title: 'Tới hạn',
          value: maintenance.due ?? 0,
          color: TONE.warning.color,
          icon: ClockCircleOutlined,
          onClick: () => navigate('/maintenance?tab=due'),
        },
        {
          key: 'overdue',
          title: 'Quá hạn',
          value: maintenance.overdue ?? 0,
          color: TONE.danger.color,
          icon: ExclamationCircleOutlined,
          onClick: () => navigate('/maintenance?tab=overdue'),
        },
        {
          key: 'in_progress',
          title: 'Đang làm',
          value: maintenance.inProgress ?? 0,
          color: TONE.info.color,
          icon: ClockCircleOutlined,
          onClick: () => navigate('/maintenance?tab=plan&trang_thai=in_progress&all_dots=1'),
        },
        {
          key: 'expired_hd',
          title: 'Hết hạn HĐ',
          value: maintenance.expiredHd ?? 0,
          color: TONE.danger.color,
          icon: FileExclamationOutlined,
          onClick: () => navigate('/maintenance/projects?tab=buildings&hd_status=expired'),
        },
        {
          key: 'inactive',
          title: 'Ngưng',
          value: maintenance.inactive ?? 0,
          color: TONE.neutral.color,
          icon: StopOutlined,
          onClick: () => navigate('/maintenance/projects?tab=buildings&hd_status=inactive'),
        },
        {
          key: 'buildings',
          title: 'Công trình',
          value: maintenance.buildings ?? 0,
          color: NODE_TYPE_COLOR.building,
          icon: HomeOutlined,
          onClick: () => navigate('/buildings/list'),
        },
      ],
    },
    {
      key: 'hr',
      title: 'Quản lý nhân sự',
      overviewPath: '/hr/overview',
      loading: kpiLoading?.hr,
      cols: 4,
      cards: [
        {
          key: 'leave_morning',
          title: 'Nghỉ phép (S)',
          value: hr.leaveMorning ?? 0,
          color: TONE.warning.color,
          icon: CalendarOutlined,
          onClick: () => navigate('/hr/attendance'),
        },
        {
          key: 'leave_afternoon',
          title: 'Nghỉ phép (C)',
          value: hr.leaveAfternoon ?? 0,
          color: TONE.warning.color,
          icon: CalendarOutlined,
          onClick: () => navigate('/hr/attendance'),
        },
        {
          key: 'leave',
          title: 'Nghỉ phép',
          value: hr.leave ?? 0,
          color: TONE.warning.color,
          icon: CalendarOutlined,
          onClick: () => navigate('/hr/attendance'),
        },
        {
          key: 'on_site',
          title: 'KT ngoài công trình',
          value: hr.onSite ?? 0,
          color: TONE.info.color,
          icon: EnvironmentOutlined,
          onClick: () => navigate('/hr/overview'),
        },
      ],
    },
  ]

  const panelIcons = {
    construction: <ProjectOutlined style={{ color: 'var(--app-primary)' }} />,
    maintenance: <ToolOutlined style={{ color: 'var(--app-primary)' }} />,
    hr: <TeamOutlined style={{ color: 'var(--app-primary)' }} />,
  }

  return (
    <div className="dashboard-module-panels">
      {panels.map((panel) => (
        <Card
          key={panel.key}
          className="dashboard-module-panel fade-in"
          title={
            <Space size={6}>
              {panelIcons[panel.key]}
              <span>{panel.title}</span>
            </Space>
          }
          extra={
            <Button type="link" size="small" onClick={() => navigate(panel.overviewPath)}>
              Tổng quan <RightOutlined />
            </Button>
          }
        >
          <div className={`construction-overview-stats is-row-${panel.cols}`}>
            {panel.cards.map((card) => (
              <OverviewStatCard
                key={card.key}
                title={card.title}
                value={card.value}
                color={card.color}
                icon={card.icon}
                compact
                loading={panel.loading}
                onClick={card.onClick}
              />
            ))}
          </div>
        </Card>
      ))}
    </div>
  )
}

export default ModuleKpiSection
