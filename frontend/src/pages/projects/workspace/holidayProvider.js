import dayjs from 'dayjs'

/**
 * TimelineCalendarProvider stub — Sprint 3.
 * Sprint 5+ can load public holidays from API/config.
 */
export const createHolidayProvider = (holidayDates = []) => {
  const set = new Set(
    holidayDates.map((d) => dayjs(d).format('YYYY-MM-DD'))
  )

  return {
    isHoliday(date) {
      const iso = dayjs(date).format('YYYY-MM-DD')
      return set.has(iso)
    },
  }
}

export const defaultHolidayProvider = createHolidayProvider()
