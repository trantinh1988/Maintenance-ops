import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Card, Empty, Progress, Spin, Table, Tag, Typography } from 'antd'
import { SendOutlined } from '@ant-design/icons'
import { Link, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { ExportMenu, HintIcon, PageToolbar, ReloadButton } from '../../components/ui'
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
  blockFacts,
  compareDelta,
  defaultPeriod,
  extraPresets,
  fmtDateTime,
  parseKinds,
  parsePeriod,
  periodText,
  planRows,
  previousText,
  progressRows,
  maintenanceSiteRows,
  summaryRows,
} from './reportModel'
import { exportWorkReportExcel, printWorkReport } from './reportExport'
import AutoSendDrawer from './AutoSendDrawer'
import './workReport.css'

const { Text } = Typography
const PROGRESS_SHOWN = 15

const num = (v, tone) => (
  <span style={v && tone ? { color: TONE[tone].color, fontWeight: 600 } : undefined}>{v ?? 0}</span>
)

const headerHint = (label, hint) => (
  <span className="wr-th">{label}<HintIcon text={hint} /></span>
)

/** Số + chênh lệch so kỳ trước (↑ / ↓) */
function WithDelta({ value, prev, goodWhenUp, tone }) {
  const d = compareDelta(value, prev, goodWhenUp)
  return (
    <span className="wr-delta-cell">
      {num(value, tone)}
      {d && (
        <span
          className="wr-delta"
          title={`Kỳ trước: ${d.prev}`}
          style={d.tone !== 'neutral' ? { color: TONE[d.tone].color } : undefined}
        >
          {d.text}
        </span>
      )}
    </span>
  )
}

/** Bảng antd từ cột dùng chung với file xuất (`get` / `format`). */
function SimpleTable({ columns, rows, rowKey = 'key', render = {} }) {
  const cols = columns.map((c) => ({
    title: c.label,
    dataIndex: c.key,
    align: c.align,
    render: (v, r) => (render[c.key] ? render[c.key](v, r) : c.get ? c.get(r) : c.format ? c.format(v, r) : v),
  }))
  return (
    <Table
      size="small"
      rowKey={rowKey}
      pagination={false}
      columns={cols}
      dataSource={rows}
      scroll={{ x: 'max-content' }}
    />
  )
}

function Insights({ items }) {
  if (!items?.length) return null
  return (
    <div className="wr-insights">
      <div className="wr-subtitle">
        Nhận xét
        <HintIcon text="Máy tự viết theo luật cố định từ đúng các số trên báo cáo (không dùng AI): đổi nhiều so kỳ trước, quá hạn, chậm tiến độ, trễ kế hoạch gốc." />
      </div>
      <ul>
        {items.map((it) => (
          <li key={it.text}>
            <span className="wr-insights__dot" style={{ background: TONE[INSIGHT_TONE[it.tone] || 'info'].color }} />
            {it.text}
          </li>
        ))}
      </ul>
    </div>
  )
}

function planLatePath(r) {
  if (r.kind === 'project') return r.id ? `/projects/${r.id}?tab=staffing${r.task_id ? `&task=${r.task_id}` : ''}` : null
  return sourcePagePath({ kind: r.kind, id: r.id })
}

const PLAN_LATE_SHOWN = 10

function PlanCard({ plan }) {
  if (!plan) return null
  const rows = planRows({ plan })
  const late = plan.rows || []
  const any = rows.some((r) => r.total)
  return (
    <Card
      size="small"
      className="wr-block"
      title={<span>Tiến độ &amp; đúng hạn theo kế hoạch gốc<HintIcon text={PLAN_HINT} /></span>}
    >
      {any ? (
        <>
          <SimpleTable
            columns={PLAN_COLUMNS}
            rows={rows}
            render={{
              late_team: (v) => num(v, 'danger'),
              overdue: (v) => num(v, 'danger'),
              late_excused: (v) => num(v, 'warning'),
            }}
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
                <Text type="secondary">… và {plan.late_total - PLAN_LATE_SHOWN} việc khác (xem trong file Excel)</Text>
              )}
            </>
          )}
        </>
      ) : (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={plan.cutoff
            ? `Chưa có việc nào đến hạn trong kỳ theo kế hoạch gốc (áp dụng từ ${dayjs(plan.cutoff).format('DD/MM/YYYY')})`
            : 'Chưa có việc nào đến hạn trong kỳ theo kế hoạch gốc'}
        />
      )}
    </Card>
  )
}

