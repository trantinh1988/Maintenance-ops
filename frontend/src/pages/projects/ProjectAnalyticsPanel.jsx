import { useEffect, useMemo, useState } from 'react'
import { Alert, Col, Empty, Row, Segmented, Spin, Tag, Tooltip } from 'antd'
import {
  FallOutlined,
  FundProjectionScreenOutlined,
  RiseOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { fetchProjectEarnedValue, fetchProjectProgressSeries } from './api/projectApi'
import './projectAnalytics.css'

const fmt = (v, digits = 1) => {
  if (v == null || Number.isNaN(Number(v))) return '—'
  return Number(v).toFixed(digits)
}

const indexColor = (v, { higherBetter = true } = {}) => {
  if (v == null || Number.isNaN(Number(v))) return '#8c8c8c'
  const n = Number(v)
  if (higherBetter) {
    if (n < 1) return 'var(--c-tx-cf1322)'
    if (n > 1) return 'var(--c-tx-389e0d)'
    return 'var(--app-gray-8)'
  }
  if (n < 0) return 'var(--c-tx-cf1322)'
  if (n > 0) return 'var(--c-tx-389e0d)'
  return 'var(--app-gray-8)'
}

/** Biểu đồ đường nhiều chuỗi (không dùng thư viện chart). */
const SeriesChart = ({
  series = [],
  keys = [],
  colors = {},
  height = 180,
  yMax,
  dashedKeys = [],
}) => {
  const width = 640
  const pad = { top: 12, right: 12, bottom: 28, left: 40 }
  const innerW = width - pad.left - pad.right
  const innerH = height - pad.top - pad.bottom

  const points = useMemo(() => {
    if (!series.length) return null
    const ys = series.flatMap((p) => keys.map((k) => Number(p[k] || 0)))
    const maxY = yMax != null ? yMax : Math.max(...ys, 1)
    const minY = 0
    const n = series.length
    const xy = {}
    keys.forEach((k) => {
      xy[k] = series.map((p, i) => {
        const x = pad.left + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW)
        const y = pad.top + innerH - ((Number(p[k] || 0) - minY) / (maxY - minY || 1)) * innerH
        return { x, y, raw: p }
      })
    })
    return { xy, maxY, minY }
  }, [series, keys, yMax, innerW, innerH, pad.left, pad.top])

  if (!points) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có dữ liệu chuỗi tiến độ" />
  }

  const { xy, maxY } = points
  const midY = maxY / 2

  return (
    <svg className="pm-analytics-chart" viewBox={`0 0 ${width} ${height}`} role="img">
      <line
        x1={pad.left}
        y1={pad.top}
        x2={pad.left}
        y2={pad.top + innerH}
        stroke="var(--app-border-strong)"
      />
      <line
        x1={pad.left}
        y1={pad.top + innerH}
        x2={pad.left + innerW}
        y2={pad.top + innerH}
        stroke="var(--app-border-strong)"
      />
      <text x={4} y={pad.top + 4} className="pm-analytics-axis">{fmt(maxY, 0)}</text>
      <text x={4} y={pad.top + innerH / 2} className="pm-analytics-axis">{fmt(midY, 0)}</text>
      <text x={4} y={pad.top + innerH} className="pm-analytics-axis">0</text>
      {series.length > 1 && (
        <>
          <text x={pad.left} y={height - 6} className="pm-analytics-axis">
            {dayjs(series[0].date).format('DD/MM')}
          </text>
          <text
            x={pad.left + innerW}
            y={height - 6}
            className="pm-analytics-axis"
            textAnchor="end"
          >
            {dayjs(series[series.length - 1].date).format('DD/MM')}
          </text>
        </>
      )}
      {keys.map((k) => {
        const pts = xy[k]
        if (!pts?.length) return null
        const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
        const forecastIdx = series.findIndex((p) => p.is_forecast)
        const solidEnd = forecastIdx > 0 ? forecastIdx : pts.length
        const solid = pts.slice(0, solidEnd)
        const rest = forecastIdx > 0 ? pts.slice(forecastIdx - 1) : []
        const solidD = solid.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
        const restD = rest.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
        const isDashed = dashedKeys.includes(k)
        return (
          <g key={k}>
            <path
              d={solidD || d}
              fill="none"
              stroke={colors[k] || '#1677ff'}
              strokeWidth={2}
              strokeDasharray={isDashed ? '4 3' : undefined}
            />
            {restD && (
              <path
                d={restD}
                fill="none"
                stroke={colors[k] || '#1677ff'}
                strokeWidth={2}
                strokeDasharray="4 3"
                opacity={0.75}
              />
            )}
          </g>
        )
      })}
    </svg>
  )
}

