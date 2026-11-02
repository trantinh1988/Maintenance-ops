import { useMemo, useState } from 'react'
import { Alert, Button, Card, Tag, Tooltip } from 'antd'
import { useIsMobile } from '../../hooks/useIsMobile'
import {
  ApartmentOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  FundProjectionScreenOutlined,
  ProjectOutlined,
  TableOutlined,
  TeamOutlined,
  UsergroupAddOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatCards, StatusTag } from '../../components/ui'
import { TONE } from '../../theme'
import {
  PROJECT_STATUS_OPTIONS,
  SCHEDULE_MODE_OPTIONS,
  SCHEDULE_STATUS_OPTIONS,
  ITEM_STATUS_OPTIONS,
  getOptionLabel,
  getOptionColor,
} from './constants'
import { formatDisplayDate } from './workspace/ganttUtils'
import ProjectAnalyticsPanel from './ProjectAnalyticsPanel'
import ProjectAttentionPanel from './ProjectAttentionPanel'
import ProjectProgress from './list/ProjectProgress'

const daysRemainingColor = (days) => {
  if (days == null) return undefined
  if (days < 0) return TONE.danger.color
  if (days <= 7) return TONE.warning.color
  return undefined
}

const roleLabel = (access) => {
  if (access?.role === 'admin') return 'Quản trị hệ thống'
  if (access?.role === 'manager') return 'Quản lý dự án'
  if (access?.role === 'member') return 'Kỹ thuật công trình'
  return 'Chưa được phân công'
}

const varianceTone = (v) => (v <= -10 ? 'danger' : v < -5 ? 'warning' : v >= 0 ? 'success' : 'neutral')

