/** Gantt zoom levels — scale timeline column width (Sprint 4). */
export const GANTT_ZOOM_LEVELS = {
  day: { key: 'day', label: 'Ngày', dayWidth: 24 },
  week: { key: 'week', label: 'Tuần', dayWidth: 8 },
  month: { key: 'month', label: 'Tháng', dayWidth: 3 },
}

export const DEFAULT_GANTT_ZOOM = 'day'
export const GANTT_ZOOM_STORAGE_KEY = 'mo:gantt-zoom'

export const GANTT_DAY_WIDTH_MIN = 2
export const GANTT_DAY_WIDTH_MAX = 56
export const GANTT_DAY_WIDTH_DEFAULT = GANTT_ZOOM_LEVELS.day.dayWidth
export const GANTT_ZOOM_WHEEL_FACTOR = 1.12

export const getDayWidth = (zoom = DEFAULT_GANTT_ZOOM) =>
  GANTT_ZOOM_LEVELS[zoom]?.dayWidth ?? GANTT_ZOOM_LEVELS.day.dayWidth

export const clampDayWidth = (width) =>
  Math.min(
    GANTT_DAY_WIDTH_MAX,
    Math.max(GANTT_DAY_WIDTH_MIN, Math.round(Number(width) * 10) / 10)
  )

/** Header label density from actual column width (continuous zoom). */
export const headerZoomForDayWidth = (dayWidth) => {
  if (dayWidth >= 18) return 'day'
  if (dayWidth >= 6) return 'week'
  return 'month'
}

export const nearestPresetZoom = (dayWidth) => {
  let best = DEFAULT_GANTT_ZOOM
  let bestDist = Infinity
  Object.values(GANTT_ZOOM_LEVELS).forEach((level) => {
    const dist = Math.abs(level.dayWidth - dayWidth)
    if (dist < bestDist) {
      bestDist = dist
      best = level.key
    }
  })
  return best
}

export const scaleDayWidth = (current, deltaY) => {
  if (!deltaY) return clampDayWidth(current)
  const factor = deltaY < 0 ? GANTT_ZOOM_WHEEL_FACTOR : 1 / GANTT_ZOOM_WHEEL_FACTOR
  return clampDayWidth(current * factor)
}

export const readStoredGanttScale = () => {
  const fallback = {
    dayWidth: GANTT_DAY_WIDTH_DEFAULT,
    preset: DEFAULT_GANTT_ZOOM,
  }
  try {
    const raw = sessionStorage.getItem(GANTT_ZOOM_STORAGE_KEY)
    if (!raw) return fallback

    try {
      const parsed = JSON.parse(raw)
      if (parsed?.dayWidth != null) {
        const dayWidth = clampDayWidth(parsed.dayWidth)
        return {
          dayWidth,
          preset: parsed.preset || nearestPresetZoom(dayWidth),
        }
      }
    } catch {
      /* legacy plain string */
    }

    if (GANTT_ZOOM_LEVELS[raw]) {
      return { dayWidth: GANTT_ZOOM_LEVELS[raw].dayWidth, preset: raw }
    }
  } catch {
    /* ignore */
  }
  return fallback
}

export const writeStoredGanttScale = (dayWidth, preset) => {
  try {
    sessionStorage.setItem(
      GANTT_ZOOM_STORAGE_KEY,
      JSON.stringify({ dayWidth: clampDayWidth(dayWidth), preset })
    )
  } catch {
    /* ignore */
  }
}

export const formatDayHeaderLabel = (d, zoom = DEFAULT_GANTT_ZOOM) => {
  if (zoom === 'month') {
    return d.date() === 1 ? d.format('DD/MM') : ''
  }
  if (zoom === 'week') {
    return d.day() === 1 ? d.format('DD') : ''
  }
  return d.format('DD')
}

/** Filter span list to visible day index window (for optional header optimization). */
export const clipSpansToDayRange = (spans, dayStart, dayEnd, dayCounts) => {
  if (!spans.length) return []
  let cursor = 0
  const out = []
  for (const span of spans) {
    const spanStart = cursor
    const spanEnd = cursor + span.count
    cursor = spanEnd
    if (spanEnd <= dayStart || spanStart >= dayEnd) continue
    const clipStart = Math.max(spanStart, dayStart)
    const clipEnd = Math.min(spanEnd, dayEnd)
    out.push({
      ...span,
      count: clipEnd - clipStart,
      clipOffset: clipStart - spanStart,
    })
  }
  return out
}
