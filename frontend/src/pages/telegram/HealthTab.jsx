import { Alert, Button, Card, Col, Empty, Row, Space, Typography } from 'antd'
import { BarChartOutlined, ExclamationCircleOutlined, LinkOutlined, TeamOutlined, WifiOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import { StatusTag } from '../../components/ui'
import { formatTime, fromNow } from './shared'

const { Text } = Typography

const MODE = {
  webhook: { tone: 'success', label: 'Webhook', desc: 'Telegram gọi thẳng về máy chủ, phản hồi ngay.' },
  poller: { tone: 'success', label: 'Long polling', desc: 'telegram-poller đang chạy, phản hồi ~1 giây.' },
  tick: { tone: 'warning', label: 'Dự phòng (mỗi phút)', desc: 'telegram-poller không chạy: nút bấm phản hồi chậm tới ~1 phút. Bật container telegram-poller.' },
}

const Row2 = ({ label, children }) => (
  <div className="tg-kv">
    <span className="tg-kv-label">{label}</span>
    <span className="tg-kv-value">{children}</span>
  </div>
)

/** Cột chồng: đã gửi / lỗi / bỏ qua theo ngày. */
function DailyBars({ days }) {
  const max = Math.max(1, ...days.map((day) => day.sent + day.failed + day.skipped))
  return (
    <div>
      <div className="tg-bars" role="img" aria-label="Tin gửi 7 ngày">
        {days.map((day) => {
          const total = day.sent + day.failed + day.skipped
          return (
            <div className="tg-bar-col" key={day.date} title={`${dayjs(day.date).format('DD/MM')}: ${day.sent} gửi · ${day.failed} lỗi · ${day.skipped} bỏ qua`}>
              <span className="tg-bar-total">{total || ''}</span>
              <div className="tg-bar" style={{ height: `${(total / max) * 100}%` }}>
                <span className="tg-bar-part tg-bar-failed" style={{ flexGrow: day.failed }} />
                <span className="tg-bar-part tg-bar-skipped" style={{ flexGrow: day.skipped }} />
                <span className="tg-bar-part tg-bar-sent" style={{ flexGrow: day.sent }} />
              </div>
              <span className="tg-bar-label">{dayjs(day.date).format('DD/MM')}</span>
            </div>
          )
        })}
      </div>
      <Space size={16} wrap className="tg-legend">
        <span><i className="tg-dot tg-bar-sent" />Đã gửi</span>
        <span><i className="tg-dot tg-bar-failed" />Lỗi</span>
        <span><i className="tg-dot tg-bar-skipped" />Bỏ qua</span>
      </Space>
    </div>
  )
}

/** Tab Giám sát: kết nối, tin 7 ngày, lỗi gần đây kèm cách xử lý, nhân viên chưa liên kết. */
export default function HealthTab({ health, loading, onOpenLogs, onOpenConnection }) {
  if (!health) {
    return <Card className="glass" loading={loading}><Empty description="Chưa tải được tình trạng bot" /></Card>
  }
  const { bot, receive, daily, by_kind_24h: byKind, failures, staff } = health
  const mode = MODE[receive.mode] || MODE.tick

  const problems = []
  if (!bot.token_set) problems.push('Chưa có token bot.')
  else if (!bot.ok) problems.push('Bot chưa kiểm tra được kết nối.')
  if (!bot.is_active) problems.push('Bot đang tắt: không gửi tin nào.')
  if (receive.webhook_url && !receive.webhook_active) problems.push('Webhook đang trỏ sai địa chỉ ứng dụng.')
  if (receive.last_error_message) problems.push(`Webhook báo lỗi: ${receive.last_error_message}`)
  if (receive.telegram_error) problems.push(`Không hỏi được Telegram: ${receive.telegram_error}`)

  return (
    <div className="tg-stack">
      {problems.length ? (
        <Alert type="warning" showIcon message="Cần xử lý" description={(
          <ul className="tg-problems">{problems.map((text) => <li key={text}>{text}</li>)}</ul>
        )} action={<Button size="small" onClick={onOpenConnection}>Mở Kết nối bot</Button>} />
      ) : null}

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={10}>
          <Card className="glass" title={<Space size={8}><WifiOutlined /><span>Kết nối</span></Space>}>
            <Row2 label="Bot">
              {bot.ok ? <StatusTag tone="success">@{bot.username}</StatusTag> : <StatusTag tone="warning">Chưa kết nối</StatusTag>}
              {' '}{bot.is_active ? <StatusTag tone="info">Đang gửi</StatusTag> : <StatusTag tone="neutral">Đang tắt</StatusTag>}
            </Row2>
            <Row2 label="Nhận lượt bấm">
              <StatusTag tone={mode.tone}>{mode.label}</StatusTag>
              <div className="tg-setting-desc">{mode.desc}</div>
            </Row2>
            <Row2 label="Update cuối">{fromNow(receive.last_update_at)}</Row2>
            <Row2 label="Gửi theo giờ">
              {bot.is_active && bot.next_run ? `Lần tới ${formatTime(bot.next_run)}` : '—'}
              <div className="tg-setting-desc">Lần cuối: {formatTime(bot.last_run)}</div>
            </Row2>
            {health.pending_watch != null ? (
              <Row2 label="Tin giám sát chờ gom">{health.pending_watch} sự kiện</Row2>
            ) : null}
            {health.cleanup ? (
              <Row2 label="Dọn tin 7 ngày">
                {health.cleanup.deleted} đã xóa · {health.cleanup.edited} đánh dấu xong
                {health.cleanup.failed ? <>{' '}<StatusTag tone="danger">{health.cleanup.failed} lỗi</StatusTag></> : null}
                <div className="tg-setting-desc">
                  Đang theo dõi {health.cleanup.tracked} tin · chờ dọn {health.cleanup.pending}
                </div>
              </Row2>
            ) : null}
          </Card>
        </Col>
        <Col xs={24} lg={14}>
          <Card className="glass" title={<Space size={8}><BarChartOutlined /><span>Tin gửi 7 ngày</span></Space>}
            extra={<Button size="small" type="link" onClick={() => onOpenLogs({})}>Xem nhật ký</Button>}>
            <DailyBars days={daily} />
            {byKind.length ? (
              <div className="tg-kinds">
                <Text type="secondary">24 giờ qua theo loại tin</Text>
                {byKind.map((row) => (
                  <button type="button" key={row.kind} className="tg-kind-row" onClick={() => onOpenLogs({ kind: row.kind })}>
                    <span>{row.label}</span>
                    <span>
                      {row.sent} gửi
                      {row.failed ? <Text type="danger"> · {row.failed} lỗi</Text> : null}
                      {row.skipped ? <Text type="secondary"> · {row.skipped} bỏ qua</Text> : null}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}
          </Card>
        </Col>
      </Row>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Card className="glass" title={<Space size={8}><ExclamationCircleOutlined /><span>Lỗi gửi gần đây</span></Space>}
            extra={failures.length ? <Button size="small" type="link" onClick={() => onOpenLogs({ status: 'failed' })}>Tất cả lỗi</Button> : null}>
            {failures.length ? failures.map((row) => (
              <div className="tg-failure" key={row.id}>
                <div className="tg-log-head">
                  <span className="tg-setting-label">{row.recipient_name || '—'}</span>
                  <span className="tg-setting-desc">{row.kind_label} · {formatTime(row.created_at)}</span>
                </div>
                <div className="tg-log-detail">{row.detail}</div>
                {row.hint ? <div className="tg-hint">→ {row.hint}</div> : null}
              </div>
            )) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có lỗi gửi" />}
          </Card>
        </Col>
        <Col xs={24} lg={10}>
          <Card className="glass" title={<Space size={8}><TeamOutlined /><span>Liên kết nhân viên kỹ thuật</span></Space>}
            extra={staff.unlinked_count ? <Link to="/hr?quick=no_telegram"><LinkOutlined /> Liên kết</Link> : null}>
            <div className="tg-link-count">
              <span className="tg-link-big">{staff.linked}</span>
              <span className="tg-setting-desc">/ {staff.total} người phòng Kỹ thuật, Đội ngoài đã liên kết</span>
            </div>
            {staff.unlinked_count ? (
              <>
                <Text type="secondary">Chưa liên kết ({staff.unlinked_count}):</Text>
                <div className="tg-chips">
                  {staff.unlinked.map((name) => <StatusTag key={name} tone="warning">{name}</StatusTag>)}
                  {staff.unlinked_count > staff.unlinked.length ? <Text type="secondary">…</Text> : null}
                </div>
              </>
            ) : <Text type="success">Mọi người đã liên kết.</Text>}
          </Card>
        </Col>
      </Row>
    </div>
  )
}
