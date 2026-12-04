import { Alert, Button, Card, Col, Empty, Row, Space, Typography } from 'antd'
import {
  BarChartOutlined, ExclamationCircleOutlined, LinkOutlined, MessageOutlined, RobotOutlined, SendOutlined, TeamOutlined,
} from '@ant-design/icons'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import { StatusTag } from '../../components/ui'
import { KV, formatTime, fromNow } from './shared'

const { Text } = Typography

const MODE = {
  webhook: { tone: 'success', label: 'Webhook', desc: 'Telegram gọi thẳng về máy chủ, phản hồi ngay.' },
  poller: { tone: 'success', label: 'Long polling', desc: 'telegram-poller đang chạy, phản hồi ~1 giây.' },
  tick: { tone: 'warning', label: 'Dự phòng (mỗi phút)', desc: 'telegram-poller không chạy: nút bấm phản hồi chậm tới ~1 phút. Bật container telegram-poller.' },
}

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

/** Tình trạng bot Zalo (GET /system/zalo/) → nhãn + mô tả. */
function zaloState(zalo) {
  if (!zalo || !zalo.ready) return { tone: 'neutral', label: 'Chưa sẵn sàng', desc: 'Chưa có bảng dữ liệu Zalo (chạy migrate).' }
  if (!zalo.has_token) return { tone: 'neutral', label: 'Chưa kết nối', desc: 'Chưa có token bot Zalo.' }
  if (!zalo.is_active) return { tone: 'neutral', label: 'Đang tắt', desc: 'Không gửi, không nhận tin Zalo.' }
  if (!zalo.bot_ok) return { tone: 'warning', label: 'Chưa kiểm tra', desc: 'Bấm Kiểm tra bot ở mục Zalo.' }
  if (zalo.webhook_on) return { tone: 'success', label: 'Webhook', desc: 'Zalo gọi thẳng về máy chủ.' }
  if (zalo.poller_alive) return { tone: 'success', label: 'Long polling', desc: 'Máy chủ tự hỏi Zalo.' }
  return { tone: 'warning', label: 'Chưa nhận tin', desc: 'telegram-poller chưa chạy luồng Zalo — khởi động lại container.' }
}

