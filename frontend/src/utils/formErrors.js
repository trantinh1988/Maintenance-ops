import { message } from 'antd'

/** Cuộn tới ô (giữa màn hình) — dùng chung cho mọi form. */
export const SCROLL_TO_ERROR = { behavior: 'smooth', block: 'center' }

/**
 * Lưu form mà còn ô thiếu / sai: cuộn tới ô lỗi đầu tiên (lỗi hiện ngay dưới ô)
 * + một dòng nhắc ngắn. `info` = lỗi của form.validateFields() hoặc đối số onFinishFailed.
 * `delay` (ms) khi ô nằm trong khối vừa được mở ra.
 */
export function focusFirstError(form, info, { delay = 0 } = {}) {
  const fields = info?.errorFields || []
  const first = fields[0]
  if (!first) return
  const scroll = () => form?.scrollToField?.(first.name, SCROLL_TO_ERROR)
  if (delay > 0) setTimeout(scroll, delay)
  else scroll()
  const errors = fields.flatMap((f) => f.errors || []).filter(Boolean)
  message.warning(
    errors.length > 1 ? `Còn ${errors.length} ô cần nhập hoặc sửa` : errors[0] || 'Vui lòng nhập đủ thông tin',
  )
}

/** Báo lỗi tại một ô (kiểm tra ngoài rules) rồi cuộn tới ô đó. */
export function setFieldError(form, name, error) {
  form.setFields([{ name, errors: [error] }])
  focusFirstError(form, { errorFields: [{ name: Array.isArray(name) ? name : [name], errors: [error] }] })
}
