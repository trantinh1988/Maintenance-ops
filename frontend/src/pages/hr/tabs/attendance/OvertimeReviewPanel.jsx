import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Checkbox, Collapse, Empty, Form, Image, Input, Modal, Popconfirm, Spin, Table, Tooltip, message } from 'antd'
import { CheckOutlined, CloseOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import { BulkBar, DateTimeField, PageToolbar, ReloadButton, RowActions, StatCards, StatusTag } from '../../../../components/ui'
import useIsMobile from '../../../../hooks/useIsMobile'
import { OT_CONFIRM_LABELS, OT_REVIEW_LABELS, OT_SUMMARY_TONE, sourceMeta } from '../../../tasks/constants'
import { otHours } from '../../../tasks/components/OvertimePanel'
import { dayText } from './overtimeBoardModel'
import {
  EMPTY_TEXT,
  REVIEW_MODES,
  bulkApprovable,
  groupTickets,
  memberReviewable,
  ticketUndecided,
} from './overtimeReviewModel'
import './overtimeReview.css'

export { bulkApprovable } from './overtimeReviewModel'

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

const clock = (iso, baseDay) => {
  if (!iso) return '—'
  const at = dayjs(iso)
  return baseDay && at.format('YYYY-MM-DD') !== baseDay ? at.format('HH:mm DD/MM') : at.format('HH:mm')
}

const EVENT_DETAIL = {
  adjust: (data) => `${clock(data?.before?.started_at)}–${clock(data?.before?.ended_at)} → ${clock(data?.after?.started_at)}–${clock(data?.after?.ended_at)} · ${data?.reason || ''}`,
  review: (data) => [data?.approve ? 'Duyệt' : 'Từ chối', data?.auto ? '(tự động)' : '', data?.note || ''].filter(Boolean).join(' '),
  dispute: (data) => data?.note || '',
  confirm: (data) => (data?.auto ? 'Tự đồng ý (quá hạn xác nhận)' : ''),
  cancel: (data) => data?.reason || '',
  approve: (data) => [data?.approve ? 'Duyệt phiếu' : 'Từ chối phiếu', data?.note || ''].filter(Boolean).join(' · '),
}

/** Phút theo loại của một người: "Thường 2 · Đêm 1 · Bù 1,5". */
const breakdown = (row) => [
  row.weekday_minutes ? `Thường ${otHours(row.weekday_minutes)}` : '',
  row.rest_day_minutes ? `Nghỉ ${otHours(row.rest_day_minutes)}` : '',
  row.holiday_minutes ? `Lễ ${otHours(row.holiday_minutes)}` : '',
  row.night_minutes ? `đêm ${otHours(row.night_minutes)}` : '',
  row.bonus_minutes ? `bù ${otHours(row.bonus_minutes)}` : '',
].filter(Boolean).join(' · ')

/** Ảnh Bắt đầu / Kết thúc OT (đã in giờ máy chủ). Tải qua API của Chấm công, bấm để xem lớn. */
function OtPhoto({ photoId, label }) {
  const [thumb, setThumb] = useState('')
  const [full, setFull] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!photoId) return undefined
    let alive = true
    let url = ''
    api.get(`/hr/overtime-review/photos/${photoId}/`, { params: { variant: 'thumb' }, responseType: 'blob' })
      .then((response) => {
        url = URL.createObjectURL(response.data)
        if (alive) setThumb(url)
        else URL.revokeObjectURL(url)
      })
      .catch(() => {})
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [photoId])

  useEffect(() => () => {
    if (full) URL.revokeObjectURL(full)
  }, [full])

  const show = async () => {
    if (!full) {
      try {
        const response = await api.get(`/hr/overtime-review/photos/${photoId}/`, { responseType: 'blob' })
        setFull(URL.createObjectURL(response.data))
      } catch {
        message.error('Không mở được ảnh')
        return
      }
    }
    setOpen(true)
  }

  if (!photoId) return <div className="ot-review__photo is-empty">{label}: chưa có ảnh</div>
  return (
    <figure className="ot-review__photo">
      <button type="button" onClick={show} aria-label={`Xem ảnh ${label}`}>
        {thumb ? <img src={thumb} alt={label} /> : <Spin size="small" />}
      </button>
      <figcaption>{label}</figcaption>
      {full ? (
        <Image src={full} style={{ display: 'none' }} preview={{ visible: open, onVisibleChange: setOpen }} />
      ) : null}
    </figure>
  )
}

