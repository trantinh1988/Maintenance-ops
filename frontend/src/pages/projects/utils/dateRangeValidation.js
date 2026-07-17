import { Modal } from 'antd'
import dayjs from 'dayjs'

const DEFAULT_MESSAGE = 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu'

/**
 * Returns true when end date is before start date (day precision).
 * Accepts dayjs instances, Date, or YYYY-MM-DD strings.
 */
export const isEndDateBeforeStart = (startDate, endDate) => {
  if (!startDate || !endDate) return false
  const start = dayjs(startDate)
  const end = dayjs(endDate)
  if (!start.isValid() || !end.isValid()) return false
  return end.isBefore(start, 'day')
}

/**
 * Shows a warning popup when end < start.
 * @returns {boolean} true if dates are valid (or either is empty)
 */
export const assertEndDateNotBeforeStart = (
  startDate,
  endDate,
  message = DEFAULT_MESSAGE
) => {
  if (!isEndDateBeforeStart(startDate, endDate)) return true
  Modal.warning({
    title: 'Cảnh báo',
    content: message,
    okText: 'Đóng',
  })
  return false
}
