import { useEffect, useState } from 'react'
import { Alert, Checkbox, Input, Modal, Radio } from 'antd'
import dayjs from 'dayjs'
import DateTimeField from '../../../components/ui/DateTimeField'

/**
 * Lập phiếu di chuyển — một chặng: đi tới công trình (từ công ty, hoặc «đi tiếp» từ công trình đang ở) / về công ty.
 * Hệ số 1, chỉ phần ngoài giờ hành chính.
 * - «Khởi hành ngay» (người phụ trách): bấm Chụp ảnh khởi hành → giờ đi = lúc hệ thống nhận ảnh, duyệt sau.
 * - «Lên lịch»: giờ khởi hành dự kiến (+ giờ đến); người phụ trách nhận tin Telegram nhắc trước giờ đi.
 * Chiều đi chỉ khi việc đang mở (can_go); chiều về chỉ cho người đang ở ngoài (candidates_back), việc đang mở hoặc
 * xong hôm nay. travel = state.travel của GET staff-tasks/overtime/ (ot_travel.panel_state).
 */
export default function TravelModal({ open, travel, busy, onClose, onSubmit, initialDirection = '' }) {
  const [direction, setDirection] = useState('out')
  const [mode, setMode] = useState('now')
  const [members, setMembers] = useState([])
  const [start, setStart] = useState(null)
  const [end, setEnd] = useState(null)
  const [note, setNote] = useState('')
  const canGo = Boolean(travel?.can_go)
  const canBack = Boolean(travel?.has_outbound)
  const origin = travel?.origin || 'Công ty'
  const fromOffice = origin === 'Công ty'
  const candidates = (direction === 'back' ? travel?.candidates_back : travel?.candidates) || []
  const canStart = Boolean(travel?.can_start)

  useEffect(() => {
    if (!open) return
    // Đang ở ngoài mà việc đã xong (hoặc chưa đi được) → mở sẵn chiều về
    const wanted = initialDirection === 'back' ? canBack : initialDirection === 'out' ? canGo : false
    setDirection(wanted ? initialDirection : (canGo ? 'out' : 'back'))
    setMode(canStart ? 'now' : 'plan')
    setStart(dayjs().add(1, 'hour').minute(0).second(0))
    setEnd(null)
    setNote('')
  }, [open, canStart, canGo, canBack, initialDirection])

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
          <Radio.Button value="out" disabled={!canGo}>{fromOffice ? 'Đi tới công trình' : 'Đi tiếp tới công trình này'}</Radio.Button>
          <Radio.Button value="back" disabled={!canBack}>Về công ty</Radio.Button>
        </Radio.Group>
        {direction === 'out' && !fromOffice ? (
          <div className="task-muted">Xuất phát: <b>{origin}</b> (chặng đi tiếp).</div>
        ) : null}
        {!canGo ? (
          <div className="task-muted">Việc đã hoàn thành — chỉ ghi được chặng về công ty (trong ngày hoàn thành).</div>
        ) : null}
        {!canBack ? (
          <div className="task-muted">Chặng về chỉ ghi cho người đang ở ngoài (đã có chặng đi, chưa về).</div>
        ) : null}

        {canStart ? (
          <Radio.Group value={mode} onChange={(event) => setMode(event.target.value)}>
            <Radio value="now">Khởi hành ngay</Radio>
            <Radio value="plan">Lên lịch trước</Radio>
          </Radio.Group>
        ) : null}

        {candidates.length ? (
          <>
            <div className="task-muted">
              {direction === 'back'
                ? 'Người về (đang ở ngoài — đã có chặng đi, chưa về):'
                : 'Người đi (người có tên trên lưới phân công của việc):'}
            </div>
            <Checkbox.Group
              className="task-ot__people"
              value={members}
              onChange={setMembers}
              options={candidates.map((person) => ({ value: person.id, label: person.name }))}
            />
          </>
        ) : (
          <Alert type="info" showIcon message={direction === 'back' ? 'Không ai đang ở ngoài để ghi chặng về.' : 'Việc chưa có ai trên lưới phân công được tính giờ.'} />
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
