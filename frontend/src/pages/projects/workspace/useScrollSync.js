import { useCallback, useEffect, useRef } from 'react'

/**
 * Đồng bộ scrollTop giữa hai vùng body (không gồm header).
 * Dùng khóa ngắn qua double-rAF để tránh lệch khi cuộn nhanh.
 */
export const useScrollSync = (leftRef, rightRef, enabled = true) => {
  const syncingFlags = useRef({
    leftProgrammatic: false,
    rightProgrammatic: false,
    rafId: null,
  })

  const clearRaf = useCallback(() => {
    const rafId = syncingFlags.current.rafId
    if (rafId != null) {
      cancelAnimationFrame(rafId)
      syncingFlags.current.rafId = null
    }
  }, [])

  const mirrorScroll = useCallback(
    (sourceSide) => {
      if (!enabled) return
      const left = leftRef.current
      const right = rightRef.current
      if (!left || !right) return

      const sourceEl = sourceSide === 'left' ? left : right
      const targetEl = sourceSide === 'left' ? right : left
      const top = sourceEl.scrollTop

      if (Math.abs(targetEl.scrollTop - top) <= 1) return

      if (sourceSide === 'left') {
        syncingFlags.current.rightProgrammatic = true
      } else {
        syncingFlags.current.leftProgrammatic = true
      }
      targetEl.scrollTop = top

      clearRaf()
      syncingFlags.current.rafId = requestAnimationFrame(() => {
        if (Math.abs(targetEl.scrollTop - top) > 1) {
          if (sourceSide === 'left') {
            syncingFlags.current.rightProgrammatic = true
          } else {
            syncingFlags.current.leftProgrammatic = true
          }
          targetEl.scrollTop = top
        }
      })
    },
    [leftRef, rightRef, enabled, clearRaf]
  )

  useEffect(() => {
    if (!enabled) return undefined

    let leftEl = null
    let rightEl = null
    let leftHandler = () => mirrorScroll('left')
    let rightHandler = () => mirrorScroll('right')

    const attach = () => {
      const nextLeft = leftRef.current
      const nextRight = rightRef.current
      if (!nextLeft || !nextRight) {
        if (leftEl) {
          leftEl.removeEventListener('scroll', leftHandler)
          leftEl = null
        }
        if (rightEl) {
          rightEl.removeEventListener('scroll', rightHandler)
          rightEl = null
        }
        return
      }
      const changed = nextLeft !== leftEl || nextRight !== rightEl
      if (!changed && leftEl && rightEl) return

      if (leftEl) leftEl.removeEventListener('scroll', leftHandler)
      if (rightEl) rightEl.removeEventListener('scroll', rightHandler)

      leftEl = nextLeft
      rightEl = nextRight

      leftHandler = () => {
        if (syncingFlags.current.leftProgrammatic) {
          syncingFlags.current.leftProgrammatic = false
          return
        }
        mirrorScroll('left')
      }

      rightHandler = () => {
        if (syncingFlags.current.rightProgrammatic) {
          syncingFlags.current.rightProgrammatic = false
          return
        }
        mirrorScroll('right')
      }

      mirrorScroll('left')
      leftEl.addEventListener('scroll', leftHandler, { passive: true })
      rightEl.addEventListener('scroll', rightHandler, { passive: true })
    }

    attach()
    const retry = setInterval(attach, 200)

    return () => {
      clearInterval(retry)
      clearRaf()
      if (leftEl) leftEl.removeEventListener('scroll', leftHandler)
      if (rightEl) rightEl.removeEventListener('scroll', rightHandler)
    }
  }, [leftRef, rightRef, mirrorScroll, enabled, clearRaf])
}

export default useScrollSync
