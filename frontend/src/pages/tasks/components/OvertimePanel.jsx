import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, Radio, Select, Space, TimePicker, message } from 'antd'
import { CameraOutlined, ClockCircleOutlined, DownOutlined, MoonOutlined, RightOutlined, StopOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import StatusTag from '../../../components/ui/StatusTag'
import DateTimeField from '../../../components/ui/DateTimeField'
import TravelModal from './TravelModal'
import {
  cancelOvertime,
  confirmOvertime,
  createTravel,
  endOvertime,
  fetchOvertime,
  overtimeJoin,
  overtimeLeave,
  requestOvertime,
  startOvertime,
  stayOvertime,
} from '../api'
import { OT_CONFIRM_LABELS, OT_REVIEW_LABELS } from '../constants'

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/** 150 phút → "2,5". */
export const otHours = (minutes) => {
  const text = ((minutes || 0) / 60).toFixed(1).replace('.', ',')
  return text.endsWith(',0') ? text.slice(0, -2) : text
}

/** Giờ trong phiên; khác ngày bắt đầu thì kèm ngày (phiên qua đêm). */
const clock = (iso, baseDay) => {
  if (!iso) return '—'
  const at = dayjs(iso)
  return baseDay && at.format('YYYY-MM-DD') !== baseDay ? at.format('HH:mm DD/MM') : at.format('HH:mm')
}

function MemberRow({ member, session, closed }) {
  const confirm = OT_CONFIRM_LABELS[member.confirm_status]
  const review = OT_REVIEW_LABELS[member.review_status]
  return (
    <li className="task-ot__member">
      <span className="task-ot__name">{member.name}</span>
      {closed ? (
        <span className="task-ot__hours">
          {clock(member.started_at, session.work_date)} → {clock(member.ended_at, session.work_date)}
          {' · '}<b>{otHours(member.ot_minutes)} giờ{session.is_travel ? ' di chuyển' : ''}</b>
          {member.night_minutes ? ` (đêm ${otHours(member.night_minutes)})` : ''}
        </span>
      ) : (
        <span className="task-ot__hours">
          {member.left_at ? `Về lúc ${clock(member.left_at, session.work_date)}` : (session.is_travel ? 'Đang đi' : 'Đang làm')}
        </span>
      )}
      {closed ? (
        <span className="task-ot__tags">
          {confirm ? <StatusTag tone={confirm.tone}>{confirm.label}</StatusTag> : null}
          {review ? <StatusTag tone={review.tone}>{review.label}</StatusTag> : null}
          {member.flag_labels.map((label) => <StatusTag key={label} tone="warning">{label}</StatusTag>)}
        </span>
      ) : null}
    </li>
  )
}

export function SessionCard({ session, canAct, busy, onLeave, onJoin, onEnd, onCancel }) {
  const closed = session.status !== 'open'
  const present = session.members.filter((member) => !member.left_at)
  const [leaver, setLeaver] = useState(null)
  const [joiner, setJoiner] = useState(null)
  if (session.status === 'cancelled' && !session.started_at) {
    // Phiếu hủy trước khi bắt đầu: không có giờ, không có trạng thái làm
    return (
      <div className="task-ot__session">
        <div className="task-ot__session-head">
          <strong>{dayjs(session.work_date).format('DD/MM')} · {session.ot_source_label} — hủy trước khi bắt đầu</strong>
          <StatusTag tone="neutral">{session.status_label}</StatusTag>
        </div>
        <div className="task-ot__sub">Người làm: {session.members.map((member) => member.name).join(', ') || '—'}</div>
        {session.cancel_reason ? <div className="task-muted">Lý do: {session.cancel_reason}</div> : null}
      </div>
    )
  }
  return (
    <div className={`task-ot__session${closed ? '' : ' is-open'}`}>
      <div className="task-ot__session-head">
        <strong>
          {session.is_travel ? `🚐 ${session.ot_source_label} · ` : ''}
          {closed ? `${dayjs(session.work_date).format('DD/MM')} · ` : ''}
          {clock(session.started_at)} → {closed ? clock(session.ended_at, session.work_date) : (session.is_travel ? 'đang đi' : 'đang làm')}
        </strong>
        <StatusTag tone={closed ? (session.status === 'cancelled' ? 'neutral' : 'success') : 'info'}>
          {session.status_label}
        </StatusTag>
      </div>
      <div className="task-ot__sub">
        Người phụ trách: {session.lead_name}
        {!closed && !session.is_travel ? ` · ${present.length}/${session.members.length} người còn làm` : ''}
        {session.is_travel ? ' · hệ số 1, chỉ phần ngoài giờ hành chính' : ''}
      </div>
      <TravelRoute session={session} />
      <ul className="task-ot__members">
        {session.members.map((member) => (
          <MemberRow key={member.id} member={member} session={session} closed={closed && session.status !== 'cancelled'} />
        ))}
      </ul>
      {!closed && session.is_lead && canAct ? (
        <div className="task-ot__actions">
          {present.length > 1 && !session.is_travel ? (
            <span className="task-ot__leave">
              <Select
                size="middle"
                placeholder="Có người về…"
                value={leaver}
                onChange={setLeaver}
                options={present.map((member) => ({ value: member.user_id, label: member.name }))}
                style={{ minWidth: 160 }}
              />
              <Button
                disabled={!leaver || Boolean(busy)}
                loading={busy === `leave:${session.id}`}
                onClick={() => onLeave(session, leaver, () => setLeaver(null))}
              >
                Ghi về
              </Button>
            </span>
          ) : null}
          {session.join_options?.length && !session.is_travel ? (
            <span className="task-ot__leave">
              <Select
                size="middle"
                placeholder="Có người đến…"
                value={joiner}
                onChange={setJoiner}
                options={session.join_options.map((person) => ({ value: person.id, label: person.name }))}
                style={{ minWidth: 160 }}
              />
              <Button
                disabled={!joiner || Boolean(busy)}
                loading={busy === `join:${session.id}`}
                onClick={() => onJoin(session, joiner, () => setJoiner(null))}
              >
                Ghi vào
              </Button>
            </span>
          ) : null}
          <Button
            type="primary"
            danger
            icon={<StopOutlined />}
            loading={busy === `end:${session.id}`}
            disabled={Boolean(busy)}
            onClick={() => onEnd(session)}
          >
            {session.is_travel ? '📍 Đã đến nơi – gửi ảnh' : '🏁 Xong việc – gửi ảnh'}
          </Button>
          {session.can_cancel ? (
            <Button type="text" disabled={Boolean(busy)} onClick={() => onCancel(session)}>Hủy (bấm nhầm)</Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** Phiếu di chuyển: chặng «A → B» (đi từ công ty / đi tiếp / về) + người đã đến nơi, việc đã xong mà chưa ghi chặng về. */
export function TravelRoute({ session }) {
  if (!session?.is_travel || (!session.travel_route && !session.no_return?.length)) return null
  return (
    <div className="task-ot__sub">
      {session.travel_route ? <>Chặng: <b>{session.travel_route}</b></> : null}
      {session.no_return?.length ? (
        <>
          {' '}
          <StatusTag tone="warning">Chưa ghi chiều về</StatusTag>
          {' '}{session.no_return.join(', ')}
        </>
      ) : null}
    </div>
  )
}

/** Phiếu OT đã tạo trước, chưa bắt đầu (B1 / B2 / B3): giờ dự kiến, người, trạng thái duyệt. */
function PlannedCard({ session, onCancel, onStartTravel, canAct, busy }) {
  const tone = session.approval === 'pending' ? 'warning' : 'info'
  const startTravel = session.is_travel && session.is_lead && canAct && onStartTravel
  return (
    <div className="task-ot__session">
      <div className="task-ot__session-head">
        <strong>
          {session.is_travel ? '🚐 ' : ''}{session.ot_source_label} · {dayjs(session.work_date).format('DD/MM')}{' '}
          {session.planned_start ? clock(session.planned_start) : ''}
          {session.planned_end ? ` → ${clock(session.planned_end)}` : ''}
        </strong>
        <StatusTag tone={tone}>{session.approval_label}</StatusTag>
      </div>
      <div className="task-ot__sub">
        Người phụ trách: {session.lead_name}
        {session.is_travel ? ' · Người đi: ' : ' · Người làm: '}{session.members.map((member) => member.name).join(', ') || '—'}
        {session.must_travel ? ' · Phải đến công trình khác' : ''}
      </div>
      <TravelRoute session={session} />
      {session.reason ? <div className="task-muted">{session.reason}</div> : null}
      {startTravel || session.can_cancel_plan ? (
        <div className="task-ot__actions">
          {startTravel ? (
            <Button
              type="primary"
              icon={<CameraOutlined />}
              loading={busy === `ticket:${session.id}`}
              disabled={Boolean(busy)}
              onClick={() => onStartTravel(session)}
            >
              🚐 Bắt đầu di chuyển – gửi ảnh
            </Button>
          ) : null}
          {session.can_cancel_plan ? (
            <Button size="small" type="text" danger icon={<StopOutlined />} onClick={() => onCancel(session)}>
              Hủy phiếu
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

/** asking = người phụ trách «Xin tăng ca» (phiếu Chờ duyệt, lý do bắt buộc); không thì quản lý «Yêu cầu tăng ca». */
function RequestModal({ open, asking = false, state, isProject, projectTaskId, onPickProjectTask, onClose, onSubmit, busy }) {
  const [members, setMembers] = useState([])
  const [start, setStart] = useState(null)
  const [end, setEnd] = useState(null)
  const [travel, setTravel] = useState(false)
  const [note, setNote] = useState('')
  const candidates = state?.candidates || []

  useEffect(() => {
    if (!open) return
    setStart(dayjs().hour(17).minute(30).second(0))
    setEnd(null)
    setTravel(false)
    setNote('')
  }, [open])
  useEffect(() => { setMembers(candidates.map((person) => person.id)) }, [candidates.length, projectTaskId])

  const invalid = !members.length || !start || !end || (isProject && !projectTaskId) || !end.isAfter(start)
    || (asking && !note.trim())
  return (
    <Modal
      title={asking ? 'Xin tăng ca' : 'Yêu cầu tăng ca'}
      open={open}
      onCancel={onClose}
      okText={asking ? 'Gửi xin duyệt' : 'Gửi yêu cầu'}
      cancelText="Hủy"
      okButtonProps={{ disabled: invalid }}
      confirmLoading={busy}
      onOk={() => onSubmit({
        member_ids: members,
        planned_start: start.toISOString(),
        planned_end: end.toISOString(),
        must_travel: travel,
        note,
        project_task_id: isProject ? projectTaskId : null,
      })}
      destroyOnClose
    >
      <div className="task-ot__pick">
        {isProject ? (
          <Select
            placeholder="Chọn Công việc làm OT"
            value={projectTaskId}
            onChange={onPickProjectTask}
            options={(state?.project_tasks || []).map((item) => ({ value: item.id, label: item.name }))}
            notFoundContent="Hôm nay không có Công việc nào trên lưới phân công"
            style={{ width: '100%' }}
          />
        ) : null}
        {candidates.length ? (
          <>
            <div className="task-muted">Người làm OT (người trên lưới phân công hôm nay):</div>
            <Checkbox.Group
              className="task-ot__people"
              value={members}
              onChange={setMembers}
              options={candidates.map((person) => ({ value: person.id, label: person.name }))}
            />
          </>
        ) : (!isProject || projectTaskId) ? (
          <Alert type="info" showIcon message="Không có ai trên lưới phân công hôm nay được tính OT." />
        ) : null}
        <div className="task-muted">Bắt đầu dự kiến</div>
        <DateTimeField showTime={{ format: "HH:mm" }} format="DD/MM/YYYY HH:mm" allowClear={false} value={start} onChange={setStart} style={{ width: "100%" }} />
        <div className="task-muted">Dự kiến xong (bắt buộc)</div>
        <DateTimeField showTime={{ format: "HH:mm" }} format="DD/MM/YYYY HH:mm" value={end} onChange={setEnd} style={{ width: "100%" }} />
        {!asking ? (
          <Checkbox checked={travel} onChange={(event) => setTravel(event.target.checked)}>
            Phải đến công trình khác (tính tối thiểu gọi ra)
          </Checkbox>
        ) : null}
        {asking ? <div className="task-muted">Lý do (bắt buộc)</div> : null}
        <Input.TextArea
          rows={2}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder={asking ? 'Ví dụ: khách chỉ cho thi công sau 18:00' : 'Ghi chú cho người phụ trách'}
        />
        <div className="task-muted">
          {asking
            ? 'Phiếu Chờ duyệt: quản lý nhận tin Telegram để Duyệt / Từ chối (Sự cố: làm ngay, duyệt sau). Tới giờ bấm Bắt đầu – gửi ảnh.'
            : 'Phiếu Đã duyệt trước nếu bạn có quyền duyệt OT (không thì Chờ duyệt); người phụ trách nhận tin Telegram và bấm Bắt đầu khi tới giờ.'}
        </div>
      </div>
    </Modal>
  )
}

/** «Cần ở lại» (B2, đặc tả 7.3): ai ở lại · dự kiến xong · lý do — cùng luật với luồng trên bot. */
function StayModal({ open, state, busy, onClose, onSubmit }) {
  const candidates = state?.candidates || []
  const [members, setMembers] = useState([])
  const [end, setEnd] = useState(null)
  const [reason, setReason] = useState('')
  const [other, setOther] = useState('')

  useEffect(() => {
    if (!open) return
    setMembers(candidates.map((person) => person.id))
    setEnd(null)
    setReason((state?.stay_reasons || [])[0] || '')
    setOther('')
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const reasonText = reason === '__other' ? other.trim() : reason
  const nowHour = dayjs().hour()
  const hours = (state?.quick_hours || []).filter((hour) => hour > nowHour)
  return (
    <Modal
      title="Cần ở lại làm ngoài giờ"
      open={open}
      onCancel={onClose}
      okText="Gửi"
      cancelText="Hủy"
      okButtonProps={{ disabled: !members.length || !reasonText || !end }}
      confirmLoading={busy}
      onOk={() => onSubmit({ member_ids: members, planned_end: end.toISOString(), reason: reasonText })}
      destroyOnClose
    >
      <div className="task-ot__pick">
        <div className="task-muted">(1) Ai ở lại?</div>
        <Checkbox.Group
          className="task-ot__people"
          value={members}
          onChange={setMembers}
          options={candidates.map((person) => ({ value: person.id, label: person.name }))}
        />
        <div className="task-muted">(2) Dự kiến xong lúc (bắt buộc)</div>
        <Space size={6} wrap>
          {hours.map((hour) => (
            <Button
              key={hour}
              size="small"
              type={end && end.hour() === hour && end.minute() === 0 ? 'primary' : 'default'}
              onClick={() => setEnd(dayjs().hour(hour).minute(0).second(0))}
            >
              {hour}h
            </Button>
          ))}
          <TimePicker
            size="small"
            format="HH:mm"
            minuteStep={5}
            value={end}
            onChange={(time) => setEnd(time ? dayjs().hour(time.hour()).minute(time.minute()).second(0) : null)}
            placeholder="Khác…"
          />
        </Space>
        <div className="task-muted">(3) Lý do</div>
        <Radio.Group value={reason} onChange={(event) => setReason(event.target.value)}>
          <Space direction="vertical">
            {(state?.stay_reasons || []).map((text) => <Radio key={text} value={text}>{text}</Radio>)}
            <Radio value="__other">Khác</Radio>
          </Space>
        </Radio.Group>
        {reason === '__other' ? (
          <Input maxLength={500} value={other} onChange={(event) => setOther(event.target.value)} placeholder="Ghi lý do" />
        ) : null}
        <div className="task-muted">Sự cố: làm ngay (duyệt sau). Loại việc khác: chờ quản lý duyệt.</div>
      </div>
    </Modal>
  )
}

/**
 * Khối "Ngoài giờ (OT)" trong chi tiết việc: người phụ trách bắt đầu / kết thúc phiên OT bằng ảnh chụp tại chỗ
 * (giờ = lúc máy chủ nhận ảnh), ghi người về sớm; người được ghi OT tự xác nhận Đúng / Không đúng.
 * Ẩn hẳn khi máy chủ chưa bật tính năng.
 */
// Dòng tóm tắt khi khối OT thu gọn
const sessionDay = (session) => String(session?.work_date || '').slice(0, 10)

function otBrief(state, day) {
  const running = (state.open_sessions || []).length
  const planned = (state.planned || []).length
  const pending = (state.my_pending || []).length
  const parts = []
  if (running) parts.push(`${running} phiên đang chạy`)
  if (pending) parts.push(`${pending} cần xác nhận giờ`)
  if (planned) parts.push(`${planned} phiếu chưa bắt đầu`)
  const onDay = day ? (state.recent || []).filter((session) => sessionDay(session) === day).length : 0
  if (onDay) parts.push(`${onDay} phiên ngày ${dayjs(day).format('DD/MM')}`)
  if (!parts.length && (state.recent || []).length) parts.push(`${state.recent.length} phiên gần đây`)
  return parts.length ? parts.join(' · ') : 'Chưa có phiếu'
}

// day = ngày đang chọn ở «Theo ngày»: phiên OT đã xong / đã hủy của ngày đó hiện đầu khối (2026-12-10, trước nằm trong khối ngày)
export default function OvertimePanel({ task, open, canAct, onPhotosChanged, onRecentChange, day = '', autoTravel = '' }) {
  const [state, setState] = useState(null)
  const [busy, setBusy] = useState('')
  const [picking, setPicking] = useState(false)
  const [selected, setSelected] = useState([])
  const [projectTaskId, setProjectTaskId] = useState(null)
  const [dispute, setDispute] = useState(null)
  const [disputeNote, setDisputeNote] = useState('')
  const [requesting, setRequesting] = useState(false)
  const [staying, setStaying] = useState(false)
  const [traveling, setTraveling] = useState(false)
  // Khối thu gọn mặc định; tự mở khi có việc cần làm ngay (đang OT / đang đi, chờ xác nhận giờ, phiếu chưa bắt đầu)
  const [expanded, setExpanded] = useState(false)
  const [otherOpen, setOtherOpen] = useState(false)
  const autoTravelDone = useRef('')
  const fileRef = useRef(null)
  const shot = useRef(null)
  const recent = state?.recent
  useEffect(() => {
    onRecentChange?.(Array.isArray(recent) ? recent : [])
  }, [recent, onRecentChange])

  const sourceType = task?.source_type
  const sourceId = task?.source_id
  const isProject = sourceType === 'project'

  const load = useCallback(async (ptId = projectTaskId) => {
    if (!sourceType || !sourceId) return
    try {
      const data = await fetchOvertime(sourceType, sourceId, isProject ? ptId : null)
      setState(data)
      setSelected((data?.candidates || []).map((person) => person.id))
    } catch {
      setState(null)
    }
  }, [sourceType, sourceId, isProject, projectTaskId])

  useEffect(() => {
    setPicking(false)
    setProjectTaskId(null)
    setExpanded(false)
    if (open) load(null)
  }, [open, sourceType, sourceId])

  // ?travel=out|back (hộp «Tiếp theo?» sau Xác nhận hoàn thành): mở sẵn hộp di chuyển đúng chiều, một lần / việc
  const travelState = state?.travel
  useEffect(() => {
    const key = `${sourceType}:${sourceId}:${autoTravel}`
    if (!open || !autoTravel || !travelState || autoTravelDone.current === key) return
    autoTravelDone.current = key
    const allowed = autoTravel === 'back' ? travelState.has_outbound : travelState.can_go
    if (allowed && ((travelState.can_start && canAct) || travelState.can_plan)) setTraveling(true)
  }, [open, autoTravel, travelState, sourceType, sourceId, canAct])

  const needsAttention = Boolean(
    (state?.open_sessions || []).length || (state?.my_pending || []).length || (state?.planned || []).length,
  )
  useEffect(() => {
    if (needsAttention || traveling) setExpanded(true)
  }, [needsAttention, traveling])

  if (!state?.enabled) return null

  const openSessions = state.open_sessions || []
  const hasOpenHere = isProject
    ? openSessions.some((session) => session.project_task_id === projectTaskId)
    : openSessions.length > 0
  // Một nút theo bước kế tiếp (đặc tả OT 8.1) — cùng nguồn với nút trên bot (services/ot_flow.next_step)
  const step = state.next_step?.step || null
  // Dự án: chọn Công việc trước rồi mới biết bước kế tiếp của Công việc đó
  const canStart = canAct && state.is_lead && !hasOpenHere && (step === 'start' || isProject)
  const startReady = step === 'start'
  const canStay = canAct && state.is_lead && step === 'stay'

  const afterChange = async () => {
    await load()
    onPhotosChanged?.()
  }

  const takePhoto = (kind, sessionId, extra = null) => {
    shot.current = { kind, sessionId, extra }
    fileRef.current?.click()
  }

  const onFile = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    const pending = shot.current
    shot.current = null
    if (!file || !pending) return
    if (pending.kind === 'travel') {
      setBusy('travel')
      try {
        await createTravel({ sourceType, sourceId, ...pending.extra, photo: file })
        message.success('Đã bắt đầu di chuyển. Tới nơi bấm 📍 Đã đến nơi và gửi ảnh.')
        setTraveling(false)
        await afterChange()
      } catch (err) {
        message.error(errorText(err, 'Không bắt đầu được di chuyển'))
      } finally {
        setBusy('')
      }
      return
    }
    if (pending.kind === 'ticket') {
      setBusy(`ticket:${pending.sessionId}`)
      try {
        await startOvertime({ sourceType, sourceId, ticketId: pending.sessionId, photo: file })
        message.success('Đã bắt đầu di chuyển. Giờ khởi hành là lúc hệ thống nhận ảnh.')
        await afterChange()
      } catch (err) {
        message.error(errorText(err, 'Không bắt đầu được di chuyển'))
      } finally {
        setBusy('')
      }
      return
    }
    if (pending.kind === 'start') {
      setBusy('start')
      try {
        await startOvertime({ sourceType, sourceId, projectTaskId, memberIds: selected, photo: file })
        message.success('Đã bắt đầu OT. Giờ bắt đầu là lúc hệ thống nhận ảnh.')
        setPicking(false)
        await afterChange()
      } catch (err) {
        message.error(errorText(err, 'Không bắt đầu được OT'))
      } finally {
        setBusy('')
      }
      return
    }
    setBusy(`end:${pending.sessionId}`)
    try {
      const ended = await endOvertime(pending.sessionId, file)
      message.success(ended?.is_travel
        ? 'Đã ghi giờ đến nơi. Mỗi người sẽ nhận tin xác nhận giờ di chuyển.'
        : 'Đã kết thúc OT. Mỗi người sẽ nhận tin xác nhận giờ.')
      await afterChange()
    } catch (err) {
      message.error(errorText(err, 'Không kết thúc được OT'))
    } finally {
      setBusy('')
    }
  }

  const join = async (session, userId, reset) => {
    setBusy(`join:${session.id}`)
    try {
      await overtimeJoin(session.id, userId)
      message.success('Đã ghi người vào (giờ vào = lúc bấm)')
      reset()
      await load()
    } catch (err) {
      message.error(errorText(err, 'Không thêm được người vào phiên'))
    } finally {
      setBusy('')
    }
  }

  const leave = async (session, userId, reset) => {
    setBusy(`leave:${session.id}`)
    try {
      await overtimeLeave(session.id, userId)
      message.success('Đã ghi giờ về (lúc bấm)')
      reset()
      await load()
    } catch (err) {
      message.error(errorText(err, 'Không ghi được giờ về'))
    } finally {
      setBusy('')
    }
  }

  const cancel = (session) => {
    Modal.confirm({
      title: 'Hủy phiên OT bấm nhầm?',
      content: 'Phiên bị hủy không tính giờ cho ai. Chỉ hủy được trong 30 phút đầu.',
      okText: 'Hủy phiên',
      okButtonProps: { danger: true },
      cancelText: 'Giữ lại',
      onOk: async () => {
        try {
          await cancelOvertime(session.id, 'Người phụ trách hủy trên web (bấm nhầm)')
          message.success('Đã hủy phiên OT')
          await load()
        } catch (err) {
          message.error(errorText(err, 'Không hủy được phiên OT'))
        }
      },
    })
  }

  const confirm = async (member, agreed, note = '') => {
    setBusy(`confirm:${member.id}`)
    try {
      await confirmOvertime(member.id, agreed, note)
      message.success(agreed ? 'Đã xác nhận giờ OT' : 'Đã báo không đúng, quản lý sẽ kiểm tra')
      setDispute(null)
      setDisputeNote('')
      await load()
    } catch (err) {
      message.error(errorText(err, 'Không gửi được xác nhận'))
    } finally {
      setBusy('')
    }
  }

  const submitRequest = async (body) => {
    setBusy('request')
    try {
      await requestOvertime({ source_type: sourceType, source_id: sourceId, ...body })
      message.success(state.can_ask ? 'Đã gửi xin tăng ca — chờ quản lý duyệt' : 'Đã tạo phiếu tăng ca và báo người phụ trách')
      setRequesting(false)
      await load()
    } catch (err) {
      message.error(errorText(err, 'Không tạo được yêu cầu OT'))
    } finally {
      setBusy('')
    }
  }

  const cancelPlanned = (session) => {
    let reason = ''
    Modal.confirm({
      title: 'Hủy phiếu OT chưa bắt đầu?',
      content: (
        <div>
          <p className="task-muted">
            Người phụ trách và người làm OT nhận tin báo hủy. Phiếu lập từ lưới phân công thì ô Tăng ca cũng được bỏ.
            Hủy xong có thể tạo lại phiếu đúng.
          </p>
          <Input.TextArea rows={2} maxLength={200} placeholder="Lý do (ví dụ: tạo nhầm giờ)" onChange={(e) => { reason = e.target.value }} />
        </div>
      ),
      okText: 'Hủy phiếu',
      okButtonProps: { danger: true },
      cancelText: 'Giữ lại',
      onOk: async () => {
        try {
          await cancelOvertime(session.id, reason.trim() || 'Hủy phiếu tạo nhầm')
          message.success('Đã hủy phiếu OT')
          await load()
        } catch (err) {
          message.error(errorText(err, 'Không hủy được phiếu OT'))
        }
      },
    })
  }

  const submitStay = async (body) => {
    setBusy('stay')
    try {
      const ticket = await stayOvertime({ source_type: sourceType, source_id: sourceId, ...body })
      message.success(ticket?.approval === 'pending'
        ? 'Đã gửi xin OT, chờ quản lý duyệt'
        : 'Đã tạo phiếu OT. Khi bắt đầu làm ngoài giờ, bấm Bắt đầu – gửi ảnh')
      setStaying(false)
      await load()
    } catch (err) {
      message.error(errorText(err, 'Không gửi được yêu cầu ở lại'))
    } finally {
      setBusy('')
    }
  }

  const submitTravel = async ({ now, ...body }) => {
    if (now) {
      // Khởi hành ngay: chụp ảnh trước, gửi kèm ảnh (giờ đi = lúc máy chủ nhận ảnh)
      takePhoto('travel', null, body)
      return
    }
    setBusy('travel')
    try {
      await createTravel({ sourceType, sourceId, ...body })
      message.success('Đã lập phiếu di chuyển và báo người phụ trách qua Telegram')
      setTraveling(false)
      await load()
    } catch (err) {
      message.error(errorText(err, 'Không lập được phiếu di chuyển'))
    } finally {
      setBusy('')
    }
  }

  const pickProjectTask = (value) => {
    setProjectTaskId(value)
    load(value)
  }

  return (
    <section className="task-fold task-ot">
      <button
        type="button"
        className="task-info__toggle task-ot__toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="task-info__chevron">{expanded ? <DownOutlined /> : <RightOutlined />}</span>
        <span className="task-info__toggle-title">Ngoài giờ (OT) · Di chuyển</span>
        {!expanded ? <span className="task-info__brief">{otBrief(state, day)}</span> : null}
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={onFile}
      />

      <div className="task-ot__body" hidden={!expanded}>

      {(state.my_pending || []).map((member) => (
        <div key={member.id} className="task-ot__confirm">
          <div>
            <b>{member.is_travel ? 'Xác nhận giờ di chuyển của bạn' : 'Xác nhận giờ OT của bạn'}</b>
            <span>
              {dayjs(member.started_at).format('DD/MM')}: {clock(member.started_at)} → {clock(member.ended_at, dayjs(member.started_at).format('YYYY-MM-DD'))}
              {' = '}<b>{otHours(member.ot_minutes)} giờ{member.is_travel ? ' di chuyển' : ''}</b>
              {member.night_minutes ? ` (đêm ${otHours(member.night_minutes)})` : ''}
            </span>
          </div>
          <div className="task-ot__actions">
            <Button type="primary" loading={busy === `confirm:${member.id}`} disabled={Boolean(busy)} onClick={() => confirm(member, true)}>
              Đúng
            </Button>
            <Button danger disabled={Boolean(busy)} onClick={() => setDispute(member)}>Không đúng</Button>
          </div>
        </div>
      ))}

      {openSessions.map((session) => (
        <SessionCard
          key={session.id}
          session={session}
          canAct={canAct}
          busy={busy}
          onLeave={leave}
          onJoin={join}
          onEnd={(item) => takePhoto('end', item.id)}
          onCancel={cancel}
        />
      ))}

      {(state.planned || []).map((session) => (
        <PlannedCard
          key={session.id}
          session={session}
          onCancel={cancelPlanned}
          canAct={canAct}
          busy={busy}
          onStartTravel={(item) => takePhoto('ticket', item.id)}
        />
      ))}

      {((state.travel?.can_start && canAct) || state.travel?.can_plan) && (state.travel?.can_go || state.travel?.has_outbound) ? (
        <Button onClick={() => setTraveling(true)} disabled={Boolean(busy)} loading={busy === 'travel'}>
          🚐 Di chuyển đi / về công trình
        </Button>
      ) : null}

      {state.can_request || (state.can_ask && canAct) ? (
        <Button icon={<MoonOutlined />} onClick={() => setRequesting(true)}>
          {state.can_request ? 'Yêu cầu tăng ca' : 'Xin tăng ca'}
        </Button>
      ) : null}

      {canAct && (step === 'wait' || step === 'early') ? (
        <div className="task-muted task-ot__hint">
          <ClockCircleOutlined /> {step === 'early' ? `${state.next_step.label}: ` : ''}{state.next_step.block}
        </div>
      ) : null}

      {canStay ? (
        <Button icon={<ClockCircleOutlined />} onClick={() => setStaying(true)}>⏱ Cần ở lại</Button>
      ) : null}

      {canStart && startReady && !isProject && !picking ? (
        <Button type="primary" icon={<CameraOutlined />} onClick={() => setPicking(true)}>📍 Bắt đầu – gửi ảnh</Button>
      ) : null}

      {canStart && (picking || isProject) ? (
        <div className="task-ot__pick">
          {isProject ? (
            <Select
              placeholder="Chọn Công việc làm OT"
              value={projectTaskId}
              onChange={pickProjectTask}
              options={(state.project_tasks || []).map((item) => ({ value: item.id, label: item.name }))}
              notFoundContent="Hôm nay không có Công việc nào trên lưới phân công"
              style={{ width: '100%' }}
            />
          ) : null}
          {isProject && projectTaskId && !startReady ? (
            <div className="task-muted">Công việc này chưa có phiếu OT hôm nay — lập Tăng ca trên lưới phân công hoặc chờ quản lý yêu cầu.</div>
          ) : null}
          {startReady && (!isProject || projectTaskId) ? (
            state.candidates?.length ? (
              <>
                <div className="task-muted">Chọn người ở lại làm OT (bỏ chọn người về đúng giờ):</div>
                <Checkbox.Group
                  className="task-ot__people"
                  value={selected}
                  onChange={setSelected}
                  options={state.candidates.map((person) => ({ value: person.id, label: person.name }))}
                />
              </>
            ) : (
              <Alert type="info" showIcon message="Không có ai trên lưới phân công hôm nay được tính OT." />
            )
          ) : null}
          {startReady ? (<>
          <div className="task-ot__actions">
            <Button
              type="primary"
              icon={<CameraOutlined />}
              loading={busy === 'start'}
              disabled={!selected.length || (isProject && !projectTaskId) || Boolean(busy)}
              onClick={() => takePhoto('start')}
            >
              Chụp ảnh bắt đầu ({selected.length} người)
            </Button>
            {!isProject ? <Button type="text" disabled={Boolean(busy)} onClick={() => setPicking(false)}>Hủy</Button> : null}
          </div>
          <div className="task-muted">Giờ bắt đầu là lúc hệ thống nhận ảnh, được in lên ảnh.</div>
          </>) : null}
        </div>
      ) : null}

      {/* Phiên đã xong / đã hủy: của ngày đang chọn trước, các ngày khác gom dưới (bấm mới hiện) */}
      {(() => {
        const recentList = state.recent || []
        if (!recentList.length) return null
        const dayList = day ? recentList.filter((session) => sessionDay(session) === day) : []
        const otherList = day ? recentList.filter((session) => sessionDay(session) !== day) : recentList
        return (
          <>
            {dayList.length ? (
              <div className="task-ot__recent">
                <div className="task-muted">Phiên ngày {dayjs(day).format('DD/MM')}</div>
                {dayList.map((session) => (
                  <SessionCard key={session.id} session={session} canAct={false} busy={busy} />
                ))}
              </div>
            ) : null}
            {otherList.length ? (
              <div className="task-ot__recent">
                <Button size="small" type="link" className="task-ot__others" onClick={() => setOtherOpen((v) => !v)}>
                  {otherOpen ? 'Ẩn' : 'Xem'} {day ? 'phiên các ngày khác' : 'các phiên gần đây'} · {otherList.length}
                </Button>
                {otherOpen ? otherList.map((session) => (
                  <SessionCard key={session.id} session={session} canAct={false} busy={busy} />
                )) : null}
              </div>
            ) : null}
          </>
        )
      })()}

      {!openSessions.length && !(state.recent || []).length && !(state.planned || []).length
        && !(state.my_pending || []).length && !canStart && !state.can_request && !state.can_ask ? (
        <div className="task-muted">Chưa có phiên OT nào trên phiếu này.</div>
      ) : null}

      </div>

      <TravelModal
        open={traveling}
        initialDirection={autoTravel === 'back' || autoTravel === 'out' ? autoTravel : ''}
        travel={state.travel ? { ...state.travel, can_start: Boolean(state.travel.can_start && canAct) } : null}
        busy={busy === 'travel'}
        onClose={() => setTraveling(false)}
        onSubmit={submitTravel}
      />

      <StayModal
        open={staying}
        state={state}
        busy={busy === 'stay'}
        onClose={() => setStaying(false)}
        onSubmit={submitStay}
      />

      <RequestModal
        open={requesting}
        asking={!state.can_request}
        state={state}
        isProject={isProject}
        projectTaskId={projectTaskId}
        onPickProjectTask={pickProjectTask}
        onClose={() => setRequesting(false)}
        onSubmit={submitRequest}
        busy={busy === 'request'}
      />

      <Modal
        title="Báo giờ OT không đúng"
        open={Boolean(dispute)}
        onCancel={() => setDispute(null)}
        onOk={() => confirm(dispute, false, disputeNote)}
        okText="Gửi"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
        confirmLoading={Boolean(dispute) && busy === `confirm:${dispute?.id}`}
        destroyOnClose
      >
        <p className="task-muted">Quản lý sẽ kiểm tra lại. Ghi giờ đúng của bạn (không bắt buộc).</p>
        <Input.TextArea
          rows={3}
          maxLength={500}
          value={disputeNote}
          onChange={(event) => setDisputeNote(event.target.value)}
          placeholder="Ví dụ: tôi về lúc 19:30"
        />
      </Modal>
    </section>
  )
}