/** Mục Tổng quan: kênh nhắn tin, gửi theo giờ, tin 7 ngày, lỗi gần đây kèm cách xử lý, nhân viên chưa liên kết. */
export default function HealthTab({ health, zalo, settings, loading, onOpenLogs, onOpenTab }) {
  if (!health) {
    return <Card className="glass" loading={loading}><Empty description="Chưa tải được tình trạng bot" /></Card>
  }
  const { bot, receive, daily, by_kind_24h: byKind, failures, staff } = health
  const mode = MODE[receive.mode] || MODE.tick

  const zl = zaloState(zalo)
  const telegramOn = settings ? settings.channel_telegram !== false : true
  const zaloOn = Boolean(settings?.channel_zalo)

  // Mỗi vấn đề kèm mục cần mở để xử lý.
  const problems = []
  if (!bot.is_active) problems.push({ text: 'Bot đang tắt: không gửi tin nào.', tab: 'delivery' })
  if (settings && !telegramOn && !zaloOn) problems.push({ text: 'Cả hai kênh Telegram và Zalo đang tắt.', tab: 'delivery' })
  if (!bot.token_set && !zalo?.has_token) problems.push({ text: 'Chưa có token bot của kênh nào.', tab: 'connection' })
  else if (bot.token_set && !bot.ok) problems.push({ text: 'Bot Telegram chưa kiểm tra được kết nối.', tab: 'connection' })
  if (receive.webhook_url && !receive.webhook_active) problems.push({ text: 'Webhook Telegram đang trỏ sai địa chỉ ứng dụng.', tab: 'connection' })
  if (receive.last_error_message) problems.push({ text: `Webhook Telegram báo lỗi: ${receive.last_error_message}`, tab: 'connection' })
  if (receive.telegram_error) problems.push({ text: `Không hỏi được Telegram: ${receive.telegram_error}`, tab: 'connection' })
  if (zaloOn && zl.tone === 'warning') problems.push({ text: `Zalo: ${zl.desc}`, tab: 'zalo' })
  const firstTab = problems[0]?.tab
  const TAB_LABEL = { delivery: 'Mở Gửi việc', connection: 'Mở Telegram', zalo: 'Mở Zalo' }

  return (
    <div className="tg-stack">
      {problems.length ? (
        <Alert type="warning" showIcon message="Cần xử lý" description={(
          <ul className="tg-problems">{problems.map((item) => <li key={item.text}>{item.text}</li>)}</ul>
        )} action={firstTab ? <Button size="small" onClick={() => onOpenTab(firstTab)}>{TAB_LABEL[firstTab]}</Button> : null} />
      ) : null}

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={10}>
          <Card className="glass" title={<Space size={8}><SendOutlined /><span>Kênh nhắn tin</span></Space>}>
            <div className="tg-channel">
              <button type="button" className="tg-channel-head" onClick={() => onOpenTab('connection')}>
                <RobotOutlined /><span>Telegram</span>
                {telegramOn ? null : <StatusTag tone="neutral">Kênh tắt</StatusTag>}
              </button>
              <KV label="Bot">
                {bot.ok ? <StatusTag tone="success">@{bot.username}</StatusTag>
                  : <StatusTag tone="warning">{bot.token_set ? 'Chưa kiểm tra' : 'Chưa có token'}</StatusTag>}
              </KV>
              <KV label="Nhận lượt bấm">
                <StatusTag tone={mode.tone}>{mode.label}</StatusTag>
                <div className="tg-setting-desc">{mode.desc}</div>
              </KV>
              <KV label="Update cuối">{fromNow(receive.last_update_at)}</KV>
            </div>
            <div className="tg-channel">
              <button type="button" className="tg-channel-head" onClick={() => onOpenTab('zalo')}>
                <MessageOutlined /><span>Zalo</span><span className="tg-nav-badge">Thử nghiệm</span>
                {zalo?.ready && !zaloOn ? <StatusTag tone="neutral">Kênh tắt</StatusTag> : null}
              </button>
              <KV label="Bot">
                {zalo?.bot_ok ? <StatusTag tone="success">{zalo.bot_name || 'Hoạt động'}</StatusTag>
                  : <StatusTag tone={zl.tone === 'success' ? 'warning' : zl.tone}>{zl.label}</StatusTag>}
              </KV>
              <KV label="Nhận tin">
                <StatusTag tone={zl.tone}>{zl.label}</StatusTag>
                <div className="tg-setting-desc">{zl.desc}</div>
              </KV>
              {zalo?.ready ? <KV label="Tin cuối">{fromNow(zalo.last_update_at)}</KV> : null}
            </div>
            <div className="tg-channel">
              <div className="tg-channel-head tg-channel-head-static"><BarChartOutlined /><span>Chung</span></div>
              <KV label="Gửi theo giờ">
                {bot.is_active ? <StatusTag tone="info">Đang bật</StatusTag> : <StatusTag tone="neutral">Đang tắt</StatusTag>}
                {' '}{bot.is_active && bot.next_run ? `Lần tới ${formatTime(bot.next_run)}` : null}
                <div className="tg-setting-desc">Lần cuối: {formatTime(bot.last_run)}</div>
              </KV>
              {health.pending_watch != null ? (
                <KV label="Tin giám sát chờ gom">{health.pending_watch} sự kiện</KV>
              ) : null}
              {health.cleanup ? (
                <KV label="Dọn tin 7 ngày">
                  {health.cleanup.deleted} đã xóa · {health.cleanup.edited} đánh dấu xong
                  {health.cleanup.failed ? <>{' '}<StatusTag tone="danger">{health.cleanup.failed} lỗi</StatusTag></> : null}
                  <div className="tg-setting-desc">
                    Đang theo dõi {health.cleanup.tracked} tin · chờ dọn {health.cleanup.pending}
                  </div>
                </KV>
              ) : null}
            </div>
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
              <span className="tg-setting-desc">/ {staff.total} người phòng Kỹ thuật, Đội ngoài đã liên kết Telegram hoặc Zalo</span>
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
