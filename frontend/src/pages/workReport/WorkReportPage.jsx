import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Card, Empty, Progress, Segmented, Spin, Table, Tabs, Tag, Typography } from 'antd'
import { SendOutlined } from '@ant-design/icons'
import { Link, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { ExportMenu, HintIcon, PageToolbar, ReloadButton, TabLabel } from '../../components/ui'
import FilterBar from '../../components/filters/FilterBar'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useModulePermission } from '../../hooks/useModulePermission'
import { useAuthStore } from '../../store/authStore'
import { TONE } from '../../theme'
import { sourcePagePath } from '../../utils/workLinks'
import {
  ALL_KIND_KEYS,
  INSIGHT_TONE,
  KIND_LABEL,
  MANPOWER_DAYS_COLUMNS,
  MANPOWER_HINT,
  MANPOWER_KIND_COLUMNS,
  MANPOWER_LEAD_COLUMNS,
  PLAN_COLUMNS,
  PLAN_HINT,
  PLAN_LATE_COLUMNS,
  REPORT_KINDS,
  SUMMARY_HINTS,
  attentionTotals,
  blockFacts,
  compareDelta,
  defaultPeriod,
  extraPresets,
  fmtDateTime,
  keyFacts,
  maintenanceSiteRows,
  parseKinds,
  parsePeriod,
  periodText,
  planRows,
  previousText,
  progressRows,
  quickKeyOf,
  quickPeriods,
  summaryRows,
} from './reportModel'
import { exportWorkReportExcel, printWorkReport } from './reportExport'
import AutoSendDrawer from './AutoSendDrawer'
import './workReport.css'

const { Text } = Typography
const PROGRESS_SHOWN = 15
const SITE_LIMIT = 15
const PLAN_LATE_SHOWN = 10
const BUCKET_TAG = { pending: 'default', doing: 'processing', done: 'success', overdue: 'error', upcoming: 'default' }
// Không chồng nhau (chủ app chốt 2026-12-10): Tổng = Đã xong + Đang làm + Lên lịch + Quá hạn, tại cuối kỳ
const SEGMENTS = [
  { key: 'done', label: 'Đã xong', tone: 'success' },
  { key: 'doing', label: 'Đang làm', tone: 'info' },
  { key: 'pending', label: 'Lên lịch', tone: 'neutral' },
  { key: 'overdue', label: 'Quá hạn', tone: 'danger' },
]

const fmtNum = (n) => (n == null ? 0 : Number(n).toLocaleString('vi-VN'))
const num = (v, tone) => (
  <span style={v && tone ? { color: TONE[tone].color, fontWeight: 600 } : undefined}>{v ?? 0}</span>
)

/** Bảng antd từ cột dùng chung với file xuất (`get` / `format`). */
function SimpleTable({ columns, rows, rowKey = 'key', render = {} }) {
  const cols = columns.map((c) => ({
    title: c.label,
    dataIndex: c.key,
    align: c.align,
    render: (v, r) => (render[c.key] ? render[c.key](v, r) : c.get ? c.get(r) : c.format ? c.format(v, r) : v),
  }))
  return (
    <Table size="small" rowKey={rowKey} pagination={false} columns={cols} dataSource={rows} scroll={{ x: 'max-content' }} />
  )
}

// ---------------------------------------------------------------------------
// 1. Thẻ điểm theo loại việc
// ---------------------------------------------------------------------------

function Delta({ cur, prev, goodWhenUp = null, suffix = '' }) {
  const d = compareDelta(cur, prev, goodWhenUp)
  // Kỳ trước = 0 (chưa có dữ liệu) thì «↑228» không nói lên điều gì → ẩn.
  if (!d || d.diff === 0 || (!suffix && !Number(d.prev))) return null
  return (
    <span
      className="wr-delta"
      title={`Kỳ trước: ${d.prev}${suffix} → kỳ này: ${cur}${suffix}`}
      style={d.tone !== 'neutral' ? { color: TONE[d.tone].color } : undefined}
    >
      {d.diff > 0 ? '↑' : '↓'}{Math.abs(d.diff)}{suffix}
    </span>
  )
}