function ManpowerCard({ data }) {
  if (!data.can_manpower) return null
  const mp = data.manpower
  if (!mp) return null
  return (
    <Card
      size="small"
      className="wr-block"
      title={(
        <span>
          Nhân lực — {fmtNumberSafe(mp.total_days)} ngày công · {mp.people} người
          <HintIcon text={MANPOWER_HINT} />
        </span>
      )}
    >
      <SimpleTable columns={MANPOWER_KIND_COLUMNS} rows={mp.by_kind} rowKey="kind" />
      <div className="wr-manpower">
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
    </Card>
  )
}

const fmtNumberSafe = (n) => (n == null ? 0 : Number(n).toLocaleString('vi-VN'))

function attentionPath(item) {
  return item.path || sourcePagePath({ kind: item.kind, id: item.id })
}

/** Bảng % thực tế vs kế hoạch (Hạng mục nhỏ đang thi công / Dự án đang thực hiện). */
function ProgressList({ kind, rows }) {
  const list = progressRows(kind, rows)
  if (!list.length) return null
  const shown = list.slice(0, PROGRESS_SHOWN)
  return (
    <div className="wr-progress">
      <div className="wr-subtitle">
        {kind === 'construction' ? 'Tiến độ hạng mục đang thi công' : 'Tiến độ dự án đang thực hiện'}
        <HintIcon text="% thực tế do người phụ trách cập nhật; vạch = kế hoạch tới hôm nay. Cam = chậm hơn kế hoạch quá 5 điểm, đỏ = quá hạn." />
      </div>
      {shown.map((r) => {
        const late = r.timing === 'Quá hạn'
        const behind = kind === 'construction' ? !!r.behind : r.verdict === 'Chậm'
        const color = late ? TONE.danger.color : behind ? TONE.warning.color : TONE.info.color
        const path = sourcePagePath({ kind, id: r.id })
        const name = kind === 'project' ? `${r.code || ''} · ${r.name || ''}` : r.name
        const noPercent = kind === 'construction' && r.percent == null
        return (
          <div key={r.id} className="wr-progress__row">
            <div className="wr-progress__name">
              {path ? <Link to={path}>{name}</Link> : name}
              <Text type="secondary" className="wr-progress__sub">
                {[kind === 'construction' ? r.site : r.manager, kind === 'construction' ? r.leader : null].filter(Boolean).join(' · ')}
              </Text>
            </div>
            <div className="wr-progress__bar">
              {noPercent ? (
                <Text type="secondary">Chưa cập nhật %</Text>
              ) : (
                <div className="wr-progress__track">
                  <Progress percent={r.percent ?? 0} size="small" strokeColor={color} showInfo={false} />
                  {r.planned != null && <span className="wr-progress__plan" style={{ left: `${Math.min(100, r.planned)}%` }} />}
                </div>
              )}
            </div>
            <div className="wr-progress__num">
              {!noPercent && <strong style={{ color }}>{r.percent ?? 0}%</strong>}
              <Text type="secondary"> / KH {r.planned == null ? '—' : `${r.planned}%`}</Text>
              {late && <Tag color="error" className="wr-progress__tag">Quá hạn</Tag>}
              {!late && kind === 'project' && r.verdict && r.verdict !== 'Đúng tiến độ' && (
                <Tag className="wr-progress__tag">{r.verdict}</Tag>
              )}
            </div>
          </div>
        )
      })}
      {list.length > shown.length && (
        <Text type="secondary">… và {list.length - shown.length} việc khác (xem đủ trong file Excel)</Text>
      )}
    </div>
  )
}

const SITE_LIMIT = 15
const BUCKET_TAG = { pending: 'warning', doing: 'processing', done: 'success', upcoming: 'default' }

/** Bảo trì theo công trình: đợt đã làm / đến hạn trong kỳ, trạng thái, quá hạn. */
function MaintenanceSites({ rows }) {
  const list = maintenanceSiteRows(rows)
  if (!list.length) return null
  const shown = list.slice(0, SITE_LIMIT)
  return (
    <div className="wr-progress">
      <div className="wr-subtitle">Theo công trình</div>
      {shown.map((r) => (
        <div key={r.building_id || r.site} className="wr-progress__row">
          <div className="wr-progress__name">
            {r.building_id ? <Link to={`/buildings/${r.building_id}/activity?kind=maintenance`}>{r.site}</Link> : r.site}
            <Text type="secondary" className="wr-progress__sub">
              {[r.systems, r.leader].filter(Boolean).join(' · ')}
            </Text>
          </div>
          <div className="wr-progress__bar">
            <Text type="secondary">
              {r.bucket === 'upcoming' ? `${r.upcoming} đợt sắp tới` : `Đợt đã làm ${r.progress}`}
              {r.bucket !== 'upcoming' && r.upcoming ? ` · ${r.upcoming} sắp tới` : ''}
            </Text>
          </div>
          <div className="wr-progress__num">
            <Tag color={BUCKET_TAG[r.bucket]} className="wr-progress__tag">{r.status}</Tag>
            {r.timing === 'Quá hạn' && <Tag color="error" className="wr-progress__tag">Quá hạn</Tag>}
            {r.timing === 'Trễ' && <Tag color="warning" className="wr-progress__tag">Trễ</Tag>}
          </div>
        </div>
      ))}
      {list.length > shown.length && (
        <Text type="secondary">… và {list.length - shown.length} công trình khác (xem đủ trong file Excel)</Text>
      )}
    </div>
  )
}