/** Trạng thái của một người: xác nhận của NV + kết quả duyệt + cờ. */
function MemberStatus({ row }) {
  const ended = ['closed', 'auto_closed'].includes(row.session_status)
  const confirm = OT_CONFIRM_LABELS[row.confirm_status]
  const review = OT_REVIEW_LABELS[row.review_status]
  return (
    <div className="ot-review__tags">
      {ended && review ? <StatusTag tone={review.tone}>{review.label}</StatusTag> : null}
      {ended && confirm && row.confirm_status !== 'agreed' && row.confirm_status !== 'auto_agreed'
        ? <StatusTag tone={confirm.tone}>NV: {confirm.label}</StatusTag> : null}
      {row.flag_labels.map((label) => <StatusTag key={label} tone="warning">{label}</StatusTag>)}
    </div>
  )
}

function memberTime(row) {
  if (row.session_status === 'planned') return '—'
  if (row.session_status === 'open') return `${clock(row.started_at)} → đang làm`
  return `${clock(row.started_at)} → ${clock(row.ended_at, row.work_date)}`
}

function TicketCard({ ticket, canReview, busy, isMobile, selectable, selected, onSelect, actions }) {
  const { head, members } = ticket
  const source = sourceMeta(head.source_type)
  const isPlanned = head.session_status === 'planned'
  const isOpen = head.session_status === 'open'
  const undecided = ticketUndecided(head) && head.summary !== 'cancelled'
  // Phiếu tự đóng vì thiếu ảnh (quên Bắt đầu / Xong việc) mà còn người chưa có giờ
  const missing = head.session_status === 'auto_closed'
    ? (members.some((row) => row.flags?.includes('missing_start') && !row.ot_minutes) ? 'missing_start'
      : (members.some((row) => row.flags?.includes('missing_end') && !row.ot_minutes) ? 'missing_end' : ''))
    : ''
  // Phiếu «OT ghi sau»: lập sự cố / sửa chữa sau khi đã làm ngoài giờ — giờ theo phiếu, không có ảnh
  const retro = members.some((row) => row.flags?.includes('retro'))
  const timeWindow = isPlanned
    ? `Dự kiến ${head.planned_start ? clock(head.planned_start) : 'chưa rõ giờ'}${head.planned_end ? ` → ${clock(head.planned_end, head.work_date)}` : ''}`
    : `${clock(head.session_started_at)} → ${isOpen ? 'đang làm' : clock(head.session_ended_at, head.work_date)}`

  const memberActions = (row) => {
    if (!canReview || !memberReviewable(row)) return null
    if (row.is_own) {
      return <StatusTag tone="neutral">Của bạn — người duyệt khác duyệt</StatusTag>
    }
    const done = row.review_status === 'approved' || row.review_status === 'auto_approved'
    return (
      <RowActions
        actions={[
          { key: 'approve', label: 'Duyệt', icon: <CheckOutlined />, tone: 'success', hidden: done, onClick: () => actions.approve(row) },
          { key: 'reject', label: 'Từ chối', icon: <CloseOutlined />, tone: 'warning', hidden: row.review_status === 'rejected', onClick: () => actions.reject(row) },
          { key: 'adjust', label: 'Chỉnh giờ', icon: <EditOutlined />, onClick: () => actions.adjust(row) },
        ]}
      />
    )
  }

  const pickable = (row) => selectable && canReview && bulkApprovable(row)

  const columns = [
    {
      key: 'pick', width: 36,
      render: (_, row) => (pickable(row)
        ? <Checkbox checked={selected.includes(row.id)} onChange={(event) => onSelect(row.id, event.target.checked)} aria-label={`Chọn ${row.name}`} />
        : null),
    },
    { title: 'Nhân viên', dataIndex: 'name', key: 'name', width: 180, render: (name) => <b>{name}</b> },
    { title: 'Giờ thực tế', key: 'time', width: 140, render: (_, row) => memberTime(row) },
    {
      title: 'Giờ OT', key: 'ot', width: 220,
      render: (_, row) => (isPlanned || isOpen ? '—' : (
        <span>
          <b>{otHours(row.ot_minutes)} giờ{row.is_travel ? ' di chuyển (×1)' : ''}</b>
          {!row.is_travel && breakdown(row) ? <span className="cov-muted"> · {breakdown(row)}</span> : null}
          {row.break_minutes ? (
            <Tooltip title="Phút trong giờ hành chính / nghỉ trưa — không tính OT">
              <div className="cov-muted">không tính {row.break_minutes} phút</div>
            </Tooltip>
          ) : null}
          {row.left_at ? <div className="cov-muted">Về sớm {clock(row.left_at, row.work_date)}</div> : null}
        </span>
      )),
    },
    { title: 'Trạng thái', key: 'status', render: (_, row) => <MemberStatus row={row} /> },
    { title: '', key: 'actions', width: 110, align: 'right', render: (_, row) => memberActions(row) },
  ].filter((column) => column.key !== 'pick' || selectable)

  return (
    <article className={`ot-review__card${ticket.flagged ? ' is-flagged' : ''}`}>
      <header className="ot-review__head">
        <div className="ot-review__title">
          <div>
            <b>{dayText(head.work_date)}</b>
            <span className="ot-review__sep">·</span>
            <span>{head.label || source.label}</span>
          </div>
          <div className="cov-muted">
            {head.is_travel ? '🚐 ' : ''}{head.ot_source_label} · Phụ trách: {head.lead_name || '—'} · {head.channel === 'web' ? 'nhập trên web' : 'qua Telegram'}
          </div>
          {head.reason ? <div className="cov-muted">Lý do: {head.reason}</div> : null}
        </div>
        <div className="ot-review__side">
          <div className="ot-review__tags">
            <StatusTag tone={head.approval === 'rejected' ? 'danger' : (undecided ? 'warning' : 'neutral')}>{head.approval_label}</StatusTag>
            {head.summary_label ? <StatusTag tone={OT_SUMMARY_TONE[head.summary] || 'neutral'}>{head.summary_label}</StatusTag> : null}
          </div>
          <div className="ot-review__window">
            {timeWindow}
            {!isPlanned && !isOpen ? <b> · {otHours(ticket.otMinutes)} giờ{head.is_travel ? ' di chuyển' : ''}</b> : null}
          </div>
        </div>
      </header>

      {isMobile ? (
        <ul className="ot-review__members">
          {members.map((row) => (
            <li key={row.id}>
              <div className="ot-review__member-head">
                {pickable(row) ? (
                  <Checkbox checked={selected.includes(row.id)} onChange={(event) => onSelect(row.id, event.target.checked)} />
                ) : null}
                <b>{row.name}</b>
                {!isPlanned && !isOpen ? <span className="ot-review__hours">{otHours(row.ot_minutes)} giờ{row.is_travel ? ' DC' : ''}</span> : null}
              </div>
              <div className="cov-muted">{memberTime(row)}{breakdown(row) ? ` · ${breakdown(row)}` : ''}</div>
              <MemberStatus row={row} />
              {memberActions(row)}
            </li>
          ))}
        </ul>
      ) : (
        <Table rowKey="id" size="small" pagination={false} dataSource={members} columns={columns} />
      )}

      {members.map((row) => (row.dispute_note
        ? <Alert key={`d${row.id}`} type="warning" showIcon message={`${row.name} báo: ${row.dispute_note}`} />
        : null))}
      {members.map((row) => (row.review_note
        ? <div key={`r${row.id}`} className="cov-muted">Ghi chú duyệt ({row.name}): {row.review_note}{row.reviewed_by_name ? ` — ${row.reviewed_by_name}` : ''}</div>
        : null))}

      <Collapse
        ghost
        size="small"
        items={[{
          key: 'more',
          label: `Ảnh & nhật ký (${ticket.events.length})`,
          children: (
            <div className="ot-review__more">
              {!isPlanned ? (
                <div className="ot-review__photos">
                  <OtPhoto photoId={head.start_photo_id} label="Bắt đầu" />
                  <OtPhoto photoId={head.end_photo_id} label="Kết thúc" />
                </div>
              ) : null}
              <ol className="ot-review__log">
                {ticket.events.map((event, index) => (
                  <li key={`${event.kind}-${index}`}>
                    <span>{dayjs(event.at).format('DD/MM HH:mm')}</span>
                    <b>{event.kind_label}</b>
                    <span>{event.actor_name}</span>
                    {EVENT_DETAIL[event.kind]?.(event.data) ? <span className="cov-muted">{EVENT_DETAIL[event.kind](event.data)}</span> : null}
                  </li>
                ))}
              </ol>
            </div>
          ),
        }]}
      />

      {missing ? (
        <Alert
          type="warning"
          showIcon
          message={missing === 'missing_start'
            ? 'Phiếu đã duyệt nhưng không ai bấm Bắt đầu / Xong việc — chưa có ảnh, chưa tính giờ.'
            : 'Chưa có ảnh Xong việc trước hạn chót — chưa tính giờ.'}
          description="Xác minh giờ thực tế (hỏi người phụ trách, camera, ảnh / ghi chú của việc) rồi bấm «Ghi giờ cả phiếu» và duyệt; không làm thì «Hủy phiếu». Phiếu ghi cờ «Quản lý đã chỉnh giờ» để tra soát."
        />
      ) : null}

      {retro && !missing && head.summary !== 'cancelled' && head.summary !== 'complete' ? (
        <Alert
          type="info"
          showIcon
          message="OT ghi sau — phiếu sự cố / sửa chữa lập sau khi đã làm, giờ lấy theo thời gian thực hiện trên phiếu, không có ảnh."
          description="Xác minh giờ thực tế (hỏi người phụ trách, ảnh / ghi chú của việc). Đúng thì «Duyệt phiếu» — giờ vào Bảng OT; sai giờ thì «Ghi giờ cả phiếu» trước; không làm thì «Hủy phiếu»."
        />
      ) : null}

      {canReview ? (
        <footer className="ot-review__actions">
          {missing || (retro && undecided) ? (
            <Button type="primary" icon={<EditOutlined />} disabled={Boolean(busy)} onClick={() => actions.adjustTicket(ticket)}>
              Ghi giờ cả phiếu
            </Button>
          ) : null}
          {undecided ? (
            <>
              <Popconfirm
                title="Duyệt cả phiếu?"
                description={isPlanned ? 'Mọi người trong phiếu được bắt đầu OT.' : 'Người đã xác nhận đúng giờ và không có cờ vào thẳng Bảng OT.'}
                okText="Duyệt phiếu"
                cancelText="Hủy"
                onConfirm={() => actions.ticket(head, true)}
              >
                <Button type="primary" icon={<CheckOutlined />} loading={busy === `ticket:${head.session_id}`} disabled={Boolean(busy)}>
                  Duyệt phiếu
                </Button>
              </Popconfirm>
              <Button icon={<CloseOutlined />} disabled={Boolean(busy)} onClick={() => actions.ticket(head, false)}>Từ chối phiếu</Button>
            </>
          ) : null}
          <Button danger icon={<DeleteOutlined />} disabled={Boolean(busy)} onClick={() => actions.cancel(ticket)} className="ot-review__cancel">
            Hủy phiếu
          </Button>
        </footer>
      ) : null}
    </article>
  )
}

