import { useMemo, useState } from 'react'
import { Button, Card, Collapse, Empty, Skeleton, Tag, Tooltip } from 'antd'
import {
  BookOutlined,
  CameraOutlined,
  CheckCircleFilled,
  CheckSquareOutlined,
  EditOutlined,
  EnvironmentOutlined,
  FileTextOutlined,
  PlusSquareOutlined,
  ProjectOutlined,
  TableOutlined,
  UsergroupAddOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { useIsMobile } from '../../hooks/useIsMobile'
import { HintIcon, StatusTag } from '../../components/ui'
import { TONE } from '../../theme'
import { PROJECT_STATUS_OPTIONS, getOptionLabel, getOptionColor } from './constants'
import ProjectAnalyticsPanel from './ProjectAnalyticsPanel'
import ProjectAttentionPanel from './ProjectAttentionPanel'
import { ATTENTION_GROUPS, TASK_STATE_META, formatDaysLeft, formatPersonDays, formatRelative } from './projectInsights'
import './projectOverview.css'

const fmt = (d, p = 'DD/MM/YYYY') => (d ? dayjs(d).format(p) : '—')
const barTone = (tone) => (tone === 'neutral' ? 'info' : tone)

/** Thanh tiến độ: phần tô = thực tế, vạch = kế hoạch hôm nay */
const ProgressCompare = ({ actual = 0, planned = 0, tone = 'info' }) => (
  <div className="pov-bar" role="img" aria-label={`Thực tế ${actual}%, kế hoạch ${planned ?? 0}%`}>
    <div className="pov-bar-fill" style={{ width: `${Math.min(100, actual)}%`, background: TONE[tone].color }} />
    {planned > 0 && planned < 100 && (
      <Tooltip title={`Kế hoạch tới hôm nay: ${planned}%`}>
        <span className="pov-bar-plan" style={{ left: `${planned}%` }} />
      </Tooltip>
    )}
  </div>
)

const dayLabel = (iso, today) => {
  const d = dayjs(iso)
  const diff = dayjs(today).startOf('day').diff(d.startOf('day'), 'day')
  if (diff === 0) return 'Hôm nay'
  if (diff === 1) return 'Hôm qua'
  return d.format('dddd DD/MM')
}

/**
 * 1. Tình hình dự án — một khối gọn: kết luận + thực tế / kế hoạch + thời gian + mốc ngày.
 * Lý do kết luận (kế hoạch chưa đủ, ngưỡng ±) nằm trong dấu «?».
 */
const HealthCard = ({ project, overview, onGoWorkspace, onGoStaffing }) => {
  const h = overview.health
  const v = h.verdict
  const finished = ['accepted', 'closed', 'cancelled'].includes(project.status)
  const plan = h.plan?.incomplete ? h.plan : null
  const verdictHint = plan ? (
    <>
      <div>{plan.label}.</div>
      {plan.empty_phases?.length > 0 && <div>Giai đoạn chưa có công việc: {plan.empty_phases.join(', ')}.</div>}
      <div>Khi kế hoạch chưa đủ, % kế hoạch chưa đáng tin nên không kết luận Chậm / Vượt.</div>
    </>
  ) : (
    <>So % thực tế với % kế hoạch tới hôm nay: lệch quá ±{h.threshold ?? 5} điểm là Chậm / Vượt.</>
  )
  return (
    <Card size="small" className="pov-card pov-health" style={{ borderTopColor: TONE[v.tone].color }}>
      <div className="pov-health-grid">
        <div className="pov-health-verdict">
          <div className="pov-eyebrow">
            Tình hình dự án
            <Tag className="pov-status-tag" color={getOptionColor(PROJECT_STATUS_OPTIONS, project.status)}>
              {getOptionLabel(PROJECT_STATUS_OPTIONS, project.status)}
            </Tag>
          </div>
          <div className="pov-verdict" style={{ color: TONE[v.tone].color }}>
            {plan ? 'Kế hoạch chưa đủ' : v.label}
            <HintIcon title="Vì sao" text={verdictHint} />
          </div>
          {plan && <div className="pov-muted">{plan.label.replace(/^Kế hoạch chưa đủ\s*[—-]\s*/, '')}</div>}
        </div>

        <div className="pov-health-progress">
          <div className="pov-health-nums">
            <span><b>{h.actual}%</b> thực tế</span>
            <span className="pov-muted">kế hoạch tới hôm nay {h.planned}%</span>
          </div>
          <ProgressCompare actual={h.actual} planned={h.planned} tone={barTone(v.tone)} />
          <div className="pov-muted">
            {h.total_days
              ? <>Ngày {h.elapsed_days}/{h.total_days} ({h.time_percent}% thời gian)</>
              : 'Chưa đủ ngày bắt đầu / kết thúc'}
          </div>
        </div>

        <dl className="pov-facts">
          <div>
            <dt>Bắt đầu → kết thúc</dt>
            <dd>
              {fmt(h.start_date, 'DD/MM/YY')} → {fmt(h.end_date, 'DD/MM/YY')}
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
                Ước tính xong
                <HintIcon text="Theo tốc độ trung bình từ ngày bắt đầu tới hôm nay. Chỉ ước tính khi kế hoạch đã đủ và dự án đã qua 15% thời gian." />
              </dt>
              <dd>
                {fmt(h.forecast_end, 'DD/MM/YY')}
                {h.forecast_delay_days > 0
                  ? <StatusTag tone="danger">Trễ {h.forecast_delay_days} ngày</StatusTag>
                  : <StatusTag tone="success">Kịp hạn</StatusTag>}
              </dd>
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
      </div>
      {(onGoWorkspace || onGoStaffing) && (
        <div className="pov-health-actions">
          {onGoWorkspace && <Button size="small" icon={<TableOutlined />} onClick={() => onGoWorkspace()}>Bảng tiến độ</Button>}
          {onGoStaffing && <Button size="small" icon={<UsergroupAddOutlined />} onClick={onGoStaffing}>Phân công</Button>}
        </div>
      )}
    </Card>
  )
}

/** 2a. Cần xử lý — chỉ nhóm có việc; kế hoạch chưa đủ / thiếu nhật ký là một dòng gọn có nút */
const AttentionCard = ({ insights, group, onGroupChange, defaultGroup, onOpenTask, onGoWorkspace, onGoLog }) => {
  const plan = insights?.planIncomplete
  const any = ATTENTION_GROUPS.some((g) => insights?.counts?.[g.key])
  const empty = !plan && !insights?.logMissing && !any
  return (
    <Card size="small" className="pov-card" title={<span className="pov-card-title"><WarningOutlined /> Cần xử lý</span>}>
      {empty && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc cần xử lý" />}
      {plan && (
        <div className="pov-alert-line is-warning">
          <span>
            <b>Kế hoạch chưa đủ</b>
            {plan.empty_phases?.length > 0 ? ` · ${plan.empty_phases.length} giai đoạn chưa có công việc` : ''}
            <HintIcon text={plan.empty_phases?.length
              ? `Chưa có công việc: ${plan.empty_phases.join(', ')}. Lập đủ công việc (có ngày) để % kế hoạch đáng tin.`
              : plan.label} />
          </span>
          {onGoWorkspace && <Button size="small" onClick={() => onGoWorkspace()}>Lập kế hoạch</Button>}
        </div>
      )}
      {insights?.logMissing > 0 && (
        <div className="pov-alert-line">
          <span>
            <b>{insights.logMissing}</b> lượt công việc chưa có nhật ký
            <HintIcon text="14 ngày qua: ngày có người trên lưới mà chưa có ghi chú / ảnh / Đã làm. Không bắt buộc, chỉ để nhắc." />
          </span>
          {onGoLog && <Button size="small" onClick={onGoLog}>Mở nhật ký</Button>}
        </div>
      )}
      {any && (
        <ProjectAttentionPanel
          insights={insights}
          group={group || defaultGroup}
          onGroupChange={onGroupChange}
          onOpenTask={onOpenTask}
          hideAlerts
          hideZero
          maxHeight={300}
        />
      )}
    </Card>
  )
}

/** 2b. Hôm nay — ai ở công trình, Công việc theo kế hoạch hôm nay, đã có nhật ký N/M */
const TodayCard = ({ overview, onGoLog, onGoStaffing }) => {
  const l = overview.labor
  const t = overview.today || { tasks: [], logged: 0, total: 0 }
  const allLogged = t.total > 0 && t.logged === t.total
  return (
    <Card
      size="small"
      className="pov-card"
      title={<span className="pov-card-title"><EnvironmentOutlined /> Hôm nay {fmt(t.date, 'DD/MM')}</span>}
      extra={t.total > 0 ? (
        <Tooltip title="Công việc hôm nay đã có ghi chú / ảnh / % / Đã làm trong nhật ký">
          <StatusTag tone={allLogged ? 'success' : t.logged ? 'info' : 'warning'}>Nhật ký {t.logged}/{t.total}</StatusTag>
        </Tooltip>
      ) : null}
    >
      <div className="pov-today-people">
        {l.today_count
          ? <><b>{l.today_count} người</b> tại công trình: {l.today_names.join(', ')}</>
          : <>Không có ai trên lưới hôm nay{l.next_work_date ? ` · lịch kế tiếp ${fmt(l.next_work_date, 'dddd DD/MM')}` : ''}</>}
      </div>
      {t.tasks.length === 0 ? (
        <div className="pov-muted pov-today-empty">Hôm nay không có công việc theo kế hoạch.</div>
      ) : (
        <ul className="pov-today-list">
          {t.tasks.map((r) => {
            const behind = r.planned != null && r.planned - r.progress > 5
            return (
              <li key={r.id}>
                <span className={`pov-log-dot${r.has_log ? ' is-done' : ''}`} title={r.has_log ? 'Đã có nhật ký hôm nay' : 'Chưa có nhật ký hôm nay'} />
                <span className="pov-today-main">
                  <span className="pov-today-name">{r.name}</span>
                  <span className="pov-muted">
                    {[r.phase, r.people.length ? r.people.join(', ') : 'chưa có người trên lưới'].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <span className="pov-today-pct">
                  <ProgressCompare actual={r.progress} planned={r.planned} tone={behind ? 'warning' : r.progress >= 100 ? 'success' : 'info'} />
                  <span className={behind ? 'is-behind' : ''}>
                    {r.progress}%{r.planned != null ? ` / KH ${r.planned}%` : ''}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <div className="pov-card-foot">
        <span className="pov-muted">
          Tuần này {formatPersonDays(l.week_days)} công · đã xếp sắp tới {formatPersonDays(l.upcoming_days)} công
          <HintIcon text="Ngày công theo lưới Phân công: cả ngày = 1, ca sáng / chiều = 0,5; một người tối đa 1 công / ngày." />
        </span>
        <span className="pov-foot-actions">
          {onGoLog && <Button size="small" type="link" icon={<BookOutlined />} onClick={onGoLog}>Nhật ký</Button>}
          {onGoStaffing && <Button size="small" type="link" icon={<UsergroupAddOutlined />} onClick={onGoStaffing}>Lưới phân công</Button>}
        </span>
      </div>
    </Card>
  )
}

/** 3. Tiến độ theo giai đoạn — tỉ trọng, thực tế vs kế hoạch, tình trạng, việc xong; dòng tổng cả dự án */
const PhasesCard = ({ overview, onFilterWorkspace }) => {
  const rows = overview.phases || []
  const h = overview.health
  const tasks = overview.tasks
  const states = (tasks.states || []).filter((s) => s.count > 0)
  const hint = (
    <>
      <div><b>Tỉ trọng</b>: phần của giai đoạn trong % cả dự án (theo trọng số / giờ công / số ngày như cách tính tiến độ) — giai đoạn ngắn xong 100% chỉ góp ít vào cả dự án.</div>
      <div><b>Thanh</b>: phần tô = thực tế, vạch = kế hoạch tới hôm nay.</div>
      <div><b>Việc xong</b>: đếm công việc lá (việc cha chỉ là nhóm).</div>
    </>
  )
  return (
    <Card
      size="small"
      className="pov-card"
      title={<span className="pov-card-title"><ProjectOutlined /> Tiến độ theo giai đoạn <HintIcon text={hint} /></span>}
    >
      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có giai đoạn" />
      ) : (
        <div className="pov-phases" role="table" aria-label="Tiến độ theo giai đoạn">
          <div className="pov-phase is-head" role="row">
            <span role="columnheader">Giai đoạn</span>
            <span role="columnheader" className="is-num">Tỉ trọng</span>
            <span role="columnheader">Thực tế · kế hoạch</span>
            <span role="columnheader">Tình trạng</span>
            <span role="columnheader" className="is-num">Việc xong</span>
            <span role="columnheader">Kết thúc</span>
          </div>
          {rows.map((ph) => (
            <div key={ph.id ?? 'loose'} className="pov-phase" role="row">
              <span role="cell" className="pov-phase-name">{ph.name}</span>
              <span role="cell" className="is-num pov-muted">{ph.share != null ? `${Math.round(ph.share)}%` : '—'}</span>
              <span role="cell" className="pov-phase-bar">
                {ph.actual == null ? <span className="pov-muted">—</span> : (
                  <>
                    <ProgressCompare actual={ph.actual} planned={ph.planned} tone={barTone(ph.verdict.tone)} />
                    <span className="pov-phase-pct">{ph.actual}%</span>
                  </>
                )}
              </span>
              <span role="cell"><StatusTag tone={ph.verdict.tone}>{ph.verdict.label}</StatusTag></span>
              <span role="cell" className="is-num">
                {ph.tasks_done}/{ph.tasks_total}
                {ph.tasks_overdue > 0 && <span className="pov-overdue-count">{ph.tasks_overdue} trễ</span>}
              </span>
              <span role="cell">{fmt(ph.finish_date, 'DD/MM/YY')}</span>
            </div>
          ))}
          <div className="pov-phase is-total" role="row">
            <span role="cell" className="pov-phase-name">Cả dự án</span>
            <span role="cell" className="is-num pov-muted">100%</span>
            <span role="cell" className="pov-phase-bar">
              <ProgressCompare actual={h.actual} planned={h.planned} tone={barTone(h.verdict.tone)} />
              <span className="pov-phase-pct">{h.actual}%</span>
            </span>
            <span role="cell" className="pov-muted">KH {h.planned}%</span>
            <span role="cell" className="is-num">{(tasks.states || []).find((s) => s.key === 'done')?.count ?? 0}/{tasks.total}</span>
            <span role="cell">{fmt(h.end_date, 'DD/MM/YY')}</span>
          </div>
        </div>
      )}
      {states.length > 0 && (
        <div className="pov-state-chips">
          {states.map((s) => (
            <button
              key={s.key}
              type="button"
              disabled={!onFilterWorkspace}
              onClick={() => onFilterWorkspace?.(s.key)}
              title="Xem trên Bảng tiến độ"
            >
              <span className="pov-dot" style={{ background: TONE[TASK_STATE_META[s.key].tone].color }} />
              {s.label} <b>{s.count}</b>
            </button>
          ))}
        </div>
      )}
    </Card>
  )
}

/** 4. Nhật ký gần đây — từ nhật ký công trình (Công việc × ngày), gom theo ngày */
const RecentLogCard = ({ overview, onGoLog }) => {
  const days = overview.recent_log?.days || []
  return (
    <Card
      size="small"
      className="pov-card"
      title={<span className="pov-card-title"><BookOutlined /> Nhật ký gần đây <span className="pov-muted">7 ngày</span></span>}
      extra={onGoLog ? <Button type="link" size="small" onClick={onGoLog}>Mở tab Nhật ký</Button> : null}
    >
      {days.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="7 ngày qua chưa có nhật ký" />
      ) : (
        <div className="pov-log">
          {days.map((d) => (
            <div key={d.date} className="pov-log-day">
              <div className="pov-log-date">{dayLabel(d.date, overview.as_of)}</div>
              <ul>
                {d.items.map((it) => (
                  <li key={it.task_id}>
                    <div className="pov-log-head">
                      <span className="pov-today-name">{it.task_name}</span>
                      {it.progress && it.progress.after != null && (
                        <span className="pov-log-chip">
                          {it.progress.before != null && it.progress.before !== it.progress.after
                            ? `${it.progress.before}% → ${it.progress.after}%` : `${it.progress.after}%`}
                        </span>
                      )}
                      {it.done && <span className="pov-log-chip is-done"><CheckCircleFilled /> Đã làm</span>}
                      {it.photos > 0 && <span className="pov-log-chip"><CameraOutlined /> {it.photos}</span>}
                      {it.by && <span className="pov-muted">· {it.by}</span>}
                    </div>
                    {it.text && <div className="pov-log-text">{it.text}</div>}
                  </li>
                ))}
                {d.general && (
                  <li>
                    <div className="pov-log-head">
                      <span className="pov-today-name">Ghi chú chung công trình</span>
                      {d.general.photos > 0 && <span className="pov-log-chip"><CameraOutlined /> {d.general.photos}</span>}
                    </div>
                    {d.general.text && <div className="pov-log-text">{d.general.text}</div>}
                  </li>
                )}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

/** Nhân lực chi tiết — trong mục thu gọn */
const LaborDetail = ({ overview, onGoTeam }) => {
  const l = overview.labor
  return (
    <div>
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
          <span className="pov-metric-label">Người đã có tên trên lưới</span>
          <span className="pov-metric-value is-muted">{l.people}</span>
        </div>
      </div>
      <div className="pov-muted" style={{ marginTop: 6 }}>
        {l.peak_date ? `Đông nhất ${formatPersonDays(l.peak_days)} công ngày ${fmt(l.peak_date, 'DD/MM')}.` : ''}
        {onGoTeam && <Button type="link" size="small" onClick={onGoTeam}>Xem tab Nhân sự</Button>}
      </div>
    </div>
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
 * Tab Tổng quan (làm lại 2026-12-06, chủ app chốt): Tình hình dự án → Cần xử lý | Hôm nay →
 * Tiến độ theo giai đoạn (+ tỉ trọng, dòng cả dự án) → Nhật ký gần đây → mục thu gọn.
 * Số liệu: GET /projects/:id/overview/ (một nguồn). Diễn giải nằm sau dấu «?».
 */
const ProjectOverviewTab = ({
  project,
  overview,
  insights,
  stats,
  onGoWorkspace,
  onGoStaffing,
  onGoTeam,
  onGoLog,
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

  return (
    <div className="pov">
      <HealthCard project={project} overview={overview} onGoWorkspace={onGoWorkspace} onGoStaffing={onGoStaffing} />

      <div className="pov-grid">
        <AttentionCard
          insights={insights}
          group={attentionGroup}
          defaultGroup={defaultGroup}
          onGroupChange={setAttentionGroup}
          onOpenTask={onOpenTask}
          onGoWorkspace={onGoWorkspace}
          onGoLog={onGoLog}
        />
        <TodayCard overview={overview} onGoLog={onGoLog} onGoStaffing={onGoStaffing} />
      </div>

      <PhasesCard overview={overview} onFilterWorkspace={onFilterWorkspace} />

      <RecentLogCard overview={overview} onGoLog={onGoLog} />

      <Collapse
        className="pov-collapse"
        items={[
          { key: 'info', label: 'Thông tin dự án', children: <InfoTable project={project} /> },
          { key: 'labor', label: 'Nhân lực chi tiết (ngày công)', children: <LaborDetail overview={overview} onGoTeam={onGoTeam} /> },
          {
            key: 'activity',
            label: 'Lịch sử thao tác 30 ngày (ảnh, sửa / thêm công việc)',
            children: <ActivityFeed events={overview.activity} limit={isMobile ? 6 : 10} />,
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
