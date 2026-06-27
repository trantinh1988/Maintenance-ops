import { useMemo } from 'react'
import { Alert, Button, Card, Col, Progress, Row, Spin, Tag } from 'antd'
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  FundProjectionScreenOutlined,
  LineChartOutlined,
  ProjectOutlined,
  TableOutlined,
  WarningOutlined,
  ApartmentOutlined,
  FlagOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  PROJECT_STATUS_OPTIONS,
  SCHEDULE_MODE_OPTIONS,
  SCHEDULE_STATUS_OPTIONS,
  ITEM_STATUS_OPTIONS,
  getOptionLabel,
  getOptionColor,
} from './constants'
import { flattenAllRows } from './workspace/buildWbsTree'
import EarnedValueKpi from './EarnedValueKpi'
import ResourceUtilizationPanel from './ResourceUtilizationPanel'

const formatSpi = (spi) => (spi != null && spi !== '' ? spi : '—')

const varianceColor = (v) => {
  if (v == null) return '#000000'
  if (v < 0) return '#cf1322'
  if (v > 0) return '#389e0d'
  return '#000000'
}

const daysRemainingColor = (days) => {
  if (days == null) return '#000000'
  if (days < 0) return '#cf1322'
  if (days <= 7) return '#fa8c16'
  return '#000000'
}

const roleLabel = (access) => {
  if (access?.role === 'admin') return 'Quản trị hệ thống'
  if (access?.role === 'manager') return 'Quản lý dự án'
  if (access?.role === 'member') return 'Thành viên thực hiện'
  if (access?.role === 'observer') return 'Người quan sát'
  return 'Chưa được phân công'
}

const phaseMetrics = (phase) => {
  const actual = phase.progress_percent ?? 0
  const planned = phase.planned_progress ?? 0
  const variance = actual - planned
  const spi = planned > 0 ? Math.round((actual / planned) * 100) / 100 : null
  return { actual, planned, variance, spi }
}