/**
 * Duyệt OT: mỗi phiếu một khối (nguồn, duyệt phiếu, giờ dự kiến / thực tế), bên trong là từng người.
 * Không tự duyệt: giờ chỉ vào Bảng OT khi người duyệt duyệt (hoặc phiếu duyệt trước + nhân viên đồng ý, không cờ).
 * Hủy phiếu (người duyệt, bắt buộc lý do) thay cho xóa: phiếu + nhật ký giữ lại để tra soát.
 */
export default function OvertimeReviewPanel({
  year, month, onChanged, onCounts, selectable = false, initialMode = 'flagged', periodControl = null,
}) {
  const isMobile = useIsMobile()
  const [mode, setMode] = useState(REVIEW_MODES.some((item) => item.key === initialMode) ? initialMode : 'flagged')
  const [selected, setSelected] = useState([])
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState('')
  const [rejecting, setRejecting] = useState(null)
  const [adjusting, setAdjusting] = useState(null)
  const [cancelling, setCancelling] = useState(null)
  const [rejectForm] = Form.useForm()
  const [adjustForm] = Form.useForm()
  const [cancelForm] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/hr/overtime-review/', { params: { year, month, filter: mode } })
      setData(response.data)
      setSelected([])
      onCounts?.(response.data?.counts)
    } catch (err) {
      message.error(errorText(err, 'Không tải được danh sách duyệt OT'))
    } finally {
      setLoading(false)
    }
  }, [year, month, mode, onCounts])

  useEffect(() => { load() }, [load])

  const act = async (key, request, success) => {
    setBusy(key)
    try {
      await request()
      message.success(success)
      await load()
      onChanged?.()
      return true
    } catch (err) {
      message.error(errorText(err, 'Không lưu được'))
      return false
    } finally {
      setBusy('')
    }
  }

  const counts = data?.counts || {}
  const rows = data?.results || []
  const canReview = Boolean(data?.can_review)
  const tickets = useMemo(() => groupTickets(rows), [rows])
  const approvable = rows.filter(bulkApprovable)

  const actions = {
    approve: (row) => act(`approve:${row.id}`, () => api.post(`/hr/overtime-review/${row.id}/approve/`, {}), `Đã duyệt OT của ${row.name}`),
    reject: (row) => { rejectForm.resetFields(); setRejecting(row) },
    adjust: (row) => {
      setAdjusting(row)
      // Quên Bắt đầu / Xong việc: điền sẵn giờ dự kiến của phiếu
      const start = row.started_at || row.planned_start
      const end = row.ended_at || row.planned_end
      adjustForm.setFieldsValue({ started_at: start ? dayjs(start) : null, ended_at: end ? dayjs(end) : null, reason: '' })
    },
    adjustTicket: (ticket) => {
      const { head } = ticket
      setAdjusting({ ...head, ticket: true, name: `cả phiếu (${ticket.members.length} người)` })
      const start = head.session_started_at || head.planned_start
      const end = head.session_ended_at || head.planned_end
      adjustForm.setFieldsValue({ started_at: start ? dayjs(start) : null, ended_at: end ? dayjs(end) : null, reason: '' })
    },
    ticket: (row, approveIt) => {
      if (!approveIt) {
        rejectForm.resetFields()
        setRejecting({ ...row, ticket: true })
        return
      }
      act(`ticket:${row.session_id}`, () => api.post(`/hr/overtime-review/tickets/${row.session_id}/approve/`, {}), 'Đã duyệt phiếu OT')
    },
    cancel: (ticket) => { cancelForm.resetFields(); setCancelling(ticket) },
  }

  const submitReject = async () => {
    const { note } = await rejectForm.validateFields()
    const url = rejecting.ticket
      ? `/hr/overtime-review/tickets/${rejecting.session_id}/reject/`
      : `/hr/overtime-review/${rejecting.id}/reject/`
    const ok = await act(`reject:${rejecting.id}`, () => api.post(url, { note }), 'Đã từ chối')
    if (ok) setRejecting(null)
  }

  const submitAdjust = async () => {
    const values = await adjustForm.validateFields()
    const url = adjusting.ticket
      ? `/hr/overtime-review/tickets/${adjusting.session_id}/adjust/`
      : `/hr/overtime-review/${adjusting.id}/adjust/`
    const ok = await act(`adjust:${adjusting.id}`, () => api.post(url, {
      started_at: values.started_at.format('YYYY-MM-DDTHH:mm:ss'),
      ended_at: values.ended_at.format('YYYY-MM-DDTHH:mm:ss'),
      reason: values.reason,
    }), 'Đã chỉnh giờ — dòng chuyển về Chờ duyệt')
    if (ok) setAdjusting(null)
  }

  const submitCancel = async () => {
    const { reason } = await cancelForm.validateFields()
    const ok = await act(`cancel:${cancelling.id}`, () => api.post(`/hr/overtime-review/tickets/${cancelling.id}/cancel/`, { reason }),
      'Đã hủy phiếu OT')
    if (ok) setCancelling(null)
  }

  const toggle = (id, on) => setSelected((prev) => (on ? [...new Set([...prev, id])] : prev.filter((pk) => pk !== id)))

  const bulkApprove = async () => {
    setBusy('bulk')
    try {
      const response = await api.post('/hr/overtime-review/bulk-approve/', { ids: selected })
      const { approved = [], skipped = [] } = response.data || {}
      if (approved.length) message.success(`Đã duyệt ${approved.length} dòng`)
      if (skipped.length) {
        const names = Object.fromEntries(rows.map((row) => [row.id, row.name]))
        Modal.warning({
          title: `${skipped.length} dòng chưa duyệt được`,
          content: (
            <ul style={{ paddingLeft: 18, margin: 0 }}>
              {skipped.map((item) => <li key={item.id}><b>{names[item.id] || `#${item.id}`}</b>: {item.reason}</li>)}
            </ul>
          ),
        })
      }
      await load()
      onChanged?.()
    } catch (err) {
      message.error(errorText(err, 'Không duyệt được'))
    } finally {
      setBusy('')
    }
  }

  const cards = REVIEW_MODES.map((item) => ({
    ...item,
    value: counts[item.key] ?? 0,
    suffix: item.key === 'awaiting' ? 'phiếu' : 'lượt',
  }))
  const cancelledStarted = cancelling && !['planned'].includes(cancelling.head.session_status)
  const cancelApproved = cancelling?.members.some((row) => ['approved', 'auto_approved'].includes(row.review_status))

  return (
    <div className="ot-review">
      <StatCards items={cards} activeKey={mode} onItemClick={setMode} loading={loading && !data} />
      <PageToolbar
        left={(
          <>
            {selectable && canReview && approvable.length ? (
              <Button onClick={() => setSelected(approvable.map((row) => row.id))}>
                Chọn tất cả có thể duyệt ({approvable.length})
              </Button>
            ) : null}
            {!isMobile ? (
              <span className="cov-muted">
                Không tự duyệt: nhắc sau {data?.review_remind_hours ?? 24} giờ, chuyển cấp trên sau {data?.escalate_hours ?? 48} giờ
                {counts.open ? ` · ${counts.open} người đang OT` : ''}
              </span>
            ) : null}
          </>
        )}
        right={(
          <>
            {periodControl}
            <ReloadButton onClick={load} loading={loading} />
          </>
        )}
      />
      {selectable ? (
        <BulkBar count={selected.length} onClear={() => setSelected([])}>
          <Popconfirm
            title={`Duyệt ${selected.length} dòng đã chọn?`}
            description="Phiếu chưa duyệt được duyệt cả phiếu; giờ của từng người đã xong được duyệt. Dòng không duyệt được sẽ báo lý do."
            okText="Duyệt"
            cancelText="Hủy"
            onConfirm={bulkApprove}
          >
            <Button type="primary" icon={<CheckOutlined />} loading={busy === 'bulk'}>Duyệt đã chọn</Button>
          </Popconfirm>
        </BulkBar>
      ) : null}
      {!canReview && data ? (
        <Alert type="info" showIcon message="Bạn chỉ xem được. Duyệt / chỉnh giờ / hủy phiếu OT cần quyền Duyệt OT (hoặc Sửa Chấm công)." />
      ) : null}
      <Spin spinning={loading && !rows.length}>
        {tickets.length ? (
          <div className="ot-review__list">
            {tickets.map((ticket) => (
              <TicketCard
                key={ticket.id}
                ticket={ticket}
                canReview={canReview}
                busy={busy}
                isMobile={isMobile}
                selectable={selectable}
                selected={selected}
                onSelect={toggle}
                actions={actions}
              />
            ))}
          </div>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={EMPTY_TEXT[mode]} />
        )}
      </Spin>

      <Modal
        title={rejecting ? `${rejecting.ticket ? 'Từ chối phiếu OT' : 'Từ chối OT'} — ${rejecting.ticket ? rejecting.label : rejecting.name}` : 'Từ chối OT'}
        open={Boolean(rejecting)}
        onCancel={() => setRejecting(null)}
        onOk={submitReject}
        okText="Từ chối"
        okButtonProps={{ danger: true }}
        cancelText="Đóng"
        confirmLoading={Boolean(rejecting) && busy === `reject:${rejecting?.id}`}
        destroyOnClose
      >
        {rejecting?.ticket ? (
          <Alert type="info" showIcon style={{ marginBottom: 12 }}
            message={{
              planned: 'Phiếu chưa bắt đầu: từ chối = hủy phiếu (bỏ cả ô Tăng ca trên lưới), nhân viên không bắt đầu OT được.',
              open: 'Phiếu đang OT: chỉ gắn cờ «Bị từ chối khi đã bắt đầu» — xử lý giờ từng người sau khi kết thúc.',
            }[rejecting.session_status] || 'Phiếu đã làm xong: giờ của mọi người còn chờ duyệt bị từ chối (người đã duyệt giữ nguyên).'} />
        ) : null}
        <Form form={rejectForm} layout="vertical">
          <Form.Item name="note" label="Lý do" rules={[{ required: true, whitespace: true, message: 'Nhập lý do từ chối' }]}>
            <Input.TextArea rows={3} maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={cancelling ? `Hủy phiếu OT — ${cancelling.head.label || ''} · ${dayText(cancelling.head.work_date)}` : 'Hủy phiếu OT'}
        open={Boolean(cancelling)}
        onCancel={() => setCancelling(null)}
        onOk={submitCancel}
        okText="Hủy phiếu"
        okButtonProps={{ danger: true }}
        cancelText="Đóng"
        confirmLoading={Boolean(cancelling) && busy === `cancel:${cancelling?.id}`}
        destroyOnClose
      >
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={cancelledStarted
            ? `Phiếu bị hủy cho cả ${cancelling.members.length} người${cancelApproved ? ', giờ đã duyệt bị gỡ khỏi Bảng OT' : ''}. Phiếu và nhật ký vẫn lưu để tra soát.`
            : 'Phiếu chưa bắt đầu: bỏ cả ô Tăng ca trên lưới (nếu có) và báo Telegram cho người liên quan.'}
        />
        <Form form={cancelForm} layout="vertical">
          <Form.Item name="reason" label="Lý do hủy" rules={[{ required: true, whitespace: true, message: 'Nhập lý do hủy' }]}>
            <Input.TextArea rows={2} maxLength={255} placeholder="Ví dụ: xin nhầm việc, trùng phiếu, không cần ở lại" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={adjusting ? `Chỉnh giờ OT — ${adjusting.name}` : 'Chỉnh giờ OT'}
        open={Boolean(adjusting)}
        onCancel={() => setAdjusting(null)}
        onOk={submitAdjust}
        okText="Lưu"
        cancelText="Đóng"
        confirmLoading={Boolean(adjusting) && busy === `adjust:${adjusting?.id}`}
        destroyOnClose
      >
        <Alert type="info" showIcon style={{ marginBottom: 12 }}
          message={adjusting?.ticket
            ? 'Ghi cùng giờ cho mọi người chưa duyệt trong phiếu (người về sớm thì chỉnh riêng từng dòng). Sau khi lưu, các dòng về Chờ duyệt — bấm Duyệt để vào Bảng OT.'
            : 'Giờ gốc (theo ảnh) vẫn giữ trong nhật ký. Sau khi chỉnh, dòng về Chờ duyệt.'} />
        <Form form={adjustForm} layout="vertical">
          <Form.Item name="started_at" label="Bắt đầu" rules={[{ required: true, message: 'Chọn giờ bắt đầu' }]}>
            <DateTimeField showTime={{ format: 'HH:mm', minuteStep: 5 }} format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            name="ended_at"
            label="Kết thúc"
            dependencies={['started_at']}
            rules={[
              { required: true, message: 'Chọn giờ kết thúc' },
              ({ getFieldValue }) => ({
                validator: (_, value) => (!value || !getFieldValue('started_at') || value.isAfter(getFieldValue('started_at'))
                  ? Promise.resolve()
                  : Promise.reject(new Error('Kết thúc phải sau bắt đầu'))),
              }),
            ]}
          >
            <DateTimeField showTime={{ format: 'HH:mm', minuteStep: 5 }} format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="reason" label="Lý do chỉnh" rules={[{ required: true, whitespace: true, message: 'Nhập lý do chỉnh giờ' }]}>
            <Input.TextArea rows={2} maxLength={500} placeholder="Ví dụ: camera cho thấy về lúc 20:00" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
