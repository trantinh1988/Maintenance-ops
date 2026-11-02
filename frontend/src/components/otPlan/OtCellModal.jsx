import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Input, Modal, TimePicker } from 'antd'
import dayjs from 'dayjs'
import StartHourField from './StartHourField'
import { quickHourValue } from './otPlanModel'

const WEEKDAY = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7']

/**
 * Popup ô lưới (đặc tả OT 6.1): khối Tăng ca của một người · một ngày.
 * target = { userId, name, date, shiftLabel, cell } · onSave(change) gửi thẳng lên ot-plan/, trả true khi lưu được.
 */
/** Giờ OT (xong, không có thì bắt đầu) của ngày cuối phiếu vượt giờ kết thúc phiếu → chuỗi cảnh báo. */
const pastJobEnd = (jobEnd, date, start, end) => {
  if (!jobEnd || !date) return ''
  const finish = dayjs(jobEnd)
  if (!finish.isValid() || finish.format('YYYY-MM-DD') !== date) return ''
  if (finish.hour() === 0 && finish.minute() === 0) return ''
  const otTime = end || start
  if (!otTime) return ''
  const [h, m] = otTime.split(':').map(Number)
  const otMinutes = h * 60 + m
  const jobMinutes = finish.hour() * 60 + finish.minute()
  return otMinutes > jobMinutes ? finish.format('HH:mm') : ''
}

export default function OtCellModal({ target, quickHours, jobEnd = null, canEdit, saving, onSave, onClose }) {
  const cell = target?.cell || null
  const [on, setOn] = useState(true)
  const [start, setStart] = useState(null)
  const [end, setEnd] = useState(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!target) return
    setOn(true)
    setStart(cell ? cell.planned_start : (quickHours?.length ? quickHourValue(quickHours[0]) : null))
    setEnd(cell?.planned_end || null)
    setNote(cell?.note || '')
  }, [target]) // eslint-disable-line react-hooks/exhaustive-deps

  const locked = Boolean(cell?.locked)
  const overJob = on ? pastJobEnd(jobEnd, target?.date, start, end) : ''
  const readOnly = !canEdit || locked
  const date = target?.date ? dayjs(target.date) : null

  const submit = async () => {
    const base = { user_id: target.userId, work_date: target.date }
    const change = on ? { ...base, planned_start: start, planned_end: end, note } : { ...base, remove: true }
    if (await onSave(change)) onClose()
  }

  const lockedText = cell?.from_ticket
    ? `Đã có phiếu OT «${cell.ticket_source_label}» (${cell.ticket_status_label}) cho người này ngày này — không lập thêm Tăng ca trùng giờ. Muốn đổi thì hủy phiếu đó ở chi tiết việc → Ngoài giờ → Hủy phiếu.`
    : cell?.ticket_status && cell.ticket_status !== 'planned'
      ? `Phiếu OT: ${cell.ticket_status_label} — không sửa ô này được nữa.`
      : 'Ngày đã qua — chỉ xem.'

  return (
    <Modal
      title={target && date ? `${target.name} – ${WEEKDAY[date.day()]}, ${date.format('DD/MM')}` : ''}
      open={Boolean(target)}
      onCancel={onClose}
      destroyOnClose
      footer={readOnly ? [<Button key="close" onClick={onClose}>Đóng</Button>] : [
        <Button key="cancel" onClick={onClose}>Hủy</Button>,
        <Button key="save" type="primary" loading={saving} disabled={!on && !cell} onClick={submit}>Lưu</Button>,
      ]}
    >
      <div className="ot-plan-modal">
        <div className="ot-plan-modal__hint">
          Ca: <b>{target?.shiftLabel || 'không có ca ngày'}</b> (bấm ô trên lưới để đổi ca)
        </div>
        {locked ? <Alert type="info" showIcon message={lockedText} /> : null}
        <Checkbox checked={on} disabled={readOnly} onChange={(event) => setOn(event.target.checked)}>
          Tăng ca (OT)
        </Checkbox>
        {on ? (
          <>
            <div className="ot-plan-modal__label">Bắt đầu</div>
            {readOnly
              ? <div>{start || 'Chưa rõ'}</div>
              : <StartHourField value={start} onChange={setStart} quickHours={quickHours} />}
            <div className="ot-plan-modal__label">Dự kiến xong (tùy chọn)</div>
            <TimePicker
              format="HH:mm"
              minuteStep={5}
              disabled={readOnly}
              value={end ? dayjs(end, 'HH:mm') : null}
              onChange={(time) => setEnd(time ? time.format('HH:mm') : null)}
              style={{ width: 140 }}
              placeholder="--:--"
            />
            <div className="ot-plan-modal__label">Ghi chú</div>
            <Input
              maxLength={255}
              disabled={readOnly}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Ví dụ: đổ bê tông sàn tầng 3"
            />
          </>
        ) : cell ? (
          <div className="ot-plan-modal__hint">
            Lưu để bỏ Tăng ca ngày này — phiếu OT chưa bắt đầu sẽ được hủy và báo cho người liên quan.
          </div>
        ) : null}
        {overJob ? (
          <Alert
            type="warning"
            showIcon
            message={`Giờ ${end ? 'xong' : 'bắt đầu'} OT sau giờ kết thúc phiếu (${overJob}). Vẫn lưu được — kiểm tra lại giờ của phiếu nếu cần.`}
          />
        ) : null}
        {!readOnly && on ? (
          <div className="ot-plan-modal__hint">
            Lưu ngay (không cần bấm Lưu của lưới): phiếu OT Đã duyệt trước. Bot nhắc trước giờ bắt đầu; ô «Chưa rõ»
            thì bot hỏi giờ lúc hết giờ hành chính.
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
