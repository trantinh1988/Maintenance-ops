import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Card, Empty, Progress, Segmented, Spin, Table, Tabs, Tag, Typography } from 'antd'
import { DownOutlined, RightOutlined, SendOutlined } from '@ant-design/icons'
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
  MANPOWER_HINT,
  MANPOWER_KIND_COLUMNS,
  STAFF_COLUMNS,
  STAFF_HINT,
  STAFF_TEAMS,
  PLAN_COLUMNS,
  PLAN_HINT,
  PLAN_LATE_COLUMNS,
  REPORT_KINDS,
  SUMMARY_HINTS,
  LIST_FILTERS,
  attentionTotals,
  compareDelta,
  defaultPeriod,
  extraPresets,
  detailFacts,
  fmtDateTime,
  listCounts,
  listRows,
  parseKinds,
  parsePeriod,
  periodText,
  planRows,
  previousText,
  quickKeyOf,
  quickPeriods,
  rowBucket,
  scoreParts,
  summaryRows,
} from './reportModel'
import { exportWorkReportExcel, printWorkReport } from './reportExport'
import AutoSendDrawer from './AutoSendDrawer'
import './workReport.css'

const { Text } = Typography
const LIST_SHOWN = 12
const INSIGHT_SHOWN = 5
const ATTN_SHOWN = 6
const PLAN_LATE_SHOWN = 10
const BUCKET_TAG = { pending: 'default', doing: 'processing', done: 'success', overdue: 'error', upcoming: 'default' }
const BUCKET_TONE = { pending: 'neutral', doing: 'info', done: 'success', overdue: 'danger', upcoming: 'neutral' }
const BUCKET_TEXT = { pending: 'Lên lịch', doing: 'Đang làm', done: 'Đã xong', overdue: 'Quá hạn', upcoming: 'Sắp tới' }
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
  const tip = SEGMENTS.map((sg) => `${sg.label}: ${row[sg.key] ?? 0}`).join(' · ')
  return (
    <div className="wr-bar" title={tip}>
      {total > 0 && SEGMENTS.map((sg) => (row[sg.key] ? (
        <span key={sg.key} style={{ width: `${(row[sg.key] * 100) / total}%`, background: TONE[sg.tone].color }} />
      ) : null))}
    </div>
  )
}

function ScoreCard({ row, onOpen }) {
  if (row.noAccess) {
    return (
      <div className="wr-score is-muted">
        <div className="wr-score__head">{row.label}</div>
        <Text type="secondary">Bạn không có quyền xem {row.label}.</Text>
      </div>
    )
  }
  const parts = scoreParts(row)
  const tone = row.overdue ? 'danger' : row.total ? 'info' : null
  return (
    <div
      role="button"
      tabIndex={0}
      className="wr-score"
      title={`Xem chi tiết ${row.label}`}
      onClick={onOpen}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } }}
      style={tone ? { borderTopColor: TONE[tone].color } : undefined}
    >
      <div className="wr-score__top">
        <span className="wr-score__head">{row.label}</span>
        <span className="wr-score__main">
          <span className="wr-score__total">{fmtNum(row.total)}</span>
          <Delta cur={row.total} prev={row.prev?.total} />
        </span>
      </div>
      <StatusBar row={row} />
      <div className="wr-score__parts">
        {parts.length ? parts.map((pt) => (
          <span key={pt.key} style={pt.tone === 'danger' ? { color: TONE.danger.color, fontWeight: 600 } : undefined}>
            {pt.count} {pt.label}{pt.note ? <span className="wr-score__note"> ({pt.note})</span> : null}
          </span>
        )) : <span>Không có {row.unit} nào trong kỳ</span>}
      </div>
      <div className="wr-score__foot">
        <span>
          Đúng hạn <strong>{row.onTimeRate == null ? '—' : `${row.onTimeRate}%`}</strong>
          <Delta cur={row.onTimeRate} prev={row.prev?.on_time_rate} goodWhenUp suffix="%" />
        </span>
        {row.carried ? <span>{row.carried} từ trước</span> : null}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// 2. Nhận xét + Việc cần chú ý
// ---------------------------------------------------------------------------

function ShowMore({ total, shown, onMore, unit = 'dòng' }) {
  if (total <= shown) return null
  return (
    <Button type="link" size="small" className="wr-more-btn" onClick={onMore}>
      Xem thêm {total - shown} {unit}
    </Button>
  )
}

