import { useCallback, useEffect, useRef } from 'react'

/**
 * Đồng bộ scrollTop giữa hai vùng body (không gồm header).
 * Dùng khóa ngắn qua double-rAF để tránh lệch khi cuộn nhanh.
 */
export const useScrollSync = (leftRef, rightRef, enabled = true) => {
  const syncing = useRef(false)

  const mirrorScroll = useCallback(
    (sourceSide) => {
      if (syncing.current || !enabled) return
      const left = leftRef.current
      const right = rightRef.current
      if (!left || !right) return

      syncing.current = true
      const top = sourceSide === 'left' ? left.scrollTop : right.scrollTop

      if (left.scrollTop !== top) left.scrollTop = top
      if (right.scrollTop !== top) right.scrollTop = top

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          syncing.current = false
        })
      })
    },
    [leftRef, rightRef, enabled]
  )

  useEffect(() => {
    if (!enabled) return undefined

    let leftEl = leftRef.current
    let rightEl = rightRef.current
    let leftHandler = () => mirrorScroll('left')
    let rightHandler = () => mirrorScroll('right')

    const attach = () => {
      if (leftEl) leftEl.removeEventListener('scroll', leftHandler)
      if (rightEl) rightEl.removeEventListener('scroll', rightHandler)

      leftEl = leftRef.current
      rightEl = rightRef.current
      if (!leftEl || !rightEl) return

      leftHandler = () => mirrorScroll('left')
      rightHandler = () => mirrorScroll('right')
      leftEl.addEventListener('scroll', leftHandler, { passive: true })
      rightEl.addEventListener('scroll', rightHandler, { passive: true })
    }

    attach()
    const retry = setInterval(attach, 200)
    const stopRetry = setTimeout(() => clearInterval(retry), 2000)

    return () => {
      clearInterval(retry)
      clearTimeout(stopRetry)
      if (leftEl) leftEl.removeEventListener('scroll', leftHandler)
      if (rightEl) rightEl.removeEventListener('scroll', rightHandler)
    }
  }, [leftRef, rightRef, mirrorScroll, enabled])
}

export default useScrollSync
