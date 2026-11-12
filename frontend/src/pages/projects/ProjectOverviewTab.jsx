import { useMemo, useState } from 'react'
import { Button, Card, Collapse, Empty, Skeleton, Tag, Tooltip } from 'antd'
import {
  CameraOutlined,
  CheckSquareOutlined,
  ClockCircleOutlined,
  EditOutlined,
  EnvironmentOutlined,
  FileTextOutlined,
  PlusSquareOutlined,
  ProjectOutlined,
  TableOutlined,
  TeamOutlined,
  UsergroupAddOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useIsMobile } from '../../hooks/useIsMobile'
import { StatusTag } from '../../components/ui'
import { TONE } from '../../theme'
import { PROJECT_STATUS_OPTIONS, getOptionLabel, getOptionColor } from './constants'
import ProjectAnalyticsPanel from './ProjectAnalyticsPanel'
import ProjectAttentionPanel from './ProjectAttentionPanel'
import { TASK_STATE_META, formatDaysLeft, formatPersonDays, formatRelative } from './projectInsights'
import './projectOverview.css'

const fmt = (d, p = 'DD/MM/YYYY') => (d ? dayjs(d).format(p) : '—')

/** Thanh tiến độ: phần tô = thực tế, vạch = kế hoạch hôm nay */
const ProgressCompare = ({ actual = 0, planned = 0, tone = 'info' }) => (
  <div className="pov-bar" role="img" aria-label={`Thực tế ${actual}%, kế hoạch ${planned}%`}>
    <div className="pov-bar-fill" style={{ width: `${Math.min(100, actual)}%`, background: TONE[tone].color }} />
    {planned > 0 && planned < 100 && (
      <Tooltip title={`Kế hoạch tới hôm nay: ${planned}%`}>
        <span className="pov-bar-plan" style={{ left: `${planned}%` }} />
      </Tooltip>
    )}
  </div>
)

/** Khối "Sức khỏe dự án" — một câu kết luận + các mốc thời gian */
const HealthCard = ({ project, overview }) => {
  const h = overview.health
  const v = h.verdict
  const finished = ['accepted', 'closed', 'cancelled'].includes(project.status)
  return (
    <Card size="small" className="pov-card pov-health" style={{ borderTopColor: TONE[v.tone].color }}>
      <div className="pov-health-head">
        <div>
          <div className="pov-eyebrow">Tình hình dự án</div>
          <div className="pov-verdict" style={{ color: TONE[v.tone].color }}>{v.label}</div>
        </div>
        <Tag color={getOptionColor(PROJECT_STATUS_OPTIONS, project.status)}>
          {getOptionLabel(PROJECT_STATUS_OPTIONS, project.status)}
        </Tag>
      </div>

      <div className="pov-metric-row">
        <div className="pov-metric">
          <span className="pov-metric-label">Đã hoàn thành</span>
          <span className="pov-metric-value">{h.actual}%</span>
        </div>
        <div className="pov-metric">
          <span className="pov-metric-label">Kế hoạch tới hôm nay</span>
          <span className="pov-metric-value is-muted">{h.planned}%</span>
        </div>
        <div className="pov-metric">
          <span className="pov-metric-label">Thời gian đã qua</span>
          <span className="pov-metric-value is-muted">
            {h.time_percent != null ? `${h.time_percent}%` : '—'}
          </span>
          {h.total_days ? <span className="pov-metric-sub">{h.elapsed_days}/{h.total_days} ngày</span> : null}
        </div>
      </div>
      <ProgressCompare actual={h.actual} planned={h.planned} tone={v.tone === 'neutral' ? 'info' : v.tone} />

      <dl className="pov-facts">
        <div>
          <dt>Bắt đầu</dt>
          <dd>{fmt(h.start_date)}</dd>
        </div>
        <div>
          <dt>Kết thúc dự kiến</dt>
          <dd>
            {fmt(h.end_date)}
            {!finished && h.days_left != null && (
              <StatusTag tone={h.days_left < 0 ? 'danger' : h.days_left <= 7 ? 'warning' : 'neutral'}>
                {formatDaysLeft(h.days_left)}
              </StatusTag>
            )}
          </dd>
        </div>
        {h.forecast_end && (
          <div>
            <dt>
              <Tooltip title="Theo tốc độ trung bình từ ngày bắt đầu tới hôm nay (điểm % mỗi ngày). Chỉ là ước tính.">
                Ước tính xong
              </Tooltip>
            </dt>
            <dd>
              {fmt(h.forecast_end)}
              {h.forecast_delay_days > 0 && <StatusTag tone="danger">Trễ {h.forecast_delay_days} ngày</StatusTag>}
              {h.forecast_delay_days <= 0 && <StatusTag tone="success">Kịp hạn</StatusTag>}
            </dd>
          </div>
        )}
        {!h.forecast_end && h.forecast_note && (
          <div>
            <dt>Ước tính xong</dt>
            <dd className="pov-muted">{h.forecast_note}</dd>
          </div>
        )}
        {h.acceptance_date && (
          <div>
            <dt>Nghiệm thu</dt>
            <dd>{fmt(h.acceptance_date)}</dd>
          </div>
        )}
        <div>
          <dt>Phụ trách dự án</dt>
          <dd>{overview.lead?.name || <StatusTag tone="warning">Chưa có</StatusTag>}</dd>
        </div>
      </dl>
    </Card>
  )
}

