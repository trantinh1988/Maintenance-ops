import dayjs from 'dayjs'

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

/** Nếu hạn trả tự điền sớm hơn ngày mượn → kéo lên bằng ngày mượn. */
export function clampExpectedReturn(expected, checkoutAt) {
  if (!expected) return expected
  if (checkoutAt && dayjs(expected).isBefore(dayjs(checkoutAt))) return dayjs(checkoutAt)
  return expected
}