function KindCard({ kind, block }) {
  if (!block) {
    return (
      <Card size="small" title={KIND_LABEL[kind]} className="wr-card">
        <Text type="secondary">Bạn không có quyền xem {KIND_LABEL[kind]}.</Text>
      </Card>
    )
  }
  const facts = blockFacts(kind, block)
  const tops = block.top_sites || []
  return (
    <Card size="small" title={KIND_LABEL[kind]} className="wr-card">
      <div className="wr-facts">
        {facts.map(([label, value]) => (
          <div key={label} className="wr-fact">
            <span className="wr-fact__label">{label}</span>
            <span className="wr-fact__value">{value ?? 0}</span>
          </div>
        ))}
      </div>
      {(kind === 'construction' || kind === 'project') && <ProgressList kind={kind} rows={block.rows} />}
      {kind === 'maintenance' && <MaintenanceSites rows={block.rows} />}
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
    </Card>
  )
}

/**
 * Báo cáo tổng hợp công việc cho lãnh đạo (`/work-report`, module `work_report`).
 * Chọn kỳ + loại việc → tóm tắt điều hành, việc cần chú ý, mỗi loại một khối; xuất PDF / In / Excel.
 */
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
  const reqRef = useRef(0)

  const from = period.start.format('YYYY-MM-DD')
  const to = period.end.format('YYYY-MM-DD')
  const kindsKey = kinds.join(',')

  const load = useCallback(async () => {
    const req = ++reqRef.current
    setLoading(true)
    setError(null)
    try {
      const res = await api.get('/work-report/', { params: { from, to, kinds: kindsKey } })
      if (req === reqRef.current) setData(res.data)
    } catch (e) {
      if (req === reqRef.current) setError(e?.response?.data?.detail || 'Không tải được báo cáo.')
    } finally {
      if (req === reqRef.current) setLoading(false)
    }
  }, [from, to, kindsKey])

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
    { key: 'excel', label: 'Excel', onClick: () => run(() => exportWorkReportExcel({ data, period, userName })) },
    { key: 'pdf', label: 'PDF', onClick: () => run(() => printWorkReport({ data, period, userName, mode: 'pdf' })) },
    { key: 'print', label: 'In', onClick: () => run(() => printWorkReport({ data, period, userName, mode: 'print' })) },
  ]

  const summary = data ? summaryRows(data) : []
  const allSelected = kinds.length === ALL_KIND_KEYS.length

  const summaryColumns = [
    {
      title: 'Loại việc',
      dataIndex: 'label',
      render: (v, r) => <strong>{v}{r.unit ? <Text type="secondary" className="wr-unit"> ({r.unit})</Text> : null}</strong>,
    },
    { title: headerHint('Tổng trong kỳ', SUMMARY_HINTS.total), dataIndex: 'total', align: 'center', render: (v, r) => (r.noAccess ? '—' : <WithDelta value={v} prev={r.prev?.total} />) },
    { title: headerHint('Chờ thực hiện', SUMMARY_HINTS.pending), dataIndex: 'pending', align: 'center', render: (v, r) => (r.noAccess ? '—' : num(v)) },
    { title: headerHint('Đang làm', SUMMARY_HINTS.doing), dataIndex: 'doing', align: 'center', render: (v, r) => (r.noAccess ? '—' : num(v)) },
    { title: headerHint('Hoàn thành', SUMMARY_HINTS.done), dataIndex: 'done', align: 'center', render: (v, r) => (r.noAccess ? '—' : <WithDelta value={v} prev={r.prev?.done} goodWhenUp tone="success" />) },
    { title: headerHint('Quá hạn', SUMMARY_HINTS.overdue), dataIndex: 'overdue', align: 'center', render: (v, r) => (r.noAccess ? '—' : <WithDelta value={v} prev={r.prev?.overdue} goodWhenUp={false} tone="danger" />) },
    {
      title: headerHint('Đúng hạn', SUMMARY_HINTS.onTime),
      dataIndex: 'onTimeText',
      align: 'center',
      render: (v, r) => {
        if (r.noAccess) return <Text type="secondary">Không có quyền</Text>
        const d = compareDelta(r.onTimeRate, r.prev?.on_time_rate, true)
        return (
          <span className="wr-delta-cell">
            {v}
            {d && d.diff !== 0 && (
              <span className="wr-delta" title={`Kỳ trước: ${d.prev}%`} style={{ color: TONE[d.tone].color }}>
                {d.diff > 0 ? '↑' : '↓'}{Math.abs(d.diff)} điểm
              </span>
            )}
          </span>
        )
      },
    },
  ]

  return (
    <div className="wr-page">
      <PageToolbar
        left={(
          <div className="wr-kinds">
            <button
              type="button"
              className={`wr-kind${allSelected ? ' is-active' : ''}`}
              onClick={() => toggleKind('all')}
            >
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
            <ReloadButton onClick={load} loading={loading} />
            <ExportMenu items={exportItems} loading={exporting} disabled={!data || loading} />
            {canEditBot ? (
              <Button icon={<SendOutlined />} onClick={() => setBotOpen(true)}>
                {isMobile ? 'Gửi tự động' : 'Gửi tự động qua bot'}
              </Button>
            ) : null}
          </>
        )}
      />
      <FilterBar
        isMobile={isMobile}
        period={{
          value: period,
          onChange: setPeriod,
          extraPresets: presets,
          allowClear: false,
        }}
        summary={data ? `Lập lúc ${fmtDateTime(data.generated_at)}` : null}
      />

      {error && <Alert type="error" showIcon message={error} className="wr-block" />}

      <Spin spinning={loading && !!data}>
        {!data && loading && <div className="wr-loading"><Spin /></div>}
        {data && (
          <>
            <Card
              size="small"
              className="wr-block"
              title={(
                <span>
                  Tóm tắt — {periodText(period)}
                  {data.previous && <Text type="secondary" className="wr-unit"> · so với {previousText(data)}</Text>}
                  <HintIcon text="Mỗi dòng đếm việc trong kỳ đã chọn, chia theo trạng thái hiện tại (tên trạng thái giống các trang). Số liệu cùng luật với trang của từng loại việc. ↑ / ↓ = chênh lệch so với kỳ trước cùng độ dài (xanh = tốt hơn, đỏ = xấu hơn); rê chuột để xem số kỳ trước." />
                </span>
              )}
            >
              <Table
                size="small"
                rowKey="key"
                pagination={false}
                columns={summaryColumns}
                dataSource={summary}
                scroll={isMobile ? { x: 560 } : undefined}
              />
              {data.blocks?.repair?.revenue && (
                <div className="wr-revenue">
                  Doanh thu sửa chữa ghi nhận trong kỳ:{' '}
                  <strong>{Math.round(data.blocks.repair.revenue.total || 0).toLocaleString('vi-VN')} đ</strong>
                </div>
              )}
              <Insights items={data.insights} />
            </Card>

            <Card
              size="small"
              className="wr-block"
              title={(
                <span>
                  Việc cần chú ý
                  <HintIcon text="Tối đa 10 việc nặng nhất: quá hạn lâu nhất trước, sau đó việc chậm tiến độ. Bấm để mở phiếu." />
                </span>
              )}
            >
              {data.attention?.length ? (
                <div className="wr-attn">
                  {data.attention.map((a, idx) => {
                    const path = attentionPath(a)
                    return (
                      <div key={`${a.kind}-${a.id ?? a.title}-${a.site}-${idx}`} className="wr-attn__row">
                        <Tag className="wr-attn__kind">{a.kind_label}</Tag>
                        <div className="wr-attn__main">
                          <div>
                            {path ? <Link to={path}>{a.title}</Link> : a.title}
                            {a.site ? <Text type="secondary"> · {a.site}</Text> : null}
                          </div>
                          <div className="wr-attn__reason" style={{ color: a.severity ? TONE.danger.color : TONE.warning.color }}>
                            {a.reason}
                          </div>
                        </div>
                        {a.leader && <Text type="secondary" className="wr-attn__leader">{a.leader}</Text>}
                      </div>
                    )
                  })}
                </div>
              ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc quá hạn / chậm tiến độ" />
              )}
            </Card>

            <PlanCard plan={data.plan} />

            <div className="wr-cards">
              {data.kinds.map((k) => <KindCard key={k} kind={k} block={data.blocks?.[k]} />)}
            </div>

            <ManpowerCard data={data} />
          </>
        )}
      </Spin>
      {canEditBot ? <AutoSendDrawer open={botOpen} onClose={() => setBotOpen(false)} isMobile={isMobile} /> : null}
    </div>
  )
}