/** Tình trạng công việc — thanh xếp chồng, mỗi nhóm bấm được để lọc Bảng tiến độ */
const TaskStatesCard = ({ overview, onFilterWorkspace }) => {
  const { total, states, done_percent: donePct } = overview.tasks
  return (
    <Card
      size="small"
      className="pov-card"
      title={<span className="pov-card-title"><CheckSquareOutlined /> Công việc</span>}
      extra={<span className="pov-muted">{total} công việc</span>}
    >
      {total === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có công việc trên Bảng tiến độ" />
      ) : (
        <>
          <div className="pov-big">
            {donePct}%<span className="pov-big-sub">công việc đã xong</span>
          </div>
          <div className="pov-stack" role="img" aria-label="Phân bố tình trạng công việc">
            {states.filter((s) => s.count > 0).map((s) => (
              <Tooltip key={s.key} title={`${s.label}: ${s.count}`}>
                <span
                  className="pov-stack-seg"
                  style={{ flexGrow: s.count, background: TONE[TASK_STATE_META[s.key].tone].color }}
                />
              </Tooltip>
            ))}
          </div>
          <ul className="pov-legend">
            {states.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  disabled={!s.count || !onFilterWorkspace}
                  onClick={() => onFilterWorkspace?.(s.key)}
                >
                  <span className="pov-dot" style={{ background: TONE[TASK_STATE_META[s.key].tone].color }} />
                  <span className="pov-legend-label">{s.label}</span>
                  <strong>{s.count}</strong>
                </button>
              </li>
            ))}
          </ul>
          <div className="pov-hint">Đếm công việc lá (việc cha chỉ là nhóm). Bấm để xem trên Bảng tiến độ.</div>
        </>
      )}
    </Card>
  )
}

const LaborCard = ({ overview, onGoStaffing, onGoTeam }) => {
  const l = overview.labor
  return (
    <Card
      size="small"
      className="pov-card"
      title={<span className="pov-card-title"><TeamOutlined /> Nhân lực</span>}
      extra={onGoTeam ? <Button type="link" size="small" onClick={onGoTeam}>Nhân sự</Button> : null}
    >
      <div className="pov-today">
        <EnvironmentOutlined />
        <div>
          <div className="pov-today-main">
            {l.today_count ? `${l.today_count} người tại công trình hôm nay` : 'Hôm nay không có ai trên lưới'}
          </div>
          {l.today_names?.length > 0 && <div className="pov-muted">{l.today_names.join(', ')}</div>}
          {!l.today_count && l.next_work_date && (
            <div className="pov-muted">Lịch kế tiếp: {fmt(l.next_work_date, 'dddd DD/MM')}</div>
          )}
        </div>
      </div>
      <div className="pov-metric-row is-compact">
        <div className="pov-metric">
          <span className="pov-metric-label">Ngày công đã làm</span>
          <span className="pov-metric-value">{formatPersonDays(l.done_days)}</span>
        </div>
        <div className="pov-metric">
          <span className="pov-metric-label">Đã xếp sắp tới</span>
          <span className="pov-metric-value is-muted">{formatPersonDays(l.upcoming_days)}</span>
        </div>
        <div className="pov-metric">
          <span className="pov-metric-label">Tuần này</span>
          <span className="pov-metric-value is-muted">{formatPersonDays(l.week_days)}</span>
        </div>
      </div>
      <div className="pov-hint">
        {l.people} người đã có tên trên lưới
        {l.peak_date ? ` · đông nhất ${formatPersonDays(l.peak_days)} công ngày ${fmt(l.peak_date, 'DD/MM')}` : ''}.
        {' '}1 ngày công = cả ngày; ca sáng / chiều = 0,5.
      </div>
      {onGoStaffing && (
        <Button size="small" icon={<UsergroupAddOutlined />} onClick={onGoStaffing} style={{ marginTop: 8 }}>
          Mở lưới phân công
        </Button>
      )}
    </Card>
  )
}

