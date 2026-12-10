import { Alert, Button, Collapse, Dropdown, Popconfirm } from 'antd'
import { CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined, MoreOutlined, SwapOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import DetailPanel from '../../../../components/workQueue/DetailPanel'
import { StatusTag } from '../../../../components/ui'
import { OT_CONFIRM_LABELS, OT_REVIEW_LABELS } from '../../../tasks/constants'
import {
  BUCKET_LABEL,
  BUCKET_TONE,
  breakdown,
  clock,
  dayText,
  isClosed,
  isOpen,
  isPlanned,
  isRetro,
  memberTime,
  missingKind,
  otHours,
  primaryAction,
  timeWindow,
  undecided,
  waitInfo,
} from '../otReviewModel'
import OtPhoto from './OtPhoto'

const EVENT_DETAIL = {
  adjust: (data) => `${clock(data?.before?.started_at)}–${clock(data?.before?.ended_at)} → ${clock(data?.after?.started_at)}–${clock(data?.after?.ended_at)} · ${data?.reason || ''}`,
  review: (data) => [data?.approve ? 'Duyệt' : 'Từ chối', data?.auto ? '(tự động)' : '', data?.note || ''].filter(Boolean).join(' '),
  dispute: (data) => data?.note || '',
  confirm: (data) => (data?.auto ? 'Tự đồng ý (quá hạn xác nhận)' : ''),
  cancel: (data) => data?.reason || '',
  approve: (data) => [data?.approve ? 'Duyệt phiếu' : 'Từ chối phiếu', data?.note || ''].filter(Boolean).join(' · '),
  // Sửa chặng chọn nhầm (phiếu di chuyển): trước → sau + lý do
  replan: (data) => (data?.leg ? `Sửa chặng: ${data?.before?.text || ''} ⇒ ${data?.after?.text || ''} · ${data?.reason || ''}` : ''),
}

const legItem = (ticket, actions) => (ticket.is_travel
  ? { key: 'leg', icon: <SwapOutlined />, label: 'Sửa chặng…', onClick: () => actions.fixLeg(ticket) } : null)

/** Một dòng «cần làm gì» theo tình huống của phiếu (thay các khối hướng dẫn dài của trang cũ). */
function Guidance({ ticket }) {
  const missing = missingKind(ticket)
  const disputes = ticket.members.filter((row) => row.dispute_note)
  if (missing) {
    return (
      <Alert type="warning" showIcon
        message={missing === 'missing_start' ? 'Không ai bấm Bắt đầu / Xong việc — chưa có ảnh, chưa tính giờ.' : 'Thiếu ảnh Xong việc trước hạn chót — chưa tính giờ.'}
        description="Xác minh giờ thực tế (người phụ trách, camera, ảnh / ghi chú của việc) → «Ghi giờ cả phiếu» → Duyệt. Không làm thì Hủy phiếu (menu ⋯)." />
    )
  }
  if (isRetro(ticket) && ticket.bucket !== 'done') {
    return (
      <Alert type="info" showIcon message="OT ghi sau — giờ lấy theo phiếu sự cố / sửa chữa, không có ảnh."
        description="Xác minh giờ thực tế. Đúng thì Duyệt; sai giờ thì «Ghi giờ cả phiếu» trước; không làm thì Hủy phiếu (menu ⋯)." />
    )
  }
  if (ticket.bucket === 'decide') {
    return <Alert type="info" showIcon message="Xin OT trước khi làm: Đồng ý thì mọi người bắt đầu được; Từ chối = hủy phiếu, bỏ cả ô Tăng ca trên lưới." />
  }
  if (ticket.bucket === 'review') {
    return (
      <Alert type="warning" showIcon message="Cần xem lại trước khi duyệt"
        description={(
          <ul className="otr-guide-list">
            {ticket.flag_labels.map((label) => <li key={label}>{label}</li>)}
            {disputes.map((row) => <li key={row.id}><b>{row.name}</b> báo: {row.dispute_note}</li>)}
          </ul>
        )} />
    )
  }
  if (ticket.bucket === 'confirm') {
    return <Alert type="info" showIcon message="Chờ nhân viên xác nhận giờ (Telegram / web). Vẫn duyệt được nếu đã xác minh." />
  }
  return null
}

function MemberRow({ ticket, row, canReview, busy, actions }) {
  const ended = isClosed(ticket)
  const review = OT_REVIEW_LABELS[row.review_status]
  const confirm = OT_CONFIRM_LABELS[row.confirm_status]
  const pending = row.review_status === 'pending'
  const canAct = canReview && ended && pending && !row.is_own
  const perMember = canAct && !undecided(ticket) // phiếu chưa duyệt: duyệt / từ chối cả phiếu ở chân khung
  return (
    <li className="otr-member">
      <div className="otr-member__head">
        <b>{row.name}</b>
        {ended ? <span className="otr-member__hours">{otHours(row.ot_minutes)} giờ{row.is_travel ? ' di chuyển (×1)' : ''}</span> : null}
      </div>
      <div className="otr-muted">
        {memberTime(row, ticket)}
        {ended && !row.is_travel && breakdown(row) ? ` · ${breakdown(row)}` : ''}
        {row.break_minutes ? ` · không tính ${row.break_minutes} phút` : ''}
        {row.left_at ? ` · về sớm ${clock(row.left_at, ticket.work_date)}` : ''}
      </div>
      <div className="otr-tags">
        {ended && review ? <StatusTag tone={review.tone}>{review.label}</StatusTag> : null}
        {ended && confirm && !['agreed', 'auto_agreed'].includes(row.confirm_status)
          ? <StatusTag tone={confirm.tone}>NV: {confirm.label}</StatusTag> : null}
        {row.flag_labels.map((label) => <StatusTag key={label} tone="warning">{label}</StatusTag>)}
        {row.is_own && pending && ended ? <StatusTag tone="neutral">Của bạn — người duyệt khác duyệt</StatusTag> : null}
      </div>
      {row.review_note ? (
        <div className="otr-muted">Ghi chú duyệt: {row.review_note}{row.reviewed_by_name ? ` — ${row.reviewed_by_name}` : ''}</div>
      ) : null}
      {canAct ? (
        <div className="otr-member__actions">
          {perMember ? (
            <>
              <Button size="small" icon={<CheckOutlined />} loading={busy === `member:${row.id}`} disabled={Boolean(busy)}
                onClick={() => actions.approveMember(ticket, row)}>Duyệt</Button>
              <Button size="small" icon={<CloseOutlined />} disabled={Boolean(busy)} onClick={() => actions.rejectMember(ticket, row)}>Từ chối</Button>
            </>
          ) : null}
          <Button size="small" type="text" icon={<EditOutlined />} disabled={Boolean(busy)} onClick={() => actions.adjustMember(ticket, row)}>Chỉnh giờ</Button>
        </div>
      ) : null}
    </li>
  )
}

/** Nút chân khung: một nút chính theo bước · Từ chối phiếu · ⋯ (Ghi giờ cả phiếu, Hủy phiếu). */
function Footer({ ticket, canReview, busy, actions }) {
  if (!canReview || ticket.status === 'cancelled') return null
  if (ticket.bucket === 'done') {
    // Đã duyệt / từ chối xong: chỉ còn Hủy phiếu (lập nhầm). Giờ đã duyệt bị gỡ khỏi Bảng OT — hộp thoại báo trước.
    const menu = [
      legItem(ticket, actions),
      { key: 'cancel', icon: <DeleteOutlined />, danger: true, label: 'Hủy phiếu…', onClick: () => actions.cancel(ticket) },
    ].filter(Boolean)
    return (
      <Dropdown menu={{ items: menu }} trigger={['click']} placement="topRight">
        <Button icon={<MoreOutlined />} aria-label="Thao tác khác" className="otr-foot-more" disabled={Boolean(busy)} />
      </Dropdown>
    )
  }
  const primary = primaryAction(ticket, canReview)
  const runPrimary = () => {
    if (primary.key === 'approveTicket') actions.approveTicket(ticket)
    else if (primary.key === 'approve') actions.approve(ticket, primary.ids)
    else if (primary.key === 'adjustTicket') actions.adjustTicket(ticket)
  }
  const button = primary ? (
    <Button type="primary" icon={primary.key === 'adjustTicket' ? <EditOutlined /> : <CheckOutlined />}
      disabled={primary.disabled || Boolean(busy)} loading={busy === `approve:${ticket.id}`}
      onClick={primary.confirm ? undefined : runPrimary}>
      {primary.label}
    </Button>
  ) : null
  const menu = [
    isClosed(ticket) && ticket.pending_count && primary?.key !== 'adjustTicket'
      ? { key: 'adjust', icon: <EditOutlined />, label: 'Ghi giờ cả phiếu', onClick: () => actions.adjustTicket(ticket) } : null,
    legItem(ticket, actions),
    { key: 'cancel', icon: <DeleteOutlined />, danger: true, label: 'Hủy phiếu…', onClick: () => actions.cancel(ticket) },
  ].filter(Boolean)
  return (
    <>
      {primary?.confirm ? (
        <Popconfirm title={`${primary.label}?`} description={`${primary.confirm} Xong sẽ tự mở phiếu kế tiếp.`} okText={primary.label} cancelText="Hủy" onConfirm={runPrimary}>
          {button}
        </Popconfirm>
      ) : button}
      {undecided(ticket) && ticket.bucket !== 'active' ? (
        <Button icon={<CloseOutlined />} disabled={Boolean(busy)} onClick={() => actions.rejectTicket(ticket)}>Từ chối phiếu</Button>
      ) : null}
      <Dropdown menu={{ items: menu }} trigger={['click']} placement="topRight">
        <Button icon={<MoreOutlined />} aria-label="Thao tác khác" className="otr-foot-more" />
      </Dropdown>
    </>
  )
}

export default function TicketDetail({ ticket, open, inline, onClose, canReview, busy, actions }) {
  if (!ticket) return <DetailPanel open={false} inline={inline} onClose={onClose} />
  const wait = waitInfo(ticket, dayjs())
  return (
    <DetailPanel
      open={open}
      inline={inline}
      onClose={onClose}
      width={560}
      className="otr-detail"
      title={`${dayText(ticket.work_date)} · ${ticket.label}`}
      footer={<Footer ticket={ticket} canReview={canReview} busy={busy} actions={actions} />}
    >
      <section className="otr-summary">
        <div className="otr-tags">
          <StatusTag tone={BUCKET_TONE[ticket.bucket]}>{BUCKET_LABEL[ticket.bucket]}</StatusTag>
          <StatusTag tone={ticket.approval === 'rejected' ? 'danger' : 'neutral'}>{ticket.approval_label}</StatusTag>
          {ticket.carry_over ? <StatusTag tone="warning">Tồn tháng {dayjs(ticket.work_date).format('MM/YYYY')}</StatusTag> : null}
          {wait ? <StatusTag tone={wait.tone}>{wait.text}</StatusTag> : null}
        </div>
        <div className="otr-summary__time">
          {timeWindow(ticket)}
          {isClosed(ticket) ? <b> · {otHours(ticket.ot_minutes)} giờ{ticket.is_travel ? ' di chuyển' : ''}</b> : null}
        </div>
        <div className="otr-muted">
          {ticket.is_travel ? '🚐 ' : ''}{ticket.ot_source_label} · Phụ trách: {ticket.lead_name || '—'} · {ticket.channel === 'web' ? 'nhập trên web' : 'qua Telegram'}
        </div>
        {ticket.travel_route ? (
          <div className="otr-muted">
            Chặng: <b>{ticket.travel_route}</b>
            {canReview && ticket.status !== 'cancelled' ? (
              <Button type="link" size="small" icon={<SwapOutlined />} onClick={() => actions.fixLeg(ticket)}>Sửa chặng</Button>
            ) : null}
          </div>
        ) : null}
        {ticket.reason ? <div className="otr-muted">Lý do: {ticket.reason}</div> : null}
        {wait?.hint ? <div className="otr-muted">{wait.hint}</div> : null}
      </section>

      {ticket.no_return?.length ? (
        <Alert
          type="warning"
          showIcon
          message={`Chưa ghi chiều về: ${ticket.no_return.join(', ')}`}
          description="Đã đến công trình, việc đã hoàn thành nhưng chưa có chặng về công ty (hoặc đi tiếp). Người phụ trách chỉ ghi được chặng về trong ngày hoàn thành — quá ngày thì hỏi lại đội; sau 7 ngày hệ thống coi như đã về, không tính giờ."
        />
      ) : null}

      <Guidance ticket={ticket} />

      {!isPlanned(ticket) ? (
        <div className="otr-photos">
          <OtPhoto photoId={ticket.start_photo_id} label="Bắt đầu" time={ticket.started_at ? clock(ticket.started_at) : ''} />
          <OtPhoto photoId={ticket.end_photo_id} label="Kết thúc"
            time={ticket.ended_at && !isOpen(ticket) ? clock(ticket.ended_at, ticket.work_date) : ''} />
        </div>
      ) : null}

      <section>
        <div className="otr-section-title">Người trong phiếu ({ticket.members.length})</div>
        <ul className="otr-members">
          {ticket.members.map((row) => (
            <MemberRow key={row.id} ticket={ticket} row={row} canReview={canReview} busy={busy} actions={actions} />
          ))}
        </ul>
      </section>

      <Collapse
        ghost
        size="small"
        items={[{
          key: 'log',
          label: `Nhật ký (${ticket.events.length})`,
          children: (
            <ol className="otr-log">
              {ticket.events.map((event, index) => (
                <li key={`${event.kind}-${index}`}>
                  <span>{dayjs(event.at).format('DD/MM HH:mm')}</span>
                  <b>{event.kind_label}</b>
                  <span>{event.actor_name}{event.member_name ? ` (${event.member_name})` : ''}</span>
                  {EVENT_DETAIL[event.kind]?.(event.data) ? <span className="otr-muted">{EVENT_DETAIL[event.kind](event.data)}</span> : null}
                </li>
              ))}
            </ol>
          ),
        }]}
      />
    </DetailPanel>
  )
}
