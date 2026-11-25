import { Button, Checkbox, Empty, Popconfirm, Table, Tooltip } from 'antd'
import { CameraOutlined, CheckOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag } from '../../../../components/ui'
import { PersonAvatar } from '../../../../components/people/PeopleCell'
import {
  BUCKET_LABEL,
  BUCKET_TONE,
  dayText,
  isClosed,
  isOpen,
  isPlanned,
  isRetro,
  otHours,
  pickable,
  primaryAction,
  timeWindow,
  waitInfo,
} from '../otReviewModel'

const hoursOf = (ticket) => (isClosed(ticket) ? otHours(ticket.pending_count ? ticket.pending_minutes : ticket.ot_minutes) : null)

/** Mỗi người một dòng: ảnh đại diện (chưa có ảnh = tên viết tắt) + tên; > 2 người thì «+N người» (rê chuột xem đủ). */
const PEOPLE_SHOWN = 2

function People({ members }) {
  const names = members.map((row) => row.name)
  const rest = members.length - PEOPLE_SHOWN
  return (
    <Tooltip title={members.length > PEOPLE_SHOWN ? names.join(', ') : null}>
      <div className="otr-people">
        {members.slice(0, PEOPLE_SHOWN).map((row) => (
          <div key={row.id} className="otr-person">
            <PersonAvatar userId={row.user_id} name={row.name} size={22} className="otr-avatar" />
            <span className="otr-person__name">{row.name}</span>
          </div>
        ))}
        {rest > 0 ? <span className="otr-muted otr-people__more">+{rest} người</span> : null}
      </div>
    </Tooltip>
  )
}

function Photos({ ticket }) {
  if (isPlanned(ticket)) return <span className="otr-muted">—</span>
  if (isRetro(ticket)) return <span className="otr-muted">Ghi sau</span>
  const count = (ticket.start_photo_id ? 1 : 0) + (ticket.end_photo_id ? 1 : 0)
  const need = isOpen(ticket) ? 1 : 2
  return (
    <span className={`otr-photo-count${count < need ? ' is-missing' : ''}`}>
      <CameraOutlined /> {count}/{need}
    </span>
  )
}

function Signals({ ticket, showBucket }) {
  const flags = ticket.flag_labels || []
  return (
    <div className="otr-tags">
      {showBucket ? <StatusTag tone={BUCKET_TONE[ticket.bucket]}>{BUCKET_LABEL[ticket.bucket]}</StatusTag> : null}
      {ticket.disputed ? <StatusTag tone="danger">NV báo sai</StatusTag> : null}
      {ticket.no_return?.length ? (
        <Tooltip title={`Đã đến công trình, việc đã xong mà chưa ghi chặng về: ${ticket.no_return.join(', ')}`}>
          <span><StatusTag tone="warning">Chưa ghi chiều về</StatusTag></span>
        </Tooltip>
      ) : null}
      {flags.slice(0, 1).map((label) => (
        <Tooltip key={label} title={flags.join(' · ')}>
          <span><StatusTag tone="warning">{label.split(' — ')[0]}</StatusTag></span>
        </Tooltip>
      ))}
      {flags.length > 1 ? <Tooltip title={flags.join(' · ')}><span className="otr-muted">+{flags.length - 1}</span></Tooltip> : null}
    </div>
  )
}

function Wait({ ticket }) {
  const wait = waitInfo(ticket, dayjs())
  if (!wait) return null
  const tag = <StatusTag tone={wait.tone}>{wait.text}</StatusTag>
  return wait.hint ? <Tooltip title={wait.hint}><span>{tag}</span></Tooltip> : tag
}

/** Nút nhanh trên dòng: chỉ phiếu Sẵn sàng duyệt / Cần quyết định (không cờ) — còn lại mở chi tiết. */
function QuickAction({ ticket, canReview, busy, actions }) {
  if (!['ready', 'decide'].includes(ticket.bucket)) return null
  const primary = primaryAction(ticket, canReview)
  if (!primary || primary.disabled || !['approve', 'approveTicket'].includes(primary.key)) return null
  const run = () => (primary.key === 'approve' ? actions.approve(ticket, primary.ids) : actions.approveTicket(ticket))
  return (
    <span onClick={(event) => event.stopPropagation()} role="presentation">
      <Popconfirm title={`${primary.label}?`} description={primary.confirm} okText={primary.label} cancelText="Hủy" onConfirm={run}>
        <Button size="small" icon={<CheckOutlined />} loading={busy === `approve:${ticket.id}`} disabled={Boolean(busy)}>
          {ticket.bucket === 'decide' ? 'Đồng ý' : 'Duyệt'}
        </Button>
      </Popconfirm>
    </span>
  )
}

