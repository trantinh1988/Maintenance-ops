import { useEffect, useState } from 'react'
import { Form, InputNumber, Tooltip, Typography } from 'antd'
import { QuestionCircleOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { endForDays, formatDays, planDays, planDaysBreakdown } from './planModel'
import { useWorkCalendar } from '../../utils/workCalendar'

const { Text } = Typography

const roundHalf = (v) => Math.round((Number(v) || 0) * 2) / 2

/** Tên ô form giữ «Số ngày thực hiện» — gửi lên API là `planned_days` (backend PlannedDaysMixin). */
export const PLANNED_DAYS_FIELD = 'planned_days'

/** Phần payload gửi kèm khi lưu: bỏ qua khi ô không có trong form / đã chốt (undefined). */
export const plannedDaysPayload = (values) => (
  values && values[PLANNED_DAYS_FIELD] !== undefined
    ? { [PLANNED_DAYS_FIELD]: values[PLANNED_DAYS_FIELD] ?? null }
    : {}
)

/** «9 ngày lịch − 1 Chủ nhật − 1 ngày lễ (24/11 Ngày Văn Hóa VN) − ½ ngày đầu = 6,5 ngày» */
function breakdownText(start, end, days) {
  const b = planDaysBreakdown(start, end)
  const parts = []
  if (b.sundays) parts.push(`${b.sundays} Chủ nhật`)
  if (b.holidays.length) {
    const list = b.holidays.map((h) => `${dayjs(h.date).format('DD/MM')} ${h.name}`).join(', ')
    parts.push(`${b.holidays.length} ngày lễ (${list})`)
  }
  b.halves.forEach((side) => parts.push(`½ ngày ${side} (chỉ một buổi)`))
  if (!parts.length) return `${formatDays(days)} ngày · Thứ 2 – Thứ 7 · dùng để chấm Tiến độ KPI`
  return `${b.calendar} ngày lịch − ${parts.join(' − ')} = ${formatDays(days)} ngày · dùng để chấm Tiến độ KPI`
}

/**
 * Ô «Số ngày thực hiện» — thước đo Tiến độ KPI (người dùng chốt 2026-11-14, cập nhật 2026-11-19).
 * - Số này được LƯU RIÊNG (ô form `planned_days` → backend WorkPlanTarget), kể cả khi phiếu chưa có ngày bắt
 *   đầu; có ngày bắt đầu thì tự ra ngày + giờ kết thúc, đổi ngày kết thúc thì số ngày cập nhật (hai chiều).
 * - Đếm Thứ 2 – Thứ 7, bỏ lễ, ngày đầu / cuối chỉ một buổi = 0,5 — mốc ca và giờ hết giờ HC theo Cài đặt OT
 *   (utils/workCalendar), khớp backend work_plan.plan_days / end_for_days.
 * - Việc đã bắt đầu: số đã CHỐT vào kế hoạch gốc, ô chỉ xem — đổi qua «Gia hạn» (ô không gửi lên nữa).
 * Đặt trong <Form>: startName / endName = tên ô ngày bắt đầu / kết thúc; kind + sourceId khi sửa phiếu.
 * Form gửi API phải kèm `plannedDaysPayload(values)` (hoặc trải toàn bộ values).
 */
const DAYS_TIP = 'Đếm Thứ 2 – Thứ 7, không tính lễ, nửa ngày = 0,5. Nhập được trước khi chọn ngày bắt đầu. '
  + 'Số ngày chốt khi việc bắt đầu và dùng chấm Tiến độ KPI; muốn đổi sau đó thì Gia hạn.'

export default function DurationDaysField({ startName, endName, kind, sourceId, disabled = false }) {
  const form = Form.useFormInstance()
  const start = Form.useWatch(startName, form)
  const end = Form.useWatch(endName, form)
  const formDays = Form.useWatch(PLANNED_DAYS_FIELD, form)
  useWorkCalendar(start || end || undefined)
  const [lock, setLock] = useState(null) // { days } khi việc đã bắt đầu (đã chốt)

  const hasRange = start && end && !dayjs(end).isBefore(dayjs(start), 'day')
  const derived = hasRange ? planDays(dayjs(start), dayjs(end)) : null

  // Mở phiếu đã lưu: nạp số ngày đã lưu + đã chốt chưa
  useEffect(() => {
    setLock(null)
    if (!kind || !sourceId) return undefined
    let alive = true
    api.get('/work-plan/days/', { params: { kind, id: sourceId } })
      .then(({ data }) => {
        if (!alive) return
        if (data?.locked) {
          setLock({ days: data.locked_days })
          form.setFieldValue(PLANNED_DAYS_FIELD, undefined)
          return
        }
        if (data?.planned_days != null && form.getFieldValue(PLANNED_DAYS_FIELD) == null) {
          form.setFieldValue(PLANNED_DAYS_FIELD, data.planned_days)
        }
      })
      .catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, sourceId])

  const applyDays = (value) => {
    const next = endForDays(dayjs(start), value)
    if (!next) return
    form.setFieldValue(endName, next)
    form.validateFields([endName]).catch(() => {})
  }

  // Có ngày bắt đầu mà chưa có ngày kết thúc (vd. số ngày đã nhập / đã lưu trước khi chọn ngày) → tính
  useEffect(() => {
    if (lock || !start || end || formDays == null) return
    applyDays(formDays)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, end, formDays, lock])

  // Có đủ hai ngày → số ngày lưu = số tính từ ngày (đồng bộ hai chiều)
  useEffect(() => {
    if (lock || derived == null) return
    if (formDays !== derived) form.setFieldValue(PLANNED_DAYS_FIELD, derived)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [derived, lock])

  const onChange = (value) => {
    if (value == null || value === '') {
      form.setFieldValue(PLANNED_DAYS_FIELD, null)
      return
    }
    const rounded = roundHalf(value)
    if (rounded < 0.5) return
    form.setFieldValue(PLANNED_DAYS_FIELD, rounded)
    if (start) applyDays(rounded)
  }

  // Dòng dưới ô chỉ khi nói về CHÍNH phiếu này (đã chốt / cách tính ra số ngày); luật chung nằm ở ⓘ.
  let hint = null
  if (lock) {
    const differs = derived != null && lock.days != null && derived !== lock.days
    hint = `Đã chốt ${formatDays(lock.days)} ngày — đổi bằng Gia hạn`
      + (differs ? ` · theo ngày trên phiếu: ${formatDays(derived)} ngày` : '')
  } else if (!start) {
    hint = formDays != null ? `Ngày kết thúc tự tính khi chọn ngày bắt đầu` : null
  } else if (hasRange) {
    hint = breakdownText(dayjs(start), dayjs(end), derived)
  }

  const value = lock ? lock.days : (derived ?? formDays ?? null)

  return (
    <div className="cw-duration">
      <Form.Item name={PLANNED_DAYS_FIELD} hidden noStyle>
        <input type="hidden" />
      </Form.Item>
      <Text>
        Số ngày thực hiện{' '}
        <Tooltip title={DAYS_TIP}>
          <QuestionCircleOutlined style={{ color: 'var(--app-text-45)', cursor: 'help' }} />
        </Tooltip>
      </Text>
      <InputNumber
        min={0.5}
        max={366}
        step={0.5}
        decimalSeparator=","
        value={value}
        onChange={onChange}
        disabled={disabled || Boolean(lock)}
        placeholder="vd. 10"
        style={{ width: 120 }}
        addonAfter="ngày"
      />
      {hint ? <Text type="secondary">{hint}</Text> : null}
    </div>
  )
}