const StatCard = ({ title, value, icon: Icon, color, suffix, loading: cardLoading, sub }) => (
  <Card
    className="project-overview-stat-card"
    style={{
      background: `linear-gradient(135deg, ${color}15 0%, #fff 100%)`,
      borderTop: `4px solid ${color}`,
      borderRadius: 12,
      boxShadow: '0 2px 8px rgba(0,0,0,0.06)',
      height: '100%',
    }}
    bodyStyle={{ padding: '14px 16px' }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="project-overview-stat-title">{title}</div>
        <div className="project-overview-stat-value" style={{ color }}>
          {cardLoading ? (
            <Spin size="small" />
          ) : (
            <>
              {value}
              {suffix && <span className="project-overview-stat-suffix">{suffix}</span>}
            </>
          )}
        </div>
        {sub && <div className="project-overview-stat-sub">{sub}</div>}
      </div>
      {Icon && (
        <div className="project-overview-stat-icon" style={{ background: color }}>
          <Icon />
        </div>
      )}
    </div>
  </Card>
)

const ProjectOverviewTab = ({
  project,
  stats,
  phases = [],
  loading = false,
  access,
  projectId,
  workloadByUser = [],
  wbsTree = [],
  onGoWorkspace,
}) => {
  const criticalCount = useMemo(() => {
    if (!wbsTree?.length) return 0
    return flattenAllRows(wbsTree).filter((n) => n.isCritical).length
  }, [wbsTree])

  const completionRate = useMemo(() => {
    const total = stats?.tasks_total ?? 0
    const done = stats?.tasks_completed ?? 0
    if (!total) return 0
    return Math.round((done / total) * 100)
  }, [stats?.tasks_total, stats?.tasks_completed])

  const progressColor =
    (stats?.overall_progress ?? 0) >= 70
      ? '#52c41a'
      : (stats?.overall_progress ?? 0) >= 40
        ? '#1890ff'
        : '#fa8c16'

  const scheduleStatus = stats?.schedule_status || 'on_track'

  return (
    <div className="project-overview-compact">
      {access?.isObserver && (
        <Alert
          type="info"
          showIcon
          message={`Chế độ xem — ${roleLabel(access)}`}
          description="Bạn chỉ xem được dữ liệu; chỉnh sửa WBS/Gantt cần quyền quản lý hoặc được giao công việc."
          style={{ marginBottom: 12, color: '#000000' }}
        />
      )}

      <div className="project-overview-toolbar">
        <span className="project-overview-section-title" style={{ margin: 0, border: 'none', padding: 0 }}>
          Chỉ số dự án
        </span>
        {onGoWorkspace && (
          <Button size="small" icon={<TableOutlined />} onClick={onGoWorkspace}>
            Mở Workspace
          </Button>
        )}
      </div>

      <Row gutter={[12, 12]} className="project-overview-stat-row">
        <Col xs={12} sm={8} md={6} lg={4}>
          <StatCard
            title="Tiến độ TH"
            value={stats?.overall_progress ?? 0}
            suffix="%"
            icon={FundProjectionScreenOutlined}
            color={progressColor}
            loading={loading}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={4}>
          <StatCard
            title="Kế hoạch (KH)"
            value={stats?.planned_progress ?? 0}
            suffix="%"
            icon={ClockCircleOutlined}
            color="#8c8c8c"
            loading={loading}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={4}>
          <StatCard
            title="Lệch"
            value={
              stats?.variance_percent != null
                ? stats.variance_percent > 0
                  ? `+${stats.variance_percent}`
                  : stats.variance_percent
                : 0
            }
            suffix="%"
            icon={LineChartOutlined}
            color={varianceColor(stats?.variance_percent)}
            loading={loading}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={4}>
          <StatCard
            title="SPI"
            value={formatSpi(stats?.spi)}
            icon={LineChartOutlined}
            color={stats?.spi != null && stats.spi < 1 ? '#cf1322' : '#389e0d'}
            loading={loading}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={4}>
          <StatCard
            title="HT task"
            value={completionRate}
            suffix="%"
            icon={CheckCircleOutlined}
            color="#722ed1"
            sub={`${stats?.tasks_completed ?? 0}/${stats?.tasks_total ?? 0} CV`}
            loading={loading}
          />
        </Col>
        <Col xs={12} sm={8} md={6} lg={4}>
          <StatCard
            title="Task trễ"
            value={stats?.tasks_overdue ?? 0}
            icon={WarningOutlined}
            color="#cf1322"
            loading={loading}
          />
        </Col>
      </Row>

      <div className="project-overview-progress-wrap">
        <div className="project-overview-progress-labels">
          <span>Tiến độ tổng hợp</span>
          <Tag color={getOptionColor(SCHEDULE_STATUS_OPTIONS, scheduleStatus)}>
            {getOptionLabel(SCHEDULE_STATUS_OPTIONS, scheduleStatus)}
          </Tag>
        </div>
        <Progress
          percent={stats?.overall_progress ?? 0}
          strokeColor={progressColor}
          format={(p) => `${p}%`}
        />
        <div className="project-overview-progress-hint">
          Kế hoạch (KH): {stats?.planned_progress ?? 0}% · Lệch:{' '}
          <span style={{ color: varianceColor(stats?.variance_percent) }}>
            {stats?.variance_percent != null
              ? stats.variance_percent > 0
                ? `+${stats.variance_percent}`
                : stats.variance_percent
              : 0}
            %
          </span>
        </div>
      </div>

      <Row gutter={[12, 12]} style={{ marginTop: 12 }}>
        <Col xs={12} sm={8} md={6}>
          <StatCard
            title="Giai đoạn"
            value={`${stats?.phases_completed ?? 0}/${stats?.phases_total ?? 0}`}
            icon={ApartmentOutlined}
            color="#1677ff"
            loading={loading}
          />
        </Col>
        <Col xs={12} sm={8} md={6}>
          <StatCard
            title="Hạng mục"
            value={`${stats?.items_completed ?? 0}/${stats?.items_total ?? 0}`}
            icon={ProjectOutlined}
            color="#13c2c2"
            loading={loading}
          />
        </Col>
        <Col xs={12} sm={8} md={6}>
          <StatCard
            title="Đường găng"
            value={criticalCount}
            icon={FlagOutlined}
            color={criticalCount > 0 ? '#c00000' : '#8c8c8c'}
            sub="hoạt động critical"
            loading={loading}
          />
        </Col>
        <Col xs={12} sm={8} md={6}>
          <StatCard
            title="Thành viên"
            value={stats?.assignments_count ?? 0}
            icon={TeamOutlined}
            color="#2f54eb"
            loading={loading}
          />
        </Col>
      </Row>

      <EarnedValueKpi projectId={projectId} stats={stats} loading={loading} />

      {phases.length > 0 && (
        <>
          <div className="project-overview-section-title">Tiến độ theo giai đoạn</div>
          <table className="project-overview-meta-table">
            <thead>
              <tr>
                <th>Giai đoạn</th>
                <th>TT%</th>
                <th>KH%</th>
                <th>Lệch</th>
                <th>SPI</th>
                <th>Trạng thái</th>
              </tr>
            </thead>
            <tbody>
              {phases.map((phase) => {
                const m = phaseMetrics(phase)
                return (
                  <tr key={phase.id}>
                    <td>{phase.name}</td>
                    <td>{m.actual}%</td>
                    <td>{m.planned}%</td>
                    <td style={{ color: varianceColor(m.variance) }}>
                      {m.variance > 0 ? `+${m.variance}` : m.variance}%
                    </td>
                    <td>{formatSpi(m.spi)}</td>
                    <td>
                      <Tag color={getOptionColor(ITEM_STATUS_OPTIONS, phase.status)}>
                        {getOptionLabel(ITEM_STATUS_OPTIONS, phase.status)}
                      </Tag>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </>
      )}

      <div className="project-overview-section-title">Thông tin dự án</div>
      <table className="project-overview-meta-table">
        <tbody>
          <tr>
            <th>Mã dự án</th>
            <td>{project?.code}</td>
            <th>Trạng thái</th>
            <td>
              <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, project?.status)}>
                {getOptionLabel(PROJECT_STATUS_OPTIONS, project?.status)}
              </Tag>
            </td>
          </tr>
          <tr>
            <th>Ngày bắt đầu</th>
            <td>{project?.start_date ? dayjs(project.start_date).format('DD/MM/YYYY') : '—'}</td>
            <th>Kết thúc dự kiến</th>
            <td>
              {project?.planned_end_date ? dayjs(project.planned_end_date).format('DD/MM/YYYY') : '—'}
            </td>
          </tr>
          <tr>
            <th>Còn lại</th>
            <td style={{ color: daysRemainingColor(stats?.days_remaining) }}>
              {stats?.days_remaining != null ? `${stats.days_remaining} ngày` : '—'}
            </td>
            <th>Quyền của bạn</th>
            <td>{roleLabel(access)}</td>
          </tr>
          <tr>
            <th>Quản lý dự án</th>
            <td>{project?.project_manager_name || '—'}</td>
            <th>Công trình</th>
            <td>{project?.building_name || '—'}</td>
          </tr>
          <tr>
            <th>Chế độ lịch</th>
            <td>{getOptionLabel(SCHEDULE_MODE_OPTIONS, project?.schedule_mode || 'manual')}</td>
            <th>Baseline</th>
            <td>{project?.active_baseline ? `#${project.active_baseline} (đang dùng)` : 'Chưa có'}</td>
          </tr>
          <tr>
            <th>Phiên bản WBS</th>
            <td>{project?.version ?? '—'}</td>
            <th>Xuất báo cáo</th>
            <td>PDF / Excel — WBS + Gantt (header trang)</td>
          </tr>
          <tr>
            <th>Phạm vi</th>
            <td colSpan={3}>{project?.work_scope || '—'}</td>
          </tr>
          <tr>
            <th>Mô tả</th>
            <td colSpan={3}>{project?.description || '—'}</td>
          </tr>
        </tbody>
      </table>

      {workloadByUser.length > 0 && (
        <>
          <div className="project-overview-section-title">Khối lượng công việc (chưa hoàn thành)</div>
          <table className="project-overview-meta-table">
            <tbody>
              {workloadByUser.map(({ user: u, count }) => (
                <tr key={u.id}>
                  <th>{u.full_name || u.username}</th>
                  <td colSpan={3}>{count} công việc đang mở</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <ResourceUtilizationPanel projectId={projectId} />
    </div>
  )
}

export default ProjectOverviewTab
