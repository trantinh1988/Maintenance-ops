import { useEffect, useState } from 'react'
import { Form, InputNumber, Typography } from 'antd'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { addWorkdays, countWorkdays } from './planModel'

const { Text } = Typography

// Ngày lễ dùng chung giữa các form (một lần tải / năm bắt đầu)
const holidayCache = new Map()

function useHolidays(start) {
  const year = start ? dayjs(start).year() : null
  const [set, setSet] = useState(() => (year && holidayCache.get(year)) || new Set())
  useEffect(() => {
    if (!year) return undefined
    if (holidayCache.has(year)) {
      setSet(holidayCache.get(year))
      return undefined
    }
    let alive = true
    api.get('/work-plan/holidays/', { params: { from: `${year}-01-01`, to: `${year + 1}-12-31` } })
      .then(({ data }) => {
        const next = new Set(data?.holidays || [])
        holidayCache.set(year, next)
        if (alive) setSet(next)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [year])
  return set
}

/**
 * Ô «Số ngày thực hiện» (người dùng chốt 2026-11-14): nhập số ngày → tự ra ngày kết thúc;
 * đổi ngày kết thúc → số ngày tự cập nhật. Đếm Thứ 2 – Thứ 7, bỏ ngày lễ (khớp backend
 * services/work_plan.py — số ngày dự kiến dùng chấm Tiến độ KPI).
 * Đặt trong <Form>: startName / endName = tên ô ngày bắt đầu / kết thúc của form.
 */
export default function DurationDaysField({ startName, endName, endHour = 17, disabled = false }) {
  const form = Form.useFormInstance()
  const start = Form.useWatch(startName, form)
  const end = Form.useWatch(endName, form)
  const holidays = useHolidays(start)
  const days = start && end && !dayjs(end).isBefore(dayjs(start), 'day')
    ? countWorkdays(dayjs(start), dayjs(end), holidays)
    : null

  const onChange = (value) => {
    if (!start || !value || value < 1) return
    const endDay = addWorkdays(dayjs(start), Math.round(value), holidays)
    const base = end ? dayjs(end) : dayjs(start).hour(endHour).minute(0)
    const next = endDay.hour(base.hour()).minute(base.minute()).second(0)
    form.setFieldValue(endName, next)
    form.validateFields([endName]).catch(() => {})
  }

  return (
    <div className="cw-duration">
      <Text>Số ngày thực hiện</Text>
      <InputNumber
        min={1}
        max={366}
        precision={0}
        value={days}
        onChange={onChange}
        disabled={disabled || !start}
        placeholder={start ? 'vd. 10' : 'Chọn ngày bắt đầu'}
        style={{ width: 120 }}
        addonAfter="ngày"
      />
      <Text type="secondary">Thứ 2 – Thứ 7, không tính lễ · dùng để chấm Tiến độ KPI</Text>
    </div>
  )
}