export default function TicketList({
  tickets, isMobile, compact = false, bucket, selectedId, onOpen, canReview, busy, actions, picked, onPick, emptyText, loading,
}) {
  const showBucket = bucket === 'all'
  const anyPickable = tickets.some((ticket) => pickable(ticket, canReview))
  const pickBox = (ticket) => (pickable(ticket, canReview) ? (
    <Checkbox
      checked={picked.includes(ticket.id)}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => onPick(ticket.id, event.target.checked)}
      aria-label={`Chọn phiếu ${ticket.label}`}
    />
  ) : null)

  if (!tickets.length && !loading) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} className="otr-empty" />
  }

  if (isMobile) {
    return (
      <div className="otr-cards">
        {tickets.map((ticket) => (
          <article
            key={ticket.id}
            className={`otr-card is-${ticket.bucket}${ticket.id === selectedId ? ' is-selected' : ''}`}
            onClick={() => onOpen(ticket.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(event) => { if (event.key === 'Enter') onOpen(ticket.id) }}
          >
            <div className="otr-card__head">
              {pickBox(ticket)}
              <b className="otr-card__title">{dayText(ticket.work_date)} · {ticket.label}</b>
              {hoursOf(ticket) ? <span className="otr-card__hours">{hoursOf(ticket)}h</span> : null}
            </div>
            <div className="otr-muted">{timeWindow(ticket)} · {ticket.members.length} người · {ticket.ot_source_label}</div>
            {ticket.travel_route ? <div className="otr-muted">Chặng: {ticket.travel_route}</div> : null}
            <div className="otr-card__foot">
              <Signals ticket={ticket} showBucket={showBucket} />
              <Wait ticket={ticket} />
            </div>
          </article>
        ))}
      </div>
    )
  }

  // compact = khung chi tiết đang mở bên cạnh: bớt cột (Giờ, Ảnh, Chờ gộp vào ô khác), tên người chỉ còn ảnh
  // để cột Việc luôn đủ chỗ (trước đây mọi cột khác cố định → cột Việc bị ép còn vài chữ).
  const columns = [
    anyPickable ? { key: 'pick', width: 36, render: (_, ticket) => pickBox(ticket) } : null,
    {
      title: 'Ngày', key: 'day', width: compact ? 78 : 88,
      render: (_, ticket) => (
        <div>
          <b className="otr-nowrap">{dayText(ticket.work_date)}</b>
          {ticket.carry_over ? <div className="otr-carry">Tồn T{dayjs(ticket.work_date).month() + 1}</div> : null}
        </div>
      ),
    },
    {
      title: 'Việc', key: 'job',
      render: (_, ticket) => (
        <div className="otr-job">
          <b className="otr-clamp">{ticket.is_travel ? '🚐 ' : ''}{ticket.label}</b>
          <div className="otr-muted otr-clamp">
            {compact ? `${timeWindow(ticket)} · ` : ''}{ticket.ot_source_label} · PT: {ticket.lead_name || '—'}
          </div>
          {ticket.travel_route ? <div className="otr-muted otr-clamp">Chặng: {ticket.travel_route}</div> : null}
        </div>
      ),
    },
    {
      title: 'Người', key: 'people', width: compact ? 170 : 190,
      render: (_, ticket) => <People members={ticket.members} />,
    },
    compact ? null : { title: 'Giờ', key: 'time', width: 150, render: (_, ticket) => <span className="otr-nowrap">{timeWindow(ticket)}</span> },
    {
      title: 'Giờ OT', key: 'hours', width: 68, align: 'right',
      render: (_, ticket) => (hoursOf(ticket) ? <b>{hoursOf(ticket)}h</b> : <span className="otr-muted">—</span>),
    },
    compact ? null : { title: 'Ảnh', key: 'photos', width: 70, render: (_, ticket) => <Photos ticket={ticket} /> },
    {
      title: 'Tình trạng', key: 'signals', width: compact ? 150 : 180,
      render: (_, ticket) => (
        <div className="otr-tags">
          <Signals ticket={ticket} showBucket={showBucket} />
          {compact ? <Wait ticket={ticket} /> : null}
        </div>
      ),
    },
    compact ? null : { title: 'Chờ', key: 'wait', width: 110, render: (_, ticket) => <Wait ticket={ticket} /> },
    {
      key: 'action', width: 84, align: 'right',
      render: (_, ticket) => <QuickAction ticket={ticket} canReview={canReview} busy={busy} actions={actions} />,
    },
  ].filter(Boolean)
  // Bề rộng tối thiểu = các cột cố định + 240px cho cột Việc; hẹp hơn thì bảng cuộn ngang thay vì ép cột Việc
  const minWidth = columns.reduce((sum, column) => sum + (column.width || 240), 0)

  return (
    <Table
      className="otr-table"
      rowKey="id"
      size="small"
      loading={loading}
      dataSource={tickets}
      columns={columns}
      pagination={tickets.length > 50 ? { pageSize: 50, showSizeChanger: false } : false}
      rowClassName={(ticket) => `otr-row is-${ticket.bucket}${ticket.id === selectedId ? ' is-selected' : ''}`}
      onRow={(ticket) => ({ onClick: () => onOpen(ticket.id) })}
      scroll={{ x: minWidth }}
    />
  )
}