const ProjectOverviewTab = ({
  project,
  stats,
  loading = false,
  access,
  workloadByUser = [],
  insights,
  onGoWorkspace,
  onGoStaffing,
  onOpenTask,
}) => {
  const isMobile = useIsMobile()
  const [showAnalytics, setShowAnalytics] = useState(false)
  const [showProjectInfo, setShowProjectInfo] = useState(!isMobile)
  const [attentionGroup, setAttentionGroup] = useState('overdue')
  const projectId = project?.id
  const phaseRows = insights?.phaseVariance || []

  const completionRate = useMemo(() => {
    const total = stats?.tasks_total ?? 0
    const done = stats?.tasks_completed ?? 0
    return total ? Math.round((done / total) * 100) : 0
  }, [stats?.tasks_total, stats?.tasks_completed])

  const scheduleStatus = project?.status === 'planning' ? 'upcoming' : stats?.schedule_status || 'on_track'
  const variance = (stats?.overall_progress ?? 0) - (stats?.planned_progress ?? 0)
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
          style={{ marginBottom: 12 }}
        />
      )}

      <div className="project-overview-toolbar">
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

      <StatCards
        loading={loading && !stats}
        items={[
          {
            key: 'actual',
            label: 'Đã xong',
            value: stats?.overall_progress ?? 0,
            suffix: '%',
            tone: varianceTone(variance) === 'success' ? 'info' : varianceTone(variance),
            icon: <FundProjectionScreenOutlined />,
            hint: `Kế hoạch ${stats?.planned_progress ?? 0}% · lệch ${variance > 0 ? '+' : ''}${variance}%`,
          },
          {
            key: 'tasks',
            label: 'Công việc xong',
            value: completionRate,
            suffix: '%',
            tone: 'success',
            icon: <CheckCircleOutlined />,
            hint: `${stats?.tasks_completed ?? 0}/${stats?.tasks_total ?? 0} công việc`,
          },
          {
            key: 'overdue',
            label: 'Công việc trễ',
            value: stats?.tasks_overdue ?? 0,
            tone: stats?.tasks_overdue ? 'danger' : 'neutral',
            icon: <WarningOutlined />,
            hint: stats?.critical_count ? `${stats.critical_count} việc trên đường găng` : null,
          },
          {
            key: 'phases',
            label: 'Giai đoạn xong',
            value: `${stats?.phases_completed ?? 0}/${stats?.phases_total ?? 0}`,
            tone: 'neutral',
            icon: <ApartmentOutlined />,
            hint: `Hạng mục ${stats?.items_completed ?? 0}/${stats?.items_total ?? 0}`,
          },
          {
            key: 'people',
            label: 'Ngày công kế hoạch',
            value: stats?.total_person_days ?? 0,
            tone: 'neutral',
            icon: <TeamOutlined />,
            hint: `Đỉnh ${peakHeadcountLabel} người · ${stats?.assignments_count ?? 0} thành viên`,
          },
        ]}
      />

      <div className="po-grid">
        <Card
          size="small"
          className="po-card"
          title={
            <span className="po-card-title">
              <ClockCircleOutlined /> Cần xử lý
            </span>
          }
        >
          <ProjectAttentionPanel
            insights={insights}
            group={attentionGroup}
            onGroupChange={setAttentionGroup}
            onOpenTask={onOpenTask}
          />
        </Card>

        <Card
          size="small"
          className="po-card"
          title={
            <span className="po-card-title">
              <ProjectOutlined /> Tiến độ theo giai đoạn
            </span>
          }
          extra={
            <Tag color={getOptionColor(SCHEDULE_STATUS_OPTIONS, scheduleStatus)}>
              {getOptionLabel(SCHEDULE_STATUS_OPTIONS, scheduleStatus)}
            </Tag>
          }
        >
          {phaseRows.length === 0 ? (
            <div className="po-muted">Chưa có giai đoạn</div>
          ) : (
            <div className="po-phases" role="table" aria-label="Tiến độ theo giai đoạn">
              <div className="po-phase-row is-head" role="row">
                <span role="columnheader">Giai đoạn</span>
                <span role="columnheader">Đã xong / kế hoạch</span>
                <span role="columnheader" className="is-num">Lệch</span>
                <span role="columnheader">Kết thúc</span>
              </div>
              {phaseRows.map((ph) => (
                <div key={ph.id} className="po-phase-row" role="row">
                  <span role="cell" className="po-phase-name">
                    {ph.name}
                    <Tag color={getOptionColor(ITEM_STATUS_OPTIONS, ph.status)} className="po-phase-status">
                      {getOptionLabel(ITEM_STATUS_OPTIONS, ph.status)}
                    </Tag>
                  </span>
                  <span role="cell">
                    <ProjectProgress
                      project={{ status: 'in_progress', overall_progress: ph.actual, planned_progress: ph.planned }}
                      compact
                    />
                  </span>
                  <span role="cell" className="is-num">
                    <StatusTag tone={varianceTone(ph.variance)}>
                      {ph.variance > 0 ? `+${ph.variance}` : ph.variance}%
                    </StatusTag>
                  </span>
                  <span role="cell">
                    {ph.late ? (
                      <Tooltip title="Đã qua ngày kết thúc giai đoạn nhưng chưa xong">
                        <StatusTag tone="danger">{formatDisplayDate(ph.finishDate)}</StatusTag>
                      </Tooltip>
                    ) : (
                      formatDisplayDate(ph.finishDate)
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="po-hint">
            {stats?.spi != null ? `SPI lịch ${Number(stats.spi).toFixed(2)}` : ''}
            {stats?.evm_spi != null ? ` · SPI EVM ${Number(stats.evm_spi).toFixed(2)}` : ''}
            {stats?.cpi != null ? ` · CPI ${Number(stats.cpi).toFixed(2)}` : ''}
          </div>
        </Card>
      </div>

      {projectId && (!isMobile || showAnalytics) ? (
        <ProjectAnalyticsPanel projectId={projectId} stats={stats} />
      ) : null}
      {projectId && isMobile && !showAnalytics ? (
        <Button block style={{ marginBottom: 12 }} onClick={() => setShowAnalytics(true)}>
          Xem phân tích tiến độ
        </Button>
      ) : null}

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
              {stats?.days_remaining == null
                ? '—'
                : stats.days_remaining < 0
                  ? `Quá ${Math.abs(stats.days_remaining)} ngày`
                  : `${stats.days_remaining} ngày`}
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
    </div>
  )
}

export default ProjectOverviewTab
