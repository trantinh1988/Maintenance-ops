/** Chỉ poll khi tab đang hiển thị — tránh request ngầm làm cạn worker khi user không dùng. */
export const isPageVisible = () =>
  typeof document === 'undefined' || document.visibilityState === 'visible'

/** setInterval wrapper — bỏ qua tick khi tab ẩn/minimize. */
export const setVisibleInterval = (callback, intervalMs) => {
  const id = setInterval(() => {
    if (isPageVisible()) callback()
  }, intervalMs)
  return () => clearInterval(id)
}