const Metric = ({ label, value, color, tip, suffix }) => (
  <Tooltip title={tip}>
    <div className="pm-analytics-metric">
      <div className="pm-analytics-metric-label">{label}</div>
      <div className="pm-analytics-metric-value" style={{ color }}>
        {value}
        {suffix ? <span className="pm-analytics-metric-suffix">{suffix}</span> : null}
      </div>
    </div>
  </Tooltip>
)

const ProjectAnalyticsPanel = ({ projectId, stats }) => {
  const [loading, setLoading] = useState(false)
  const [evm, setEvm] = useState(null)
  const [seriesPayload, setSeriesPayload] = useState(null)
  const [chartMode, setChartMode] = useState('scurve')

  useEffect(() => {
    if (!projectId) return undefined
    let cancelled = false
    ;(async () => {
      setLoading(true)
      try {
        const [ev, series] = await Promise.all([
          fetchProjectEarnedValue(projectId),
          fetchProjectProgressSeries(projectId, { points: 24 }),
        ])
        if (!cancelled) {
          setEvm(ev)
          setSeriesPayload(series)
        }
      } catch {
        if (!cancelled) {
          setEvm(null)
          setSeriesPayload(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [projectId])

  const merged = useMemo(() => {
    const fromStats = {
      bac: stats?.bac,
      pv: stats?.pv,
      ev: stats?.ev,
      ac: stats?.ac,
      evm_spi: stats?.evm_spi,
      cpi: stats?.cpi,
      sv: stats?.sv,
      cv: stats?.cv,
      unit: stats?.evm_unit || 'hours',
      schedule_spi: stats?.spi,
    }
    return { ...fromStats, ...(evm || {}) }
  }, [stats, evm])

  const series = seriesPayload?.series || []
  const chartKeys =
    chartMode === 'burndown'
      ? ['remaining', 'planned_remaining']
      : chartMode === 'burnup'
        ? ['ev', 'pv']
        : ['pv', 'ev', 'ac']

  const chartColors = {
    pv: '#8c8c8c',
    ev: '#1677ff',
    ac: '#fa8c16',
    remaining: 'var(--c-tx-cf1322)',
    planned_remaining: '#8c8c8c',
  }

  const chartLabels = {
    scurve: [
      { key: 'pv', label: 'Giá trị KH' },
      { key: 'ev', label: 'Giá trị thực hiện' },
      { key: 'ac', label: 'Chi phí thực tế' },
    ],
    burndown: [
      { key: 'remaining', label: 'Khối lượng còn lại (thực hiện)' },
      { key: 'planned_remaining', label: 'Khối lượng còn lại (kế hoạch)' },
    ],
    burnup: [
      { key: 'ev', label: 'Tích lũy thực hiện' },
      { key: 'pv', label: 'Tích lũy kế hoạch' },
    ],
  }

  if (!projectId) return null

  const unitSuffix = merged.unit === 'hours' ? ' giờ' : ''

  return (
    <div className="pm-analytics-panel">
      <div className="project-overview-section-title">Giá trị kiếm được & Phân tích tiến độ</div>

      <Spin spinning={loading}>
        <Row gutter={[8, 8]} className="pm-analytics-kpi-row">
          <Col xs={12} sm={8} md={6} lg={3}>
            <Metric
              label="Ngân sách HT"
              value={fmt(merged.bac, 0)}
              tip="Ngân sách hoàn thành (BAC) — tổng khối lượng kế hoạch"
              suffix={unitSuffix}
            />
          </Col>
          <Col xs={12} sm={8} md={6} lg={3}>
            <Metric
              label="Giá trị KH"
              value={fmt(merged.pv, 0)}
              tip="Giá trị theo kế hoạch đến hiện tại (PV)"
              color="var(--app-gray-8)"
            />
          </Col>
          <Col xs={12} sm={8} md={6} lg={3}>
            <Metric
              label="Giá trị TH"
              value={fmt(merged.ev, 0)}
              tip="Giá trị đã thực hiện / kiếm được (EV)"
              color="#1677ff"
            />
          </Col>
          <Col xs={12} sm={8} md={6} lg={3}>
            <Metric
              label="Chi phí TT"
              value={fmt(merged.ac, 0)}
              tip="Chi phí / khối lượng thực tế đã dùng (AC)"
              color="#fa8c16"
            />
          </Col>
          <Col xs={12} sm={8} md={6} lg={3}>
            <Metric
              label="SPI EVM"
              value={fmt(merged.evm_spi ?? merged.schedule_spi, 2)}
              tip="SPI EVM = giá trị đã làm / giá trị theo lịch. &lt; 1 = chậm"
              color={indexColor(merged.evm_spi ?? merged.schedule_spi)}
            />
          </Col>
          <Col xs={12} sm={8} md={6} lg={3}>
            <Metric
              label="CPI"
              value={fmt(merged.cpi, 2)}
              tip="CPI = giá trị đã làm / chi phí thực tế. &lt; 1 = vượt chi phí"
              color={indexColor(merged.cpi)}
            />
          </Col>
          <Col xs={12} sm={8} md={6} lg={3}>
            <Metric
              label="CL tiến độ"
              value={fmt(merged.sv, 0)}
              tip="Chênh lệch tiến độ (SV = giá trị TH − giá trị KH). Dương = vượt KH"
              color={indexColor(merged.sv, { higherBetter: true })}
            />
          </Col>
          <Col xs={12} sm={8} md={6} lg={3}>
            <Metric
              label="CL chi phí"
              value={fmt(merged.cv, 0)}
              tip="Chênh lệch chi phí (CV = giá trị TH − chi phí TT). Dương = tiết kiệm"
              color={indexColor(merged.cv, { higherBetter: true })}
            />
          </Col>
        </Row>

        <Row gutter={[8, 8]} style={{ marginTop: 8 }}>
          <Col xs={8}>
            <Metric
              label="Đường găng"
              value={stats?.critical_count ?? '—'}
              tip="Số công việc nằm trên đường găng"
              color="var(--c-tx-cf1322)"
            />
          </Col>
          <Col xs={8}>
            <Metric
              label="Trễ hạn"
              value={stats?.delayed_count ?? stats?.tasks_overdue ?? '—'}
              tip="Công việc quá hạn hoặc đã qua ngày kết thúc nhưng chưa hoàn thành"
              color="var(--c-tx-cf1322)"
            />
          </Col>
          <Col xs={8}>
            <Metric
              label="Cột mốc"
              value={stats?.milestone_count ?? '—'}
              tip="Công việc cột mốc (ngày bắt đầu = ngày kết thúc)"
              color="#722ed1"
            />
          </Col>
        </Row>

        <div className="pm-analytics-chart-toolbar">
          <Segmented
            size="small"
            value={chartMode}
            onChange={setChartMode}
            options={[
              { label: 'Đường cong S', value: 'scurve', icon: <FundProjectionScreenOutlined /> },
              { label: 'Giảm việc', value: 'burndown', icon: <FallOutlined /> },
              { label: 'Tăng việc', value: 'burnup', icon: <RiseOutlined /> },
            ]}
          />
          <div className="pm-analytics-legend">
            {(chartLabels[chartMode] || []).map((item) => (
              <span key={item.key} className="pm-analytics-legend-item">
                <i style={{ background: chartColors[item.key] }} />
                {item.label}
              </span>
            ))}
            <Tag icon={<ThunderboltOutlined />} color="default">
              nét đứt = dự báo
            </Tag>
          </div>
        </div>

        {series.length ? (
          <SeriesChart
            series={series}
            keys={chartKeys}
            colors={chartColors}
            yMax={seriesPayload?.bac}
          />
        ) : (
          !loading && (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="Chưa đủ lịch hoặc khối lượng kế hoạch để vẽ đường cong S"
            />
          )
        )}

        <Alert
          type="info"
          showIcon
          icon={<WarningOutlined />}
          style={{ marginTop: 8 }}
          message="Giá trị thực hiện trước hôm nay được ước lượng từ tiến độ hiện tại (chưa lưu lịch sử theo ngày)."
        />
      </Spin>
    </div>
  )
}

export default ProjectAnalyticsPanel
