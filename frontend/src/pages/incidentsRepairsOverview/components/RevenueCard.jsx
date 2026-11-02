import { Button, Card, Empty, Tooltip } from 'antd'
import { ArrowDownOutlined, ArrowUpOutlined, DollarOutlined, RightOutlined } from '@ant-design/icons'
import { CHART_SERIES } from '../../../theme'
import { changePercent, formatVnd, formatVndCompact, toneColor } from '../overviewModel'

/**
 * Doanh thu sửa chữa theo ngày ghi nhận doanh thu: tổng kỳ + so cùng kỳ năm trước,
 * 12 tháng dạng cột nhỏ, doanh thu sắp có (phiếu thu phí đang mở) và phiếu chưa nhập giá.
 */
const RevenueCard = ({ revenue, year, month, period, loading, onOpen, onOpenMissing, onSelectMonth }) => {
  if (!revenue) {
    return (
      <Card size="small" className="cov-card" loading={loading} title={<span className="cov-card-title"><DollarOutlined /> Doanh thu sửa chữa</span>}>
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có dữ liệu" />
      </Card>
    )
  }
  const change = changePercent(revenue.total, revenue.previous_total)
  const avg = revenue.count ? revenue.total / revenue.count : 0
  const months = revenue.by_month || []
  const max = Math.max(1, ...months.map((m) => m.value || 0))
  const yearTotal = months.reduce((s, m) => s + (m.value || 0), 0)

  return (
    <Card
      size="small"
      className="cov-card"
      loading={loading && !revenue}
      title={<span className="cov-card-title"><DollarOutlined /> Doanh thu sửa chữa · {period}</span>}
      extra={<Button type="link" size="small" onClick={onOpen}>Chi tiết <RightOutlined /></Button>}
    >
      <div className="irov-rev-head">
        <Tooltip title={formatVnd(revenue.total)}>
          <span className="irov-rev-total">{formatVndCompact(revenue.total)}</span>
        </Tooltip>
        {change != null && (
          <span className="irov-rev-change" style={{ color: toneColor(change >= 0 ? 'success' : 'danger') }}>
            {change >= 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />} {Math.abs(change)}% so cùng kỳ {year - 1}
          </span>
        )}
      </div>
      <div className="cov-muted irov-rev-sub">
        {revenue.count} phiếu · TB {formatVndCompact(avg)}/phiếu
        {change == null && revenue.previous_count === 0 ? ` · chưa có số liệu ${year - 1}` : ''}
      </div>

      <div className="irov-spark" role="img" aria-label={`Doanh thu theo tháng năm ${year}`}>
        {months.map((m) => (
          <Tooltip key={m.month} title={`T${m.month}: ${formatVnd(m.value)} (${m.count} phiếu)`}>
            <button
              type="button"
              className={`irov-spark-col${month && month !== m.month ? ' is-dim' : ''}`}
              onClick={() => onSelectMonth?.(m.month)}
            >
              <span className="irov-spark-bar" style={{ height: `${((m.value || 0) / max) * 100}%`, background: CHART_SERIES.repair }} />
              <span className="irov-spark-label">{m.month}</span>
            </button>
          </Tooltip>
        ))}
      </div>
      <div className="cov-muted irov-rev-sub">Cả năm {year}: {formatVndCompact(yearTotal)}</div>

      <div className="irov-rev-foot">
        <div>
          <span className="cov-muted">Sắp có (đang sửa, thu phí)</span>
          <strong>{revenue.pipeline_count ? `${formatVndCompact(revenue.pipeline_estimated)} · ${revenue.pipeline_count} phiếu` : '—'}</strong>
        </div>
        <button
          type="button"
          className="irov-rev-missing"
          onClick={onOpenMissing}
          disabled={!revenue.missing_cost}
          style={{ color: toneColor(revenue.missing_cost ? 'warning' : 'neutral') }}
        >
          <span className="cov-muted">Thu phí chưa nhập giá</span>
          <strong>{revenue.missing_cost} phiếu</strong>
        </button>
      </div>
    </Card>
  )
}

export default RevenueCard