function StatusBar({ row }) {
  const total = (row.pending || 0) + (row.doing || 0) + (row.done || 0) + (row.overdue || 0)
  return (
    <>
      <div className="wr-bar" aria-hidden>
        {total > 0 && SEGMENTS.map((s) => (row[s.key] ? (
          <span key={s.key} style={{ width: `${(row[s.key] * 100) / total}%`, background: TONE[s.tone].color }} />
        ) : null))}
      </div>
      <div className="wr-legend">
        {SEGMENTS.map((s) => (
          <span key={s.key}>
            <i style={{ background: TONE[s.tone].color }} />
            {s.label} <strong>{row[s.key] ?? 0}</strong>
          </span>
        ))}
      </div>
    </>
  )
}

function ScoreCard({ row, block, onOpen }) {
  if (row.noAccess) {
    return (
      <div className="wr-score is-muted">
        <div className="wr-score__head">{row.label}</div>
        <Text type="secondary">Bạn không có quyền xem {row.label}.</Text>
      </div>
    )
  }
  const facts = keyFacts(row.kind, block).slice(0, 2)
  return (
    <div
      role="button"
      tabIndex={0}
      className="wr-score"
      title={`Xem chi tiết ${row.label}`}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
      style={row.overdue ? { borderTopColor: TONE.danger.color } : undefined}
    >
      <div className="wr-score__head">
        <span>{row.label}</span>
      </div>
      <div className="wr-score__main">
        <span className="wr-score__total">{fmtNum(row.total)}</span>
        <Delta cur={row.total} prev={row.prev?.total} />
        <span className="wr-score__caption">{row.unit} trong kỳ</span>
      </div>
      <StatusBar row={row} />
      <div className="wr-score__kpis">
        <div>
          <span className="wr-score__label">Từ trước</span>
          <strong>{row.carried ?? 0}</strong>
        </div>
        <div>
          <span className="wr-score__label">Đúng hạn</span>
          <strong>{row.onTimeRate == null ? '—' : `${row.onTimeRate}%`}</strong>
          <Delta cur={row.onTimeRate} prev={row.prev?.on_time_rate} goodWhenUp suffix="%" />
        </div>
      </div>
      {facts.length > 0 && (
        <ul className="wr-score__facts">
          {facts.map((f) => (
            <li key={f.text} style={f.tone ? { color: TONE[f.tone].color } : undefined}>{f.text}</li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// 2. Nhận xét + Việc cần chú ý
// ---------------------------------------------------------------------------

function InsightsCard({ items, revenue }) {
  return (
    <Card
      size="small"
      className="wr-panel"
      title={(
        <span>
          Nhận xét
          <HintIcon text="Máy tự viết theo luật cố định từ đúng các số trên báo cáo (không dùng AI): đổi nhiều so kỳ trước, quá hạn, chậm tiến độ, trễ kế hoạch gốc." />
        </span>
      )}
    >
      {items?.length ? (
        <ul className="wr-insights">
          {items.map((it) => (
            <li key={it.text}>
              <span className="wr-insights__dot" style={{ background: TONE[INSIGHT_TONE[it.tone] || 'info'].color }} />
              {it.text}
            </li>
          ))}
        </ul>
      ) : (
        <Text type="secondary">Không có điểm nổi bật trong kỳ.</Text>
      )}
      {revenue && (
        <div className="wr-revenue">
          Doanh thu sửa chữa ghi nhận trong kỳ: <strong>{Math.round(revenue.total || 0).toLocaleString('vi-VN')} đ</strong>
        </div>
      )}
    </Card>
  )
}

function attentionPath(item) {
  return item.path || sourcePagePath({ kind: item.kind, id: item.id })
}

function AttentionCard({ data }) {
  const totals = attentionTotals(data)
  const sum = totals.reduce((s, t) => s + t.count, 0)
  return (
    <Card
      size="small"
      className="wr-panel"
      title={(
        <span>
          Việc cần chú ý{sum ? ` · ${sum}` : ''}
          <HintIcon text="Việc quá hạn / chậm tiến độ tại lúc lập báo cáo. Nặng nhất trước, mỗi loại việc có vấn đề giữ ít nhất 2 dòng; bảo trì gom theo công trình. Bấm để mở phiếu." />
        </span>
      )}
      extra={totals.length > 1 ? (
        <span className="wr-attn__totals">
          {totals.map((t) => <span key={t.key}>{t.label} <strong>{t.count}</strong></span>)}
        </span>
      ) : null}
    >
      {data.attention?.length ? (
        <div className="wr-attn">
          {data.attention.map((a, idx) => {
            const path = attentionPath(a)
            return (
              <div key={`${a.kind}-${a.id ?? a.title}-${a.site}-${idx}`} className="wr-attn__row">
                <span className="wr-attn__bar" style={{ background: a.severity ? TONE.danger.color : TONE.warning.color }} />
                <div className="wr-attn__main">
                  <div className="wr-attn__title">
                    <span className="wr-attn__kind">{a.kind_label}</span>
                    {path ? <Link to={path}>{a.site || a.title}</Link> : (a.site || a.title)}
                    {a.site && a.title ? <Text type="secondary"> · {a.title}</Text> : null}
                  </div>
                  <div className="wr-attn__reason">
                    <span style={{ color: a.severity ? TONE.danger.color : TONE.warning.color }}>{a.reason}</span>
                    {a.leader ? <Text type="secondary"> · {a.leader}</Text> : null}
                  </div>
                </div>
              </div>
            )
          })}
          {sum > data.attention.length && (
            <Text type="secondary" className="wr-more">… còn {sum - data.attention.length} việc khác (xem từng tab bên dưới / file Excel)</Text>
          )}
        </div>
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc quá hạn / chậm tiến độ" />
      )}
    </Card>
  )
}

// ---------------------------------------------------------------------------
// 3. Chi tiết theo loại việc (tab)
// ---------------------------------------------------------------------------

/** Bảng % thực tế vs kế hoạch (Hạng mục nhỏ đang thi công / Dự án đang thực hiện). */
function ProgressList({ kind, rows }) {
  const list = progressRows(kind, rows)
  if (!list.length) return null
  const shown = list.slice(0, PROGRESS_SHOWN)
  return (
    <div className="wr-list">
      <div className="wr-subtitle">
        {kind === 'construction' ? 'Tiến độ hạng mục đang thi công' : 'Tiến độ dự án đang thực hiện'}
        <HintIcon text="% thực tế do người phụ trách cập nhật; vạch đen = kế hoạch tới hôm nay. Cam = chậm hơn kế hoạch quá 5%, đỏ = quá hạn." />
      </div>
      {shown.map((r) => {
        const late = r.timing === 'Quá hạn'
        const behind = kind === 'construction' ? !!r.behind : r.verdict === 'Chậm'
        const color = late ? TONE.danger.color : behind ? TONE.warning.color : TONE.info.color
        const path = sourcePagePath({ kind, id: r.id })
        const name = kind === 'project' ? `${r.code || ''} · ${r.name || ''}` : r.name
        const noPercent = kind === 'construction' && r.percent == null
        return (
          <div key={r.id} className="wr-row">
            <div className="wr-row__name">
              {path ? <Link to={path}>{name}</Link> : name}
              <Text type="secondary" className="wr-row__sub">
                {[kind === 'construction' ? r.site : r.manager, kind === 'construction' ? r.leader : null].filter(Boolean).join(' · ')}
              </Text>
            </div>
            <div className="wr-row__bar">
              {noPercent ? (
                <Text type="secondary">Chưa cập nhật %</Text>
              ) : (
                <div className="wr-track">
                  <Progress percent={r.percent ?? 0} size="small" strokeColor={color} showInfo={false} />
                  {r.planned != null && <span className="wr-track__plan" style={{ left: `${Math.min(100, r.planned)}%` }} />}
                </div>
              )}
            </div>
            <div className="wr-row__num">
              {!noPercent && <strong style={{ color }}>{r.percent ?? 0}%</strong>}
              <Text type="secondary"> / KH {r.planned == null ? '—' : `${r.planned}%`}</Text>
              {late && <Tag color="error" className="wr-row__tag">Quá hạn</Tag>}
              {!late && kind === 'project' && r.verdict && r.verdict !== 'Đúng tiến độ' && (
                <Tag className="wr-row__tag">{r.verdict}</Tag>
              )}
            </div>
          </div>
        )
      })}
      {list.length > shown.length && (
        <Text type="secondary" className="wr-more">… và {list.length - shown.length} việc khác (xem đủ trong file Excel)</Text>
      )}
    </div>
  )
}

/** Bảo trì theo công trình: đợt đã làm / đến hạn trong kỳ, trạng thái, quá hạn. */
function MaintenanceSites({ rows }) {
  const list = maintenanceSiteRows(rows)
  if (!list.length) return null
  const shown = list.slice(0, SITE_LIMIT)
  return (
    <div className="wr-list">
      <div className="wr-subtitle">Theo công trình</div>
      {shown.map((r) => (
        <div key={r.building_id || r.site} className="wr-row">
          <div className="wr-row__name">
            {r.building_id ? <Link to={`/buildings/${r.building_id}/activity?kind=maintenance`}>{r.site}</Link> : r.site}
            <Text type="secondary" className="wr-row__sub">{[r.systems, r.leader].filter(Boolean).join(' · ')}</Text>
          </div>
          <div className="wr-row__bar">
            <Text type="secondary">
              {r.bucket === 'upcoming' ? `${r.upcoming} đợt sắp tới` : `Đợt đã làm ${r.progress}`}
              {r.bucket !== 'upcoming' && r.upcoming ? ` · ${r.upcoming} sắp tới` : ''}
            </Text>
          </div>
          <div className="wr-row__num">
            <Tag color={BUCKET_TAG[r.bucket]} className="wr-row__tag">{r.status}</Tag>
            {r.timing === 'Quá hạn' && <Tag color="error" className="wr-row__tag">Quá hạn</Tag>}
            {r.timing === 'Trễ' && <Tag color="warning" className="wr-row__tag">Trễ</Tag>}
          </div>
        </div>
      ))}
      {list.length > shown.length && (
        <Text type="secondary" className="wr-more">… và {list.length - shown.length} công trình khác (xem đủ trong file Excel)</Text>
      )}
    </div>
  )
}

function KindDetail({ kind, block }) {
  if (!block) return <Text type="secondary">Bạn không có quyền xem {KIND_LABEL[kind]}.</Text>
  const facts = blockFacts(kind, block)
  const tops = block.top_sites || []
  return (
    <div className="wr-detail">
      <div className="wr-facts">
        {facts.map(([label, value]) => (
          <div key={label} className="wr-fact">
            <span className="wr-fact__label">{label}</span>
            <span className="wr-fact__value">{value ?? 0}</span>
          </div>
        ))}
      </div>
      <div className="wr-detail__lists">
        {(kind === 'construction' || kind === 'project') && <ProgressList kind={kind} rows={block.rows} />}
        {kind === 'maintenance' && <MaintenanceSites rows={block.rows} />}
        {tops.length > 0 && (
          <div className="wr-list wr-tops">
            <div className="wr-subtitle">Công trình phát sinh nhiều nhất</div>
            {tops.map((t) => (
              <div key={t.name} className="wr-tops__row">
                <span>{t.name}</span>
                <strong>{t.count}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

function planLatePath(r) {
  if (r.kind === 'project') return r.id ? `/projects/${r.id}?tab=staffing${r.task_id ? `&task=${r.task_id}` : ''}` : null
  return sourcePagePath({ kind: r.kind, id: r.id })
}

function PlanPanel({ plan }) {
  const rows = planRows({ plan })
  const late = plan.rows || []
  if (!rows.some((r) => r.total)) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={plan.cutoff
          ? `Chưa có việc nào đến hạn trong kỳ theo kế hoạch gốc (áp dụng từ ${dayjs(plan.cutoff).format('DD/MM/YYYY')})`
          : 'Chưa có việc nào đến hạn trong kỳ theo kế hoạch gốc'}
      />
    )
  }
  return (
    <>
      <div className="wr-note">{PLAN_HINT}</div>
      <SimpleTable
        columns={PLAN_COLUMNS}
        rows={rows}
        render={{ late_team: (v) => num(v, 'danger'), overdue: (v) => num(v, 'danger'), late_excused: (v) => num(v, 'warning') }}
      />
      {late.length > 0 && (
        <>
          <div className="wr-subtitle">Việc trễ / đang quá hạn ({plan.late_total})</div>
          <SimpleTable
            columns={PLAN_LATE_COLUMNS}
            rows={late.slice(0, PLAN_LATE_SHOWN)}
            rowKey={(r) => `${r.kind}-${r.task_id || r.id}`}
            render={{
              title: (v, r) => {
                const path = planLatePath(r)
                return path ? <Link to={path}>{v}</Link> : v
              },
            }}
          />
          {plan.late_total > PLAN_LATE_SHOWN && (
            <Text type="secondary" className="wr-more">… và {plan.late_total - PLAN_LATE_SHOWN} việc khác (xem trong file Excel)</Text>
          )}
        </>
      )}
    </>
  )
}

function ManpowerPanel({ mp }) {
  return (
    <>
      <div className="wr-note">{MANPOWER_HINT}</div>
      <SimpleTable columns={MANPOWER_KIND_COLUMNS} rows={mp.by_kind} rowKey="kind" />
      <div className="wr-two">
        <div>
          <div className="wr-subtitle">Phụ trách nhiều việc nhất</div>
          {mp.top_leads.length
            ? <SimpleTable columns={MANPOWER_LEAD_COLUMNS} rows={mp.top_leads} rowKey="user_id" />
            : <Text type="secondary">Chưa có</Text>}
        </div>
        <div>
          <div className="wr-subtitle">Nhiều ngày công nhất</div>
          {mp.top_days.length
            ? <SimpleTable columns={MANPOWER_DAYS_COLUMNS} rows={mp.top_days} rowKey="user_id" />
            : <Text type="secondary">Chưa có</Text>}
        </div>
      </div>
    </>
  )
}

function DetailTabs({ data, summary, activeKey, onChange }) {
  const items = summary.map((r) => ({
    key: r.kind,
    label: <TabLabel label={r.label} count={r.overdue || null} tone={r.overdue ? 'danger' : 'neutral'} />,
    children: <KindDetail kind={r.kind} block={data.blocks?.[r.kind]} />,
  }))
  const plan = data.plan
  if (plan) {
    const late = Object.values(plan.by_kind || {}).reduce((s, c) => s + (c.late_team || 0) + (c.overdue || 0), 0)
    items.push({
      key: 'plan',
      label: <TabLabel label="Kế hoạch gốc" count={late || null} tone={late ? 'warning' : 'neutral'} />,
      children: <PlanPanel plan={plan} />,
    })
  }
  if (data.can_manpower && data.manpower) {
    items.push({
      key: 'manpower',
      label: <TabLabel label="Nhân lực" count={`${fmtNum(data.manpower.total_days)} công`} />,
      children: <ManpowerPanel mp={data.manpower} />,
    })
  }
  const active = items.some((i) => i.key === activeKey) ? activeKey : items[0]?.key
  return (
    <Card size="small" className="wr-panel" title="Chi tiết">
      <Tabs size="small" activeKey={active} onChange={onChange} items={items} />
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Trang
// ---------------------------------------------------------------------------

/**
 * Báo cáo tổng hợp công việc cho lãnh đạo (`/work-report`, module `work_report`).
 * Từ trên xuống: thẻ điểm theo loại việc → Nhận xét | Việc cần chú ý → Chi tiết (tab). Xuất PDF / In / Excel.
 */
// Báo cáo đã xem trong phiên (theo kỳ + loại việc) — quay lại trang / đổi qua lại kỳ hiện ngay, không chờ API.
const recentReports = new Map()
const RECENT_MAX = 6
function rememberReport(key, value) {
  recentReports.delete(key)
  recentReports.set(key, value)
  if (recentReports.size > RECENT_MAX) recentReports.delete(recentReports.keys().next().value)
}

export default function WorkReportPage() {
  const isMobile = useIsMobile()
  const { canEdit: canEditBot } = useModulePermission('work_report')
  const [botOpen, setBotOpen] = useState(false)
  const user = useAuthStore((s) => s.user)
  const userName = user?.full_name || user?.username || ''
  const [params, setParams] = useSearchParams()
  const period = useMemo(
    () => parsePeriod(params.get('from'), params.get('to')) || defaultPeriod(),
    [params],
  )
  const kinds = useMemo(() => parseKinds(params.get('kinds')), [params])
  const presets = useMemo(() => extraPresets(), [])
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [tab, setTab] = useState(null)
  const reqRef = useRef(0)
  const detailRef = useRef(null)

  const from = period.start.format('YYYY-MM-DD')
  const to = period.end.format('YYYY-MM-DD')
  const kindsKey = kinds.join(',')

  // fresh = nút Làm mới: bỏ qua bản lưu tạm ở máy chủ (cache_ttl=0).
  const load = useCallback(async (fresh = false) => {
    const req = ++reqRef.current
    const cacheKey = `${user?.id}|${from}|${to}|${kindsKey}`
    const seen = recentReports.get(cacheKey)
    // Đã xem kỳ này trong phiên → hiện ngay, tải bản mới ở nền (Spin nhỏ trên nội dung)
    if (seen && !fresh) setData(seen)
    setLoading(true)
    setError(null)
    try {
      const res = await api.get('/work-report/', {
        params: { from, to, kinds: kindsKey, ...(fresh ? { cache_ttl: 0 } : {}) },
      })
      rememberReport(cacheKey, res.data)
      if (req === reqRef.current) setData(res.data)
    } catch (e) {
      if (req === reqRef.current) setError(e?.response?.data?.detail || 'Không tải được báo cáo.')
    } finally {
      if (req === reqRef.current) setLoading(false)
    }
  }, [from, to, kindsKey, user?.id])

  useEffect(() => { load() }, [load])

  const update = (patch) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)))
    setParams(next, { replace: true })
  }

  const setPeriod = (p) => {
    const v = p || defaultPeriod()
    update({ from: dayjs(v.start).format('YYYY-MM-DD'), to: dayjs(v.end).format('YYYY-MM-DD') })
  }

  const toggleKind = (key) => {
    if (key === 'all') return update({ kinds: null })
    const all = kinds.length === ALL_KIND_KEYS.length
    let next
    if (all) next = [key]
    else if (kinds.includes(key)) next = kinds.filter((k) => k !== key)
    else next = [...kinds, key]
    if (!next.length || next.length === ALL_KIND_KEYS.length) return update({ kinds: null })
    return update({ kinds: ALL_KIND_KEYS.filter((k) => next.includes(k)).join(',') })
  }

  const run = async (fn) => {
    if (!data) return
    setExporting(true)
    try {
      await fn()
    } finally {
      setExporting(false)
    }
  }

  const exportItems = [
    { key: 'pdf', label: 'PDF tóm tắt (1–2 trang)', onClick: () => run(() => printWorkReport({ data, period, userName, mode: 'pdf' })) },
    { key: 'print', label: 'In tóm tắt', onClick: () => run(() => printWorkReport({ data, period, userName, mode: 'print' })) },
    { key: 'excel', label: 'Excel (tóm tắt + danh sách đầy đủ)', onClick: () => run(() => exportWorkReportExcel({ data, period, userName })) },
  ]

  const openDetail = (key) => {
    setTab(key)
    detailRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const summary = data ? summaryRows(data) : []
  const allSelected = kinds.length === ALL_KIND_KEYS.length

  return (
    <div className="wr-page">
      <PageToolbar
        left={(
          <div className="wr-kinds">
            <button type="button" className={`wr-kind${allSelected ? ' is-active' : ''}`} onClick={() => toggleKind('all')}>
              Tất cả
            </button>
            {REPORT_KINDS.map((k) => (
              <button
                key={k.key}
                type="button"
                className={`wr-kind${!allSelected && kinds.includes(k.key) ? ' is-active' : ''}`}
                onClick={() => toggleKind(k.key)}
              >
                {k.label}
              </button>
            ))}
          </div>
        )}
        right={(
          <>
            <ReloadButton onClick={() => load(true)} loading={loading} />
            <ExportMenu items={exportItems} loading={exporting} disabled={!data || loading} />
            {canEditBot ? (
              <Button icon={<SendOutlined />} onClick={() => setBotOpen(true)}>
                {isMobile ? 'Gửi tự động' : 'Gửi tự động qua bot'}
              </Button>
            ) : null}
          </>
        )}
      />
      <div className="wr-quick">
        <Segmented
          size={isMobile ? 'small' : 'middle'}
          value={quickKeyOf(period) || '__custom'}
          onChange={(key) => {
            const q = quickPeriods().find((x) => x.key === key)
            if (q) setPeriod(q)
          }}
          options={[
            ...quickPeriods().map((q) => ({ value: q.key, label: q.label })),
            ...(quickKeyOf(period) ? [] : [{ value: '__custom', label: 'Tùy chọn', disabled: true }]),
          ]}
        />
      </div>
      <FilterBar
        isMobile={isMobile}
        period={{ value: period, onChange: setPeriod, extraPresets: presets, allowClear: false }}
        summary={data ? `Lập lúc ${fmtDateTime(data.generated_at)}` : null}
      />

      {error && <Alert type="error" showIcon message={error} />}

      <Spin spinning={loading && !!data}>
        {!data && loading && <div className="wr-loading"><Spin /></div>}
        {data && (
          <div className="wr-body">
            <div className="wr-heading">
              <div className="wr-heading__title">
                Báo cáo {periodText(period).replace(/^Tháng/, 'tháng')}
                {quickKeyOf(period) === 'today' ? ` · tính đến ${dayjs(data.generated_at).format('HH:mm')}` : ''}
              </div>
              <div className="wr-heading__sub">
                {data.previous ? <>So với {previousText(data)}</> : 'Không so kỳ trước'}
                <HintIcon text={`${SUMMARY_HINTS.total} ${SUMMARY_HINTS.compare}`} />
              </div>
            </div>

            <div className="wr-scores" style={{ '--wr-cols': summary.length }}>
              {summary.map((r) => (
                <ScoreCard key={r.key} row={r} block={data.blocks?.[r.kind]} onOpen={() => openDetail(r.kind)} />
              ))}
            </div>

            <div className="wr-panels">
              <InsightsCard items={data.insights} revenue={data.blocks?.repair?.revenue} />
              <AttentionCard data={data} />
            </div>

            <div ref={detailRef}>
              <DetailTabs data={data} summary={summary} activeKey={tab} onChange={setTab} />
            </div>
          </div>
        )}
      </Spin>
      {canEditBot ? <AutoSendDrawer open={botOpen} onClose={() => setBotOpen(false)} isMobile={isMobile} /> : null}
    </div>
  )
}
