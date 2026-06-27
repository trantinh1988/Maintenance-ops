/** Gantt zoom levels — scale timeline column width (Sprint 4). */
export const GANTT_ZOOM_LEVELS = {
  day: { key: 'day', label: 'Ngày', dayWidth: 24 },
  week: { key: 'week', label: 'Tuần', dayWidth: 8 },
  month: { key: 'month', label: 'Tháng', dayWidth: 3 },
}

export const DEFAULT_GANTT_ZOOM = 'day'
export const GANTT_ZOOM_STORAGE_KEY = 'mo:gantt-zoom'

export const getDayWidth = (zoom = DEFAULT_GANTT_ZOOM) =>
  GANTT_ZOOM_LEVELS[zoom]?.dayWidth ?? GANTT_ZOOM_LEVELS.day.dayWidth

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