const PhasesCard = ({ overview }) => {
  const rows = overview.phases || []
  return (
    <Card size="small" className="pov-card" title={<span className="pov-card-title"><ProjectOutlined /> Tiến độ theo giai đoạn</span>}>
      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có giai đoạn" />
      ) : (
        <div className="pov-phases" role="table" aria-label="Tiến độ theo giai đoạn">
          <div className="pov-phase is-head" role="row">
            <span role="columnheader">Giai đoạn</span>
            <span role="columnheader">Thực tế · vạch = kế hoạch</span>
            <span role="columnheader">Tình trạng</span>
            <span role="columnheader" className="is-num">Việc xong</span>
            <span role="columnheader">Kết thúc</span>
          </div>
          {rows.map((ph) => (
            <div key={ph.id ?? 'loose'} className="pov-phase" role="row">
              <span role="cell" className="pov-phase-name">{ph.name}</span>
              <span role="cell" className="pov-phase-bar">
                {ph.actual == null ? <span className="pov-muted">—</span> : (
                  <>
                    <ProgressCompare actual={ph.actual} planned={ph.planned} tone={ph.verdict.tone === 'neutral' ? 'info' : ph.verdict.tone} />
                    <span className="pov-phase-pct">{ph.actual}%</span>
                  </>
                )}
              </span>
              <span role="cell"><StatusTag tone={ph.verdict.tone}>{ph.verdict.label}</StatusTag></span>
              <span role="cell" className="is-num">
                {ph.tasks_done}/{ph.tasks_total}
                {ph.tasks_overdue > 0 && (
                  <Tooltip title={`${ph.tasks_overdue} công việc quá hạn`}>
                    <span className="pov-overdue-count">{ph.tasks_overdue} trễ</span>
                  </Tooltip>
                )}
              </span>
              <span role="cell">{fmt(ph.finish_date, 'DD/MM/YY')}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

const ACTIVITY_META = {
  photo: { icon: <CameraOutlined />, verb: (e) => `gửi ${e.count} ảnh hiện trường` },
  note: { icon: <FileTextOutlined />, verb: () => 'ghi chú ngày' },
  day_done: { icon: <CheckSquareOutlined />, verb: () => 'xác nhận đã làm ngày' },
  task_updated: { icon: <EditOutlined />, verb: () => 'cập nhật công việc' },
  task_created: { icon: <PlusSquareOutlined />, verb: () => 'thêm công việc' },
}

/** Cập nhật gần đây từ người làm — để người quản lý theo dõi mà không phải mở từng công việc */
export const ActivityFeed = ({ events = [], limit = 12 }) => {
  const [showAll, setShowAll] = useState(false)
  const list = showAll ? events : events.slice(0, limit)
  if (!events.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="30 ngày qua chưa có cập nhật nào" />
  }
  return (
    <>
      <ul className="pov-feed">
        {list.map((e, i) => {
          const meta = ACTIVITY_META[e.kind] || ACTIVITY_META.task_updated
          return (
            <li key={`${e.kind}-${e.at}-${i}`}>
              <span className={`pov-feed-icon is-${e.kind}`}>{meta.icon}</span>
              <div className="pov-feed-body">
                <div>
                  <strong>{e.user_name || 'Hệ thống'}</strong> {meta.verb(e)}
                  {e.work_date && e.kind !== 'task_updated' && ` ${fmt(e.work_date, 'DD/MM')}`}
                  {(e.kind === 'task_updated' || e.kind === 'task_created') && e.text && <> «{e.text}»</>}
                </div>
                {e.kind === 'note' && e.text && <div className="pov-feed-quote">{e.text}</div>}
                {e.kind === 'photo' && e.text && <div className="pov-muted">{e.text}</div>}
                {e.detail && <div className="pov-muted">{e.detail}</div>}
              </div>
              <Tooltip title={dayjs(e.at).format('DD/MM/YYYY HH:mm')}>
                <span className="pov-feed-time">{formatRelative(e.at)}</span>
              </Tooltip>
            </li>
          )
        })}
      </ul>
      {events.length > limit && (
        <Button type="link" size="small" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Thu gọn' : `Xem thêm ${events.length - limit} cập nhật`}
        </Button>
      )}
    </>
  )
}

const InfoTable = ({ project }) => (
  <table className="pov-info">
    <tbody>
      <tr><th>Mã dự án</th><td>{project.code}</td><th>Công trình</th><td>{project.building_name || '—'}</td></tr>
      <tr><th>Địa chỉ</th><td colSpan={3}>{project.address || '—'}</td></tr>
      <tr><th>Người liên hệ</th><td>{project.contact_person || '—'}</td><th>Số điện thoại</th><td>{project.contact_phone || '—'}</td></tr>
      <tr><th>Phạm vi</th><td colSpan={3}>{project.work_scope || '—'}</td></tr>
      <tr><th>Mô tả</th><td colSpan={3}>{project.description || '—'}</td></tr>
    </tbody>
  </table>
)

/**
 * Tab Tổng quan — đọc từ trên xuống: kết luận tiến độ → công việc → cần xử lý + nhân lực →
 * giai đoạn → cập nhật từ hiện trường. Số liệu: GET /projects/:id/overview/ (một nguồn).
 */
const ProjectOverviewTab = ({
  project,
  overview,
  insights,
  stats,
  onGoWorkspace,
  onGoStaffing,
  onGoTeam,
  onFilterWorkspace,
  onOpenTask,
}) => {
  const isMobile = useIsMobile()
  const [attentionGroup, setAttentionGroup] = useState(null)
  const defaultGroup = useMemo(() => {
    const order = ['overdue', 'dueSoon', 'lateStart', 'unassigned', 'noDates']
    return order.find((k) => insights?.counts?.[k]) || 'overdue'
  }, [insights])

  if (!overview) {
    return <Skeleton active paragraph={{ rows: 8 }} />
  }
  const updates = overview.updates || {}

  return (
    <div className="pov">
      <div className="pov-toolbar">
        <span className="pov-muted">
          <ClockCircleOutlined /> Cập nhật gần nhất:{' '}
          {updates.last_at ? `${formatRelative(updates.last_at)} — ${updates.last_by || 'không rõ'}` : 'chưa có'}
          {updates.today_count > 0 && ` · hôm nay ${updates.today_count} cập nhật`}
        </span>
        <span className="pov-toolbar-actions">
          {onGoWorkspace && <Button size="small" icon={<TableOutlined />} onClick={() => onGoWorkspace()}>Bảng tiến độ</Button>}
          {onGoStaffing && <Button size="small" icon={<UsergroupAddOutlined />} onClick={onGoStaffing}>Phân công</Button>}
        </span>
      </div>

      <div className="pov-grid pov-grid--top">
        <HealthCard project={project} overview={overview} />
        <TaskStatesCard overview={overview} onFilterWorkspace={onFilterWorkspace} />
      </div>

      <div className="pov-grid">
        <Card
          size="small"
          className="pov-card"
          title={<span className="pov-card-title"><ClockCircleOutlined /> Cần xử lý</span>}
        >
          <ProjectAttentionPanel
            insights={insights}
            group={attentionGroup || defaultGroup}
            onGroupChange={setAttentionGroup}
            onOpenTask={onOpenTask}
          />
        </Card>
        <LaborCard overview={overview} onGoStaffing={onGoStaffing} onGoTeam={onGoTeam} />
      </div>

      <div className="pov-grid">
        <PhasesCard overview={overview} />
        <Card
          size="small"
          className="pov-card"
          title={<span className="pov-card-title"><CameraOutlined /> Cập nhật từ hiện trường</span>}
          extra={<span className="pov-muted">30 ngày</span>}
        >
          <ActivityFeed events={overview.activity} limit={isMobile ? 6 : 10} />
        </Card>
      </div>

      <Collapse
        className="pov-collapse"
        items={[
          {
            key: 'info',
            label: 'Thông tin dự án',
            children: <InfoTable project={project} />,
          },
          {
            key: 'analytics',
            label: 'Biểu đồ tiến độ theo thời gian & chỉ số nâng cao',
            children: <ProjectAnalyticsPanel projectId={project.id} stats={stats} />,
          },
        ]}
      />
    </div>
  )
}

export default ProjectOverviewTab
