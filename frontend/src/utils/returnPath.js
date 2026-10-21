/** Đường dẫn nội bộ để quay lại sau đăng nhập. Bỏ qua URL bên ngoài. */
export function safeReturnPath(value) {
  if (typeof value !== 'string') return ''
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith('/login')) return ''
  return value
}
