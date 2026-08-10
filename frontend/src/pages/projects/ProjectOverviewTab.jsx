import { useMemo, useState } from 'react'
import { Alert, Button, Card, Col, Progress, Row, Spin, Tag } from 'antd'
import { useIsMobile } from '../../hooks/useIsMobile'
import {
  CheckCircleOutlined,
  ClockCircleOutlined,
  FundProjectionScreenOutlined,
  ProjectOutlined,
  TableOutlined,
  WarningOutlined,
  ApartmentOutlined,
  TeamOutlined,
  UsergroupAddOutlined,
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
import { NODE_TYPES } from './workspace/buildWbsTree'
import { formatDisplayDate } from './workspace/ganttUtils'
import ResourceUtilizationPanel from './ResourceUtilizationPanel'
import ProjectAnalyticsPanel from './ProjectAnalyticsPanel'

const formatDurationDays = (value) => (value != null && value > 0 ? `${value}` : '—')

const daysRemainingColor = (days) => {
  if (days == null) return '#000000'
  if (days < 0) return '#cf1322'
  if (days <= 7) return '#fa8c16'
  return '#000000'
}

const roleLabel = (access) => {
  if (access?.role === 'admin') return 'Quản trị hệ thống'
  if (access?.role === 'manager') return 'Quản lý dự án'
  if (access?.role === 'member') return 'Kỹ thuật công trình'
  return 'Chưa được phân công'
}

const calcDurationDays = (startDate, finishDate) => {
  if (!startDate || !finishDate) return null
  const days = dayjs(finishDate).diff(dayjs(startDate), 'day') + 1
  return Math.max(days, 1)
}

const STAT_COL = { xs: 12, sm: 12, md: 6, lg: 6 }
const OVERVIEW_KPI_COL = { flex: '1 0 140px', style: { minWidth: 140 } }

const StatCard = ({ title, value, icon: Icon, color, suffix, loading: cardLoading, sub }) => (
  <Card
    className="project-overview-stat-card"
    style={{
      background: `linear-gradient(135deg, ${color}15 0%, #fff 100%)`,
      borderTop: `4px solid ${color}`,
    }}
  >
    <div className="project-overview-stat-inner">
      <div className="project-overview-stat-body">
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
        <div className="project-overview-stat-sub">{sub || '\u00a0'}</div>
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
  workloadByUser = [],
  wbsTree = [],
  onGoWorkspace,
  onGoStaffing,
}) => {
  const isMobile = useIsMobile()
  const [showAnalytics, setShowAnalytics] = useState(false)
  const [showUtilization, setShowUtilization] = useState(false)
  const [showProjectInfo, setShowProjectInfo] = useState(!isMobile)
  const projectId = project?.id
  const phaseRows = useMemo(() => {
    const root = wbsTree?.[0]
    const wbsPhases = (root?.children || []).filter(
      (n) => n.nodeType === NODE_TYPES.PHASE && n.entityId
    )
    if (wbsPhases.length) {
      return wbsPhases.map((n) => ({
        id: n.entityId,
        name: n.name,
        progressPercent: n.progressPercent ?? 0,
        startDate: n.startDate,
        finishDate: n.finishDate,
        durationDays: n.durationDays,
        status: n.status,
      }))
    }
    return [...phases]
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map((p) => ({
        id: p.id,
        name: p.name,
        progressPercent: p.progress_percent ?? 0,
        startDate: p.start_date,
        finishDate: p.planned_end_date,
        durationDays: calcDurationDays(p.start_date, p.planned_end_date),
        status: p.status,
      }))
  }, [wbsTree, phases])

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

  const peakHeadcountLabel =
    stats?.peak_headcount != null
      ? `${stats.peak_headcount}${stats.peak_date ? ` (${dayjs(stats.peak_date).format('DD/MM')})` : ''}`
      : '—'

  const usesPersonDayWorkload = workloadByUser.some((x) => x.unit === 'person_days')

  return (
    <div className="project-overview-compact">
      {access?.isObserver && (
        <Alert
          type="info"
          showIcon
          message={`Chế độ xem — ${roleLabel(access)}`}
          description="Bạn chỉ xem được dữ liệu; chỉnh sửa bảng tiến độ / Gantt cần quyền quản lý hoặc được giao công việc."
          style={{ marginBottom: 12, color: '#000000' }}
        />
      )}

      <div className="project-overview-toolbar">
        <span className="project-overview-section-title" style={{ margin: 0, border: 'none', padding: 0 }}>
          Chỉ số dự án
        </span>
        {onGoWorkspace && (
          <Button size="small" icon={<TableOutlined />} onClick={onGoWorkspace}>
            Mở bảng tiến độ
          </Button>
        )}
        {onGoStaffing && (
          <Button size="small" icon={<UsergroupAddOutlined />} onClick={onGoStaffing}>
            Phân công
          </Button>
        )}
      </div>

      <Row gutter={[12, 12]} className="project-overview-stat-row">
        <Col {...STAT_COL}>
          <StatCard
            title="Đã xong"
            value={stats?.overall_progress ?? 0}
            suffix="%"
            icon={FundProjectionScreenOutlined}
            color={progressColor}
            loading={loading}
          />
        </Col>
        <Col {...STAT_COL}>
          <StatCard
            title="Theo lịch"
            value={stats?.planned_progress ?? 0}
            suffix="%"
            icon={ClockCircleOutlined}
            color="#8c8c8c"
            loading={loading}
          />
        </Col>
        <Col {...STAT_COL}>
          <StatCard
            title="Hoàn thành CV"
            value={completionRate}
            suffix="%"
            icon={CheckCircleOutlined}
            color="#722ed1"
            sub={`${stats?.tasks_completed ?? 0}/${stats?.tasks_total ?? 0} công việc`}
            loading={loading}
          />
        </Col>
        <Col {...STAT_COL}>
          <StatCard
            title="Công việc trễ"
            value={stats?.tasks_overdue ?? 0}
            icon={WarningOutlined}
            color="#cf1322"
            loading={loading}
          />
        </Col>
      </Row>

      <div className="project-overview-progress-wrap">
        <div className="project-overview-progress-labels">
          <span>Đã xong</span>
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
          Theo lịch: {stats?.planned_progress ?? 0}%
          {stats?.spi != null ? ` · SPI lịch ${Number(stats.spi).toFixed(2)}` : ''}
          {stats?.evm_spi != null ? ` · SPI EVM ${Number(stats.evm_spi).toFixed(2)}` : ''}
          {stats?.cpi != null ? ` · CPI ${Number(stats.cpi).toFixed(2)}` : ''}
        </div>
      </div>

      {projectId && (!isMobile || showAnalytics) ? (
        <ProjectAnalyticsPanel projectId={projectId} stats={stats} />
      ) : null}
      {projectId && isMobile && !showAnalytics ? (
        <Button block style={{ marginBottom: 12 }} onClick={() => setShowAnalytics(true)}>
          Xem phân tích tiến độ
        </Button>
      ) : null}

      <Row
        gutter={[12, 12]}
        className="project-overview-stat-row stats-row project-kpi-row"
        style={{ flexWrap: 'nowrap', overflowX: 'auto' }}
      >
        <Col {...OVERVIEW_KPI_COL}>
          <StatCard
            title="Giai đoạn"
            value={`${stats?.phases_completed ?? 0}/${stats?.phases_total ?? 0}`}
            icon={ApartmentOutlined}
            color="#1677ff"
            loading={loading}
          />
        </Col>
        <Col {...OVERVIEW_KPI_COL}>
          <StatCard
            title="Hạng mục"
            value={`${stats?.items_completed ?? 0}/${stats?.items_total ?? 0}`}
            icon={ProjectOutlined}
            color="#13c2c2"
            loading={loading}
          />
        </Col>
        <Col {...OVERVIEW_KPI_COL}>
          <StatCard
            title="Thành viên"
            value={stats?.assignments_count ?? 0}
            icon={TeamOutlined}
            color="#2f54eb"
            loading={loading}
          />
        </Col>
        <Col {...OVERVIEW_KPI_COL}>
          <StatCard
            title="Ngày công KH"
            value={stats?.total_person_days ?? 0}
            suffix=" ngày"
            icon={UsergroupAddOutlined}
            color="#1677ff"
            loading={loading}
            sub={`${stats?.tasks_with_daily_staffing ?? 0} công việc có lịch NS`}
          />
        </Col>
        <Col {...OVERVIEW_KPI_COL}>
          <StatCard
            title="Đỉnh nhân sự"
            value={peakHeadcountLabel}
            icon={TeamOutlined}
            color="#722ed1"
            loading={loading}
            sub="Theo lịch phân công ngày"
          />
        </Col>
      </Row>

      {phaseRows.length > 0 && (
        <>
          <div className="project-overview-section-title">Tiến độ theo giai đoạn</div>
          {isMobile ? (
            <div className="project-mobile-docs">
              {phaseRows.map((phase) => (
                <div key={phase.id} className="project-mobile-doc-card">
                  <div className="project-mobile-doc-card__title">{phase.name}</div>
                  <div className="project-mobile-doc-card__meta">
                    <Tag color={getOptionColor(ITEM_STATUS_OPTIONS, phase.status)}>
                      {getOptionLabel(ITEM_STATUS_OPTIONS, phase.status)}
                    </Tag>
                    <span>{phase.progressPercent}%</span>
                    <span>
                      {formatDisplayDate(phase.startDate)} → {formatDisplayDate(phase.finishDate)}
                    </span>
                    <span>{formatDurationDays(phase.durationDays)} ngày</span>
                  </div>
                  <Progress
                    percent={phase.progressPercent || 0}
                    size="small"
                    showInfo={false}
                    style={{ marginTop: 8 }}
                  />
                </div>
              ))}
            </div>
          ) : (
            <table className="project-overview-meta-table">
              <thead>
                <tr>
                  <th>Giai đoạn</th>
                  <th>Đã xong</th>
                  <th>Bắt đầu</th>
                  <th>Kết thúc</th>
                  <th>Số ngày</th>
                  <th>Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {phaseRows.map((phase) => (
                  <tr key={phase.id}>
                    <td>{phase.name}</td>
                    <td>{phase.progressPercent}%</td>
                    <td>{formatDisplayDate(phase.startDate)}</td>
                    <td>{formatDisplayDate(phase.finishDate)}</td>
                    <td>{formatDurationDays(phase.durationDays)}</td>
                    <td>
                      <Tag color={getOptionColor(ITEM_STATUS_OPTIONS, phase.status)}>
                        {getOptionLabel(ITEM_STATUS_OPTIONS, phase.status)}
                      </Tag>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      <div className="project-overview-section-title">Thông tin dự án</div>
      {isMobile && !showProjectInfo ? (
        <Button block style={{ marginBottom: 12 }} onClick={() => setShowProjectInfo(true)}>
          Xem thông tin chi tiết dự án
        </Button>
      ) : null}
      {(!isMobile || showProjectInfo) && (
      <table className={`project-overview-meta-table${isMobile ? ' project-overview-meta-table--mobile' : ''}`}>
        <tbody>
          <tr>
            <th>Mã dự án</th>
            <td>{project?.code}</td>
            {!isMobile && <th>Trạng thái</th>}
            {!isMobile && (
            <td>
              <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, project?.status)}>
                {getOptionLabel(PROJECT_STATUS_OPTIONS, project?.status)}
              </Tag>
            </td>
            )}
          </tr>
          {isMobile && (
            <tr>
              <th>Trạng thái</th>
              <td>
                <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, project?.status)}>
                  {getOptionLabel(PROJECT_STATUS_OPTIONS, project?.status)}
                </Tag>
              </td>
            </tr>
          )}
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
            <th>Địa chỉ</th>
            <td colSpan={3}>{project?.address || '—'}</td>
          </tr>
          <tr>
            <th>Người liên hệ</th>
            <td>{project?.contact_person || '—'}</td>
            <th>Số điện thoại</th>
            <td>{project?.contact_phone || '—'}</td>
          </tr>
          <tr>
            <th>Chế độ lịch</th>
            <td>{getOptionLabel(SCHEDULE_MODE_OPTIONS, project?.schedule_mode || 'manual')}</td>
            <th>Phiên bản WBS</th>
            <td>{project?.version ?? '—'}</td>
          </tr>
          <tr>
            <th>Xuất báo cáo</th>
            <td colSpan={3}>PDF / Excel — WBS + Gantt (tiêu đề trang)</td>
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
      )}

      {workloadByUser.length > 0 && (
        <>
          <div className="project-overview-section-title">
            {usesPersonDayWorkload
              ? 'Khối lượng còn lại (ngày công theo lịch phân công)'
              : 'Khối lượng công việc (chưa hoàn thành)'}
          </div>
          <table className="project-overview-meta-table">
            <tbody>
              {workloadByUser.map(({ user: u, count, unit }) => (
                <tr key={u.id}>
                  <th>{u.full_name || u.username}</th>
                  <td colSpan={3}>
                    {unit === 'person_days'
                      ? `${count} ngày công còn lại (từ hôm nay)`
                      : `${count} công việc đang mở`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {projectId && (!isMobile || showUtilization) ? (
        <ResourceUtilizationPanel projectId={projectId} weeks={isMobile ? 4 : 12} />
      ) : null}
      {projectId && isMobile && !showUtilization ? (
        <Button block style={{ marginTop: 8 }} onClick={() => setShowUtilization(true)}>
          Xem tải nhân sự theo tuần
        </Button>
      ) : null}
    </div>
  )
}

export default ProjectOverviewTab
