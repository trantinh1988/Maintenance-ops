import { useEffect, useState } from 'react'
import { Alert, Checkbox, Input, Modal, Radio } from 'antd'
import dayjs from 'dayjs'
import DateTimeField from '../../../components/ui/DateTimeField'

/**
 * Lập phiếu di chuyển (đi tới / về từ công trình — hệ số 1, chỉ phần ngoài giờ hành chính).
 * - «Khởi hành ngay» (người phụ trách): bấm Chụp ảnh khởi hành → giờ đi = lúc hệ thống nhận ảnh, duyệt sau.
 * - «Lên lịch»: giờ khởi hành dự kiến (+ giờ đến); người phụ trách nhận tin Telegram nhắc trước giờ đi.
 * Chiều về chỉ chọn được khi việc đã có phiếu chiều đi. travel = state.travel của GET staff-tasks/overtime/.
 */
export default function TravelModal({ open, travel, busy, onClose, onSubmit }) {
  const [direction, setDirection] = useState('out')
  const [mode, setMode] = useState('now')
  const [members, setMembers] = useState([])
  const [start, setStart] = useState(null)
  const [end, setEnd] = useState(null)
  const [note, setNote] = useState('')
  const candidates = travel?.candidates || []
  const canStart = Boolean(travel?.can_start)

  useEffect(() => {
    if (!open) return
    setDirection('out')
    setMode(canStart ? 'now' : 'plan')
    setStart(dayjs().add(1, 'hour').minute(0).second(0))
    setEnd(null)
    setNote('')
  }, [open, canStart])

  useEffect(() => {
    if (!open) return
    const preset = travel?.defaults?.[direction] || []
    setMembers(preset.length ? preset : candidates.map((person) => person.id))
  }, [open, direction]) // eslint-disable-line react-hooks/exhaustive-deps

  const now = mode === 'now'
  const invalid = !members.length || (!now && (!start || (end && !end.isAfter(start))))
  return (
    <Modal
      title="🚐 Ghi giờ di chuyển"
      open={open}
      onCancel={onClose}
      okText={now ? `Chụp ảnh khởi hành (${members.length} người)` : 'Lập phiếu di chuyển'}
      cancelText="Hủy"
      okButtonProps={{ disabled: invalid }}
      confirmLoading={busy}
      onOk={() => onSubmit({
        direction,
        now,
        memberIds: members,
        plannedStart: now ? null : start.toISOString(),
        plannedEnd: now || !end ? null : end.toISOString(),
        note: note.trim(),
      })}
      destroyOnClose
    >
      <div className="task-ot__pick">
        <Radio.Group value={direction} onChange={(event) => setDirection(event.target.value)} optionType="button" buttonStyle="solid">
          <Radio.Button value="out">Đi tới công trình</Radio.Button>
          <Radio.Button value="back" disabled={!travel?.has_outbound}>Về công ty</Radio.Button>
        </Radio.Group>
        {!travel?.has_outbound ? (
          <div className="task-muted">Chiều về chỉ ghi được khi việc đã có phiếu di chuyển đi.</div>
        ) : null}

        {canStart ? (
          <Radio.Group value={mode} onChange={(event) => setMode(event.target.value)}>
            <Radio value="now">Khởi hành ngay</Radio>
            <Radio value="plan">Lên lịch trước</Radio>
          </Radio.Group>
        ) : null}

        {candidates.length ? (
          <>
            <div className="task-muted">Người đi (người có tên trên lưới phân công của việc):</div>
            <Checkbox.Group
              className="task-ot__people"
              value={members}
              onChange={setMembers}
              options={candidates.map((person) => ({ value: person.id, label: person.name }))}
            />
          </>
        ) : (
          <Alert type="info" showIcon message="Việc chưa có ai trên lưới phân công được tính giờ." />
        )}

        {!now ? (
          <>
            <div className="task-muted">Khởi hành dự kiến</div>
            <DateTimeField showTime={{ format: 'HH:mm' }} format="DD/MM/YYYY HH:mm" allowClear={false} value={start} onChange={setStart} style={{ width: '100%' }} />
            <div className="task-muted">Đến nơi dự kiến (không bắt buộc)</div>
            <DateTimeField showTime={{ format: 'HH:mm' }} format="DD/MM/YYYY HH:mm" value={end} onChange={setEnd} style={{ width: '100%' }} />
          </>
        ) : null}

        <Input.TextArea
          rows={2}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Ghi chú (phương tiện, điểm hẹn…)"
        />
        <div className="task-muted">
          {now
            ? 'Giờ khởi hành = lúc hệ thống nhận ảnh. Tới nơi bấm 📍 Đã đến nơi và gửi ảnh. Phiếu duyệt sau.'
            : 'Người phụ trách nhận tin Telegram nhắc trước giờ đi, bấm 🚐 Bắt đầu di chuyển và gửi ảnh lúc khởi hành.'}
          {' '}Chỉ tính phần ngoài giờ hành chính, hệ số 1; không quy đổi nghỉ bù.
        </div>
      </div>
    </Modal>
  )
}
