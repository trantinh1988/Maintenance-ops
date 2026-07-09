/**
 * Utility functions cho performance optimization
 * GIAI ĐOẠN 1+2 improvements
 */

import dayjs from 'dayjs'

/**
 * Chunk processor - divide large array into chunks and process với delay
 * Không block main thread
 */
export async function processInChunks(items, processor, chunkSize = 100, delayMs = 0) {
  const results = []

  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize)

    // Process chunk
    const chunkResults = await Promise.all(chunk.map((item) => processor(item)))
    results.push(...chunkResults)

    // Add delay between chunks (requestIdleCallback or setTimeout)
    if (i + chunkSize < items.length) {
      await new Promise((resolve) => {
        if (typeof requestIdleCallback !== 'undefined') {
          requestIdleCallback(() => resolve(), { timeout: delayMs })
        } else {
          setTimeout(resolve, delayMs)
        }
      })
    }
  }

  return results
}

/**
 * Ngoài giờ = ngoài business hours + ngoài hành chính
 * Returns list các ngày ngoài giờ từ dateRange
 */
export function getOvertimeDateRanges(dateRange, businessHourStart = 8, businessHourEnd = 17, saturdayOff = false, sundayOff = true) {
  if (!dateRange || !dateRange[0] || !dateRange[1]) return []

  const ranges = []
  const startDate = dayjs(dateRange[0]).startOf('day')
  const endDate = dayjs(dateRange[1]).endOf('day')

  let current = startDate.clone()
  while (current.isBefore(endDate)) {
    const dayOfWeek = current.day() // 0 = Sun, 6 = Sat
    const isWeekend = (dayOfWeek === 0 && sundayOff) || (dayOfWeek === 6 && saturdayOff)

    if (isWeekend) {
      ranges.push({
        date: current.format('YYYY-MM-DD'),
        reason: 'weekend',
        isOvertime: true,
      })
    }

    current = current.add(1, 'day')
  }

  return ranges
}

/**
 * Grouping worker wrapper - process grouping off main thread
 */
export function createGroupingWorker() {
  return new Promise((resolve, reject) => {
    try {
      // Sử dụng dynamic import để load worker
      const workerScript = `
        ${normalizeKeyText.toString()}
        ${groupRows.toString()}
        self.onmessage = function (event) {
          const { action, rows = [], options = {} } = event.data
          if (action === 'group') {
            try {
              const result = groupRows(rows, options)
              self.postMessage({ action: 'group_result', data: result, error: null })
            } catch (error) {
              self.postMessage({ action: 'group_result', data: null, error: error.message })
            }
          }
        }
      `
      const blob = new Blob([workerScript], { type: 'application/javascript' })
      const worker = new Worker(URL.createObjectURL(blob))
      resolve(worker)
    } catch (error) {
      reject(error)
    }
  })
}

/**
 * Sort date newest first
 */
export function sortByDateNewestFirst(a, b) {
  const dateA = a.execution_date ? dayjs(a.execution_date).valueOf() : 0
  const dateB = b.execution_date ? dayjs(b.execution_date).valueOf() : 0
  return dateB - dateA
}

/**
 * Build URL search params from filters
 */
export function buildFilterParams(filters) {
  const params = new URLSearchParams()

  if (filters.dateRange?.[0] && filters.dateRange?.[1]) {
    params.append('date_from', filters.dateRange[0].format('YYYY-MM-DD'))
    params.append('date_to', filters.dateRange[1].format('YYYY-MM-DD'))
  }

  if (filters.selectedUser) {
    params.append('user_id', filters.selectedUser)
  }

  if (filters.selectedBuilding) {
    params.append('building', filters.selectedBuilding)
  }

  if (filters.selectedSystem) {
    params.append('system_type', filters.selectedSystem)
  }

  if (filters.selectedWorkType && filters.selectedWorkType !== 'all') {
    params.append('work_type', filters.selectedWorkType)
  }

  return params.toString()
}

/**
 * Debounce function để tránh spam API calls
 */
export function debounce(func, wait = 300) {
  let timeout
  return function executedFunction(...args) {
    const later = () => {
      clearTimeout(timeout)
      func(...args)
    }
    clearTimeout(timeout)
    timeout = setTimeout(later, wait)
  }
}

/**
 * Throttle function
 */
export function throttle(func, limit = 1000) {
  let inThrottle
  return function (...args) {
    if (!inThrottle) {
      func.apply(this, args)
      inThrottle = true
      setTimeout(() => (inThrottle = false), limit)
    }
  }
}

// Helper functions cho worker (copy từ main logic)
function normalizeKeyText(v) {
  try {
    return String(v || '')
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase()
  } catch (_) {
    return String(v || '').replace(/\s+/g, ' ').trim().toLowerCase()
  }
}

function groupRows(rows, options = {}) {
  // ... grouping logic ...
  return rows
}