function InsightsCard({ items }) {
  const [all, setAll] = useState(false)
  const list = items || []
  const shown = all ? list : list.slice(0, INSIGHT_SHOWN)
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
      {list.length ? (
        <ul className="wr-insights">
          {shown.map((it) => (
            <li key={it.text}>
              <span className="wr-insights__dot" style={{ background: TONE[INSIGHT_TONE[it.tone] || 'info'].color }} />
              {it.text}
            </li>
          ))}
        </ul>
      ) : (
        <Text type="secondary">Không có điểm nổi bật trong kỳ.</Text>
      )}
      <ShowMore total={list.length} shown={shown.length} onMore={() => setAll(true)} unit="nhận xét" />
    </Card>
  )
}

function attentionPath(item) {
  return item.path || sourcePagePath({ kind: item.kind, id: item.id })
}

function AttentionCard({ data }) {
  const totals = attentionTotals(data)
  const sum = totals.reduce((s, t) => s + t.count, 0)
  const [kind, setKind] = useState('all')
  const [limit, setLimit] = useState(ATTN_SHOWN)
  const all = data.attention || []
  const list = kind === 'all' ? all : all.filter((a) => a.kind === kind)
  const shown = list.slice(0, limit)
  const pick = (k) => { setKind(k); setLimit(ATTN_SHOWN) }
  return (
    <Card
      size="small"
      className="wr-panel"
      title={(
        <span>
          Việc cần chú ý{sum ? ` · ${sum}` : ''}
          <HintIcon text="Việc quá hạn / chậm tiến độ tại lúc lập báo cáo. Nặng nhất trước; bảo trì gom theo công trình. Bấm để mở phiếu. Danh sách đầy đủ ở từng tab bên dưới / file Excel." />
        </span>
      )}
    >
      {totals.length > 1 && (
        <div className="wr-chips">
          <button type="button" className={`wr-chip${kind === 'all' ? ' is-active' : ''}`} onClick={() => pick('all')}>
            Tất cả
          </button>
          {totals.map((t) => (
            <button key={t.key} type="button" className={`wr-chip${kind === t.key ? ' is-active' : ''}`} onClick={() => pick(t.key)}>
              {t.label} <strong>{t.count}</strong>
            </button>
          ))}
        </div>
      )}
      {shown.length ? (
        <div className="wr-attn">
          {shown.map((a, idx) => {
            const path = attentionPath(a)
            const color = a.severity ? TONE.danger.color : TONE.warning.color
            return (
              <div key={`${a.kind}-${a.id ?? a.title}-${a.site}-${idx}`} className="wr-attn__row">
                <span className="wr-attn__bar" style={{ background: color }} />
                <div className="wr-attn__main">
                  <div className="wr-attn__title">
                    {kind === 'all' && <span className="wr-attn__kind">{a.kind_label}</span>}
                    {path ? <Link to={path}>{a.site || a.title}</Link> : (a.site || a.title)}
                  </div>
                  <div className="wr-attn__reason">
                    <span style={{ color }}>{a.reason}</span>
                    {a.site && a.title ? <Text type="secondary"> · {a.title}</Text> : null}
                    {a.leader ? <Text type="secondary"> · {a.leader}</Text> : null}
                  </div>
                </div>
              </div>
            )
          })}
          <ShowMore total={list.length} shown={shown.length} onMore={() => setLimit((n) => n + 10)} unit="việc" />
          {kind === 'all' && sum > all.length && list.length <= shown.length && (
            <Text type="secondary" className="wr-more">Còn {sum - all.length} việc khác — xem từng tab bên dưới hoặc file Excel.</Text>
          )}
        </div>
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc quá hạn / chậm tiến độ" />
      )}
    </Card>
  )
}

// ---------------------------------------------------------------------------
// 3. Chi tiết theo loại việc (tab): dải số chính → danh sách theo nhóm → «Thông tin thêm»
// ---------------------------------------------------------------------------

function FactStrip({ items }) {
  return (
    <div className="wr-strip">
      {items.map((f) => (
        <div key={f.label} className="wr-strip__item">
          <span className="wr-strip__label">
            {f.label}
            {f.hint ? <HintIcon text={f.hint} /> : null}
          </span>
          <span className="wr-strip__value" style={f.tone ? { color: TONE[f.tone].color } : undefined}>{f.value}</span>
          {f.sub ? <span className="wr-strip__sub">{f.sub}</span> : null}
        </div>
      ))}
    </div>
  )
}

