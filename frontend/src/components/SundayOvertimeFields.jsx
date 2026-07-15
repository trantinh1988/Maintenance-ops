import { Checkbox, Form, Space, Typography } from 'antd'
import dayjs from 'dayjs'
import {
  getAfterHoursThresholdLabel,
  getCalendarDaysInRange,
  getWeekdayLabel,
  getWorkScheduleConfig,
} from '../utils/sundayOvertimeUtils'

const { Text } = Typography

/**
 * Checkbox từng ngày trong khoảng (T2–CN) — ghi chú khoản TG ngoài giờ, admin/manager.
 */
export default function SundayOvertimeFields({
  startField = 'execution_date',
  endField = 'end_date',
  canEdit = false,
}) {
  if (!canEdit) return null

  return (
    <Form.Item noStyle shouldUpdate={(prev, cur) => prev[startField] !== cur[startField] || prev[endField] !== cur[endField]}>
      {({ getFieldValue }) => {
        const start = getFieldValue(startField)
        const end = getFieldValue(endField)
        const days = getCalendarDaysInRange(start, end)
        const config = getWorkScheduleConfig()
        const { businessHourStart } = config
        const afterHoursThreshold = getAfterHoursThresholdLabel(config)

        if (!days.length) return null

        return (
          <Form.Item
            name="overtime_dates"
            label="Ghi chú ngoài giờ (theo ngày)"
            tooltip="Chọn các ngày cần lưu ghi chú khoản thời gian ngoài giờ (Thứ 2 – Chủ nhật)."
          >
            <Checkbox.Group style={{ width: '100%' }}>
              <Space direction="vertical">
                {days.map((d) => (
                  <Checkbox key={d} value={d}>
                    {dayjs(d).format('DD/MM/YYYY')} ({getWeekdayLabel(d)})
                  </Checkbox>
                ))}
              </Space>
            </Checkbox.Group>
            <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 4 }}>
              Chủ nhật tự gắn ngoài giờ (không áp dụng Đội ngoài). Thứ 2–Thứ 7: tự gắn khi giờ &lt; {businessHourStart}:00 hoặc &gt;= {afterHoursThreshold}. Ghi chú khoản TG + thời gian nghỉ trên Lịch công tác.
            </Text>
          </Form.Item>
        )
      }}
    </Form.Item>
  )
}
