import { useCallback, useRef } from 'react'

/**
 * Vuốt phải từ mép trái để lùi 1 cấp drill-down (mobile).
 * Không dùng history.pushState để tránh xung đột khi nhiều tab giữ mount.
 */
export function useDrillDownBack({ enabled = true, canGoBack, onBack }) {
  const touchStartX = useRef(null)
  const touchStartY = useRef(null)

  const goBack = useCallback(() => {
    if (canGoBack) onBack?.()
  }, [canGoBack, onBack])

  return {
    onTouchStart: (e) => {
      if (!enabled || !canGoBack) return
      const t = e.touches?.[0]
      if (!t || t.clientX > 28) {
        touchStartX.current = null
        return
      }
      touchStartX.current = t.clientX
      touchStartY.current = t.clientY
    },
    onTouchEnd: (e) => {
      if (!enabled || !canGoBack || touchStartX.current == null) return
      const t = e.changedTouches?.[0]
      if (!t) return
      const dx = t.clientX - touchStartX.current
      const dy = Math.abs(t.clientY - (touchStartY.current || 0))
      touchStartX.current = null
      touchStartY.current = null
      if (dx > 70 && dy < 60) goBack()
    },
  }
}

export default useDrillDownBack