function MoreFacts({ facts, tops }) {
  const [open, setOpen] = useState(false)
  if (!facts.length && !tops.length) return null
  return (
    <div className="wr-morebox">
      <button type="button" className="wr-morebox__toggle" onClick={() => setOpen((v) => !v)}>
        {open ? <DownOutlined /> : <RightOutlined />} Thông tin thêm
      </button>
      {open && (
        <div className="wr-morebox__body">
          <div className="wr-facts">
            {facts.map(([label, value, tone]) => (
              <div key={label} className="wr-fact">
                <span className="wr-fact__label">{label}</span>
                <span className="wr-fact__value" style={tone ? { color: TONE[tone].color } : undefined}>{value ?? 0}</span>
              </div>
            ))}
          </div>
          {tops.length > 0 && (
            <div className="wr-tops">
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
      )}
    </div>
  )
}

const short = (v, withTime) => (v ? dayjs(v).format(withTime ? 'DD/MM HH:mm' : 'DD/MM') : '')

/** Một dòng danh sách: {title, path, sub, right (node), status} theo loại việc. */
function rowView(kind, r) {
  const path = kind === 'maintenance'
    ? (r.building_id ? `/buildings/${r.building_id}/activity?kind=maintenance` : null)
    : sourcePagePath({ kind, id: r.id })
  switch (kind) {
    case 'incident':
      return {
        path,
        title: r.site || r.code,
        sub: [r.code, r.system, r.leader].filter(Boolean).join(' · '),
        right: r.resolved_at ? `Xong ${short(r.resolved_at, true)}` : r.deadline ? `Hạn ${short(r.deadline, true)}` : '',
      }
    case 'repair':
      return {
        path,
        title: [r.code, r.title].filter(Boolean).join(' · '),
        sub: [r.site, r.leader].filter(Boolean).join(' · '),
        right: r.done_at ? `Xong ${short(r.done_at)}` : r.expected_return_date ? `Hẹn ${short(r.expected_return_date)}` : '',
      }
    case 'maintenance':
      return {
        path,
        title: r.site,
        sub: [r.systems, r.leader].filter(Boolean).join(' · '),
        right: r.bucket === 'upcoming' ? `${r.upcoming} đợt sắp tới` : `Đợt đã làm ${r.progress}`,
        note: r.note,
      }
    case 'construction':
      return { path, title: r.name, sub: [r.site, r.leader].filter(Boolean).join(' · '), progress: true }
    case 'project':
      return { path, title: [r.code, r.name].filter(Boolean).join(' · '), sub: r.manager || '', progress: true }
    default:
      return { path, title: r.name || r.code }
  }
}

function ProgressCell({ kind, r }) {
  const late = rowBucket(r) === 'overdue'
  const behind = kind === 'construction' ? !!r.behind : r.verdict === 'Chậm'
  if (kind === 'construction' && r.percent == null) {
    return <Text type="secondary" className="wr-row__muted">{r.step_label || 'Chưa cập nhật %'}</Text>
  }
  const color = late ? TONE.danger.color : behind ? TONE.warning.color : TONE.info.color
  return (
    <div className="wr-prog">
      <div className="wr-track">
        <Progress percent={r.percent ?? 0} size="small" strokeColor={color} showInfo={false} />
        {r.planned != null && <span className="wr-track__plan" style={{ left: `${Math.min(100, r.planned)}%` }} />}
      </div>
      <span className="wr-prog__num">
        <strong style={{ color }}>{r.percent ?? 0}%</strong>
        <Text type="secondary"> / KH {r.planned == null ? '—' : `${r.planned}%`}</Text>
      </span>
    </div>
  )
}

function WorkList({ kind, rows }) {
  const { counts, first } = useMemo(() => listCounts(rows), [rows])
  const [filter, setFilter] = useState(first)
  const [limit, setLimit] = useState(LIST_SHOWN)
  useEffect(() => { setFilter(first); setLimit(LIST_SHOWN) }, [first, rows])
  const list = useMemo(() => listRows(kind, rows, filter), [kind, rows, filter])
  if (!counts.all) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc nào trong kỳ" />
  const shown = list.slice(0, limit)
  const options = LIST_FILTERS
    .filter((f) => f.key === 'all' || counts[f.key])
    .map((f) => ({ value: f.key, label: `${f.label} ${counts[f.key] || 0}` }))
  return (
    <div className="wr-list">
      <div className="wr-list__bar">
        <Segmented size="small" value={filter} options={options} onChange={(v) => { setFilter(v); setLimit(LIST_SHOWN) }} />
      </div>
      {shown.map((r, i) => {
        const v = rowView(kind, r)
        const b = rowBucket(r)
        return (
          <div key={`${r.id ?? r.building_id ?? r.site}-${i}`} className="wr-row">
            <span className="wr-row__dot" style={{ background: TONE[BUCKET_TONE[b] || 'neutral'].color }} />
            <div className="wr-row__name">
              {v.path ? <Link to={v.path}>{v.title}</Link> : <span>{v.title}</span>}
              {v.sub ? <Text type="secondary" className="wr-row__sub">{v.sub}</Text> : null}
              {v.note ? (
                <span className="wr-row__note" style={b === 'overdue' ? { color: TONE.danger.color } : undefined}>{v.note}</span>
              ) : null}
            </div>
            <div className="wr-row__right">
              {v.progress ? <ProgressCell kind={kind} r={r} /> : <Text type="secondary" className="wr-row__muted">{v.right}</Text>}
            </div>
            <div className="wr-row__num">
              {filter === 'all' || b !== filter
                ? <Tag color={BUCKET_TAG[b]} className="wr-row__tag">{BUCKET_TEXT[b] || r.status}</Tag>
                : null}
              {kind === 'project' && r.verdict && !['Đúng tiến độ', ''].includes(r.verdict) && b !== 'done' && (
                <Tag className="wr-row__tag">{r.verdict}</Tag>
              )}
              {r.timing === 'Trễ' && b === 'done' && <Tag color="warning" className="wr-row__tag">Trễ</Tag>}
            </div>
          </div>
        )
      })}
      <ShowMore total={list.length} shown={shown.length} onMore={() => setLimit((n) => n + 20)} unit="việc" />
    </div>
  )
}

function KindDetail({ kind, block }) {
  if (!block) return <Text type="secondary">Bạn không có quyền xem {KIND_LABEL[kind]}.</Text>
  const { main, more } = detailFacts(kind, block)
  return (
    <div className="wr-detail">
      <FactStrip items={main} />
      <WorkList kind={kind} rows={block.rows} />
      <MoreFacts facts={more} tops={block.top_sites || []} />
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
  const sum = (k) => rows.reduce((s, r) => s + (r[k] || 0), 0)
  const finished = sum('finished')
  return (
    <div className="wr-detail">
      <FactStrip
        items={[
          { label: 'Đến hạn trong kỳ', value: fmtNum(sum('total')), hint: PLAN_HINT },
          { label: 'Xong sớm / đúng hạn', value: fmtNum(sum('early') + sum('on_time')) },
          { label: 'Trễ do đội', value: fmtNum(sum('late_team')), tone: sum('late_team') ? 'danger' : null },
          { label: 'Đang quá hạn', value: fmtNum(sum('overdue')), tone: sum('overdue') ? 'danger' : null },
          { label: 'Đạt hạn', value: finished ? `${Math.round((sum('met') * 100) / finished)}%` : '—' },
        ]}
      />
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
    </div>
  )
}

function ManpowerPanel({ mp }) {
  return (
    <div className="wr-detail">
      <FactStrip
        items={[
          { label: 'Tổng ngày công', value: fmtNum(mp.total_days), hint: MANPOWER_HINT },
          { label: 'Số người làm', value: fmtNum(mp.people) },
        ]}
      />
      <SimpleTable columns={MANPOWER_KIND_COLUMNS} rows={mp.by_kind} rowKey="kind" />
      {mp.staff ? <StaffByTeam staff={mp.staff} /> : null}
    </div>
  )
}

/** Cá nhân theo đội — số của trang KPI (chủ app chốt 2026-12-18). */
function StaffByTeam({ staff }) {
  const teams = STAFF_TEAMS.filter((t) => staff[t.key]?.length)
  const [team, setTeam] = useState(teams[0]?.key || 'tech')
  const [limit, setLimit] = useState(LIST_SHOWN)
  if (!teams.length) return null
  const current = teams.some((t) => t.key === team) ? team : teams[0].key
  const rows = staff[current] || []
  return (
    <div>
      <div className="wr-subtitle">
        Theo nhân viên
        <HintIcon text={STAFF_HINT} />
      </div>
      <Segmented
        size="small"
        value={current}
        onChange={(v) => { setTeam(v); setLimit(LIST_SHOWN) }}
        options={teams.map((t) => ({ value: t.key, label: `${t.label} · ${staff[t.key].length}` }))}
        style={{ marginBottom: 8 }}
      />
      <SimpleTable columns={STAFF_COLUMNS} rows={rows.slice(0, limit)} rowKey="user_id" />
      {rows.length > limit ? (
        <Button type="link" size="small" className="wr-more" onClick={() => setLimit(rows.length)}>
          Xem thêm {rows.length - limit} người
        </Button>
      ) : null}
    </div>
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
                <ScoreCard key={r.key} row={r} onOpen={() => openDetail(r.kind)} />
              ))}
            </div>

            <div className="wr-panels">
              <InsightsCard items={data.insights} />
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
