import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Card, Empty, Progress, Spin, Table, Tag, Typography } from 'antd'
import { Link, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { ExportMenu, HintIcon, PageToolbar, ReloadButton } from '../../components/ui'
import FilterBar from '../../components/filters/FilterBar'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useAuthStore } from '../../store/authStore'
import { TONE } from '../../theme'
import { sourcePagePath } from '../../utils/workLinks'
import {
  ALL_KIND_KEYS,
  KIND_LABEL,
  REPORT_KINDS,
  SUMMARY_HINTS,
  blockFacts,
  defaultPeriod,
  extraPresets,
  fmtDateTime,
  parseKinds,
  parsePeriod,
  periodText,
  progressRows,
  summaryRows,
} from './reportModel'
import { exportWorkReportExcel, printWorkReport } from './reportExport'
import './workReport.css'

const { Text } = Typography
const PROGRESS_SHOWN = 15

const num = (v, tone) => (
  <span style={v && tone ? { color: TONE[tone].color, fontWeight: 600 } : undefined}>{v ?? 0}</span>
)

const headerHint = (label, hint) => (
  <span className="wr-th">{label}<HintIcon text={hint} /></span>
)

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
    { title: headerHint('Phát sinh', SUMMARY_HINTS.received), dataIndex: 'received', align: 'center', render: (v, r) => (r.noAccess ? '—' : num(v)) },
    { title: headerHint('Xong', SUMMARY_HINTS.done), dataIndex: 'done', align: 'center', render: (v, r) => (r.noAccess ? '—' : num(v, 'success')) },
    { title: headerHint('Đang mở', SUMMARY_HINTS.open), dataIndex: 'open', align: 'center', render: (v, r) => (r.noAccess ? '—' : num(v)) },
    { title: headerHint('Quá hạn', SUMMARY_HINTS.overdue), dataIndex: 'overdue', align: 'center', render: (v, r) => (r.noAccess ? '—' : num(v, 'danger')) },
    {
      title: headerHint('Đúng hạn', SUMMARY_HINTS.onTime),
      dataIndex: 'onTimeText',
      align: 'center',
      render: (v, r) => (r.noAccess ? <Text type="secondary">Không có quyền</Text> : v),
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
                  <HintIcon text="Phát sinh / Xong tính trong kỳ đã chọn; Đang mở / Quá hạn là tình hình hiện tại. Số liệu cùng luật với trang của từng loại việc." />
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
            </Card>

            <Card
              size="small"
              className="wr-block"
              title={(
                <span>
                  Việc cần lãnh đạo chú ý
                  <HintIcon text="Tối đa 10 việc nặng nhất: quá hạn lâu nhất trước, sau đó việc chậm tiến độ. Bấm để mở phiếu." />
                </span>
              )}
            >
              {data.attention?.length ? (
                <div className="wr-attn">
                  {data.attention.map((a) => {
                    const path = attentionPath(a)
                    return (
                      <div key={`${a.kind}-${a.id ?? a.title}-${a.reason}`} className="wr-attn__row">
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

            <div className="wr-cards">
              {data.kinds.map((k) => <KindCard key={k} kind={k} block={data.blocks?.[k]} />)}
            </div>
          </>
        )}
      </Spin>
    </div>
  )
}
