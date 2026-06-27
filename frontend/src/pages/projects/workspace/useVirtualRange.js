import { useMemo } from 'react'

/**
 * Windowed index range for virtual lists (rows or timeline columns).
 * Keeps DOM size bounded for large WBS / Gantt views.
 */
export const useVirtualRange = ({
  itemCount,
  itemSize,
  scrollOffset,
  viewportSize,
  overscan = 4,
}) =>
  useMemo(() => {
    if (!itemCount || !itemSize || viewportSize <= 0) {
      return { start: 0, end: 0, offsetPx: 0, totalSize: 0 }
    }

    const start = Math.max(0, Math.floor(scrollOffset / itemSize) - overscan)
    const visible = Math.ceil(viewportSize / itemSize) + overscan * 2
    const end = Math.min(itemCount, start + visible)

    return {
      start,
      end,
      offsetPx: start * itemSize,
      totalSize: itemCount * itemSize,
    }
  }, [itemCount, itemSize, scrollOffset, viewportSize, overscan])
