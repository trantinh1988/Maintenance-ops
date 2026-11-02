import { useState } from 'react'
import { Button, Space, TimePicker } from 'antd'
import dayjs from 'dayjs'
import { quickHourValue } from './otPlanModel'

/** Giờ bắt đầu Tăng ca: nút giờ nhanh (Cài đặt OT) · Khác… · Chưa rõ. value = "HH:MM" hoặc null (Chưa rõ). */
export default function StartHourField({ value, onChange, quickHours = [] }) {
  const quick = quickHours.map(quickHourValue)
  const [custom, setCustom] = useState(Boolean(value && !quick.includes(value)))
  return (
    <div className="ot-plan-start">
      <Space size={6} wrap>
        {quick.map((hhmm) => (
          <Button
            key={hhmm}
            size="small"
            type={!custom && value === hhmm ? 'primary' : 'default'}
            onClick={() => { setCustom(false); onChange(hhmm) }}
          >
            {Number(hhmm.slice(0, 2))}h
          </Button>
        ))}
        <Button size="small" type={custom ? 'primary' : 'default'} onClick={() => setCustom(true)}>Khác…</Button>
        <Button
          size="small"
          type={!custom && value === null ? 'primary' : 'default'}
          onClick={() => { setCustom(false); onChange(null) }}
        >
          Chưa rõ
        </Button>
      </Space>
      {custom ? (
        <TimePicker
          format="HH:mm"
          minuteStep={5}
          value={value ? dayjs(value, 'HH:mm') : null}
          onChange={(time) => onChange(time ? time.format('HH:mm') : null)}
          style={{ marginTop: 8, width: 140 }}
          placeholder="Giờ bắt đầu"
        />
      ) : null}
    </div>
  )
}
