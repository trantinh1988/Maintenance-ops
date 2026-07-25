import dayjs from 'dayjs'

/** Giờ mặc định hạn trả trong ngày — tránh 00:00 khiến phiếu bị quá hạn ngay trong ngày mượn. */
export const EXPECTED_RETURN_DEFAULT_TIME = {
  hour: 23,
  minute: 59,
  second: 0,
  millisecond: 0,
}

/** Đặt về 23:59 cùng ngày (dùng khi tự điền từ ngày không có giờ / chọn ngày trên lịch). */
export function atExpectedReturnDefaultTime(value) {
  if (!value) return value
  return dayjs(value).set(EXPECTED_RETURN_DEFAULT_TIME)
}

/** showTime cho DatePicker «Ngày dự kiến trả» — mặc định panel giờ = 23:59. */
export const expectedReturnShowTime = {
  format: 'HH:mm',
  defaultValue: dayjs().hour(23).minute(59).second(0).millisecond(0),
}

/** Ngày dự kiến trả không được nhỏ hơn ngày mượn. */
export function expectedReturnNotBeforeCheckout(getCheckoutAt) {
  return {
    validator: (_, value) => {
      if (!value) return Promise.resolve()
      const checkoutAt = typeof getCheckoutAt === 'function' ? getCheckoutAt() : getCheckoutAt
      if (!checkoutAt) return Promise.resolve()
      if (dayjs(value).isBefore(dayjs(checkoutAt))) {
        return Promise.reject(new Error('Ngày dự kiến trả không được nhỏ hơn ngày mượn'))
      }
      return Promise.resolve()
    },
  }
}

export function disableDateBeforeCheckout(checkoutAt) {
  return (current) => {
    if (!current || !checkoutAt) return false
    return current.isBefore(dayjs(checkoutAt), 'day')
  }
}

/**
 * Chuẩn hóa hạn trả tự điền:
 * - Nếu chỉ có ngày (00:00) → kéo lên 23:59 cùng ngày
 * - Nếu vẫn sớm hơn ngày mượn → kéo lên bằng ngày mượn
 */
export function clampExpectedReturn(expected, checkoutAt) {
  if (!expected) return expected
  let next = dayjs(expected)
  if (next.hour() === 0 && next.minute() === 0 && next.second() === 0) {
    next = atExpectedReturnDefaultTime(next)
  }
  if (checkoutAt && next.isBefore(dayjs(checkoutAt))) return dayjs(checkoutAt)
  return next
}
