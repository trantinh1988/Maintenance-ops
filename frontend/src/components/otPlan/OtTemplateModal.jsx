import { useEffect, useState } from 'react'
import { Checkbox, DatePicker, Input, Modal, Select, TimePicker } from 'antd'
import dayjs from 'dayjs'
import StartHourField from './StartHourField'
import { WEEKDAY_OPTIONS, quickHourValue } from './otPlanModel'

/** «Áp mẫu OT» (đặc tả 6.3): nhân viên × khoảng ngày × các thứ trong tuần × giờ bắt đầu → áp một lần. */
export default function OtTemplateModal({ open, people, startDate, endDate, quickHours, saving, onApply, onClose }) {
  const [userIds, setUserIds] = useState([])
  const [range, setRange] = useState([null, null])
  const [weekdays, setWeekdays] = useState([0, 1, 2, 3, 4])
  const [start, setStart] = useState(null)
  const [end, setEnd] = useState(null)
  const [note, setNote] = useState('')
  const [onlyAssigned, setOnlyAssigned] = useState(true)

  useEffect(() => {
    if (!open) return
    const today = dayjs().startOf('day')
    const from = startDate && dayjs(startDate).isAfter(today) ? dayjs(startDate).startOf('day') : today
    const to = endDate && dayjs(endDate).isAfter(from) ? dayjs(endDate).startOf('day') : from
    setUserIds(people.map((p) => p.id))
    setRange([from, to])
    setStart(quickHours?.length ? quickHourValue(quickHours[0]) : null)
    setEnd(null)
    setNote('')
    setOnlyAssigned(true)
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const invalid = !userIds.length || !weekdays.length || !range?.[0] || !range?.[1]
  const apply = async () => {
    const ok = await onApply({
      user_ids: userIds,
      date_from: range[0].format('YYYY-MM-DD'),
      date_to: range[1].format('YYYY-MM-DD'),
      weekdays,
      planned_start: start,
      planned_end: end,
      note,
      only_assigned: onlyAssigned,
    })
    if (ok) onClose()
  }

  return (
    <Modal
      title="Áp mẫu OT"
      open={open}
      onCancel={onClose}
      okText="Áp mẫu"
      cancelText="Hủy"
      okButtonProps={{ disabled: invalid }}
      confirmLoading={saving}
      onOk={apply}
      destroyOnClose
    >
      <div className="ot-plan-modal">
        <div className="ot-plan-modal__label">Nhân viên</div>
        <Select
          mode="multiple"
          value={userIds}
          onChange={setUserIds}
          options={people.map((p) => ({ value: p.id, label: p.name }))}
          style={{ width: '100%' }}
          placeholder="Chọn nhân viên"
          optionFilterProp="label"
        />
        <div className="ot-plan-modal__label">Khoảng ngày (từ hôm nay trở đi)</div>
        <DatePicker.RangePicker
          value={range}
          onChange={(value) => setRange(value || [null, null])}
          format="DD/MM/YYYY"
          disabledDate={(d) => d.isBefore(dayjs().startOf('day'))}
          style={{ width: '100%' }}
        />
        <div className="ot-plan-modal__label">Các thứ trong tuần</div>
        <Checkbox.Group options={WEEKDAY_OPTIONS} value={weekdays} onChange={setWeekdays} />
        <div className="ot-plan-modal__label">Bắt đầu</div>
        <StartHourField value={start} onChange={setStart} quickHours={quickHours} />
        <div className="ot-plan-modal__label">Dự kiến xong (tùy chọn)</div>
        <TimePicker
          format="HH:mm"
          minuteStep={5}
          value={end ? dayjs(end, 'HH:mm') : null}
          onChange={(time) => setEnd(time ? time.format('HH:mm') : null)}
          style={{ width: 140 }}
          placeholder="--:--"
        />
        <div className="ot-plan-modal__label">Ghi chú</div>
        <Input maxLength={255} value={note} onChange={(event) => setNote(event.target.value)} />
        <Checkbox checked={onlyAssigned} onChange={(event) => setOnlyAssigned(event.target.checked)}>
          Chỉ những ngày người đó có ca trên lưới
        </Checkbox>
        <div className="ot-plan-modal__hint">
          Ô đã có Tăng ca trong khoảng này được ghi đè. Ngày ngoại lệ sửa riêng từng ô sau khi áp.
        </div>
      </div>
    </Modal>
  )
}
