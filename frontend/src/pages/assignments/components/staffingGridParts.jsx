import { useCallback, useEffect, useMemo, useRef } from 'react'
import dayjs from 'dayjs'
import { Popover } from 'antd'
import { InfoCircleOutlined, TeamOutlined } from '@ant-design/icons'
import { SHIFT_AM, SHIFT_FULL, SHIFT_PM, weightFromShift } from '../staffingUtils'
import { holidayName } from '../../../utils/workCalendar'

/**
 * Phần hiển thị dùng chung cho 2 lưới phân công theo ngày
 * (AssignmentDailyStaffingGrid và StaffingTaskGrid của dự án): tiêu đề ngày có thứ,
 * cột hôm nay / Chủ nhật / ngày đã qua, chú thích ca, cuộn tới hôm nay. Không chứa logic lưu.
 */

const WEEKDAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

export const todayKey = () => dayjs().format('YYYY-MM-DD')

export const dayInfo = (d, today = todayKey()) => ({
  sunday: dayjs(d).day() === 0,
  holiday: holidayName(d),
  isToday: d === today,
  past: d < today,
})

/** Class cho th / td / summary của một cột ngày. */
export const dayColClass = (d, today) => {
  const { sunday, holiday, isToday, past } = dayInfo(d, today)
  return [
    (sunday || holiday) && 'assignment-col-sunday',
    isToday && 'assignment-col-today',
    past && !isToday && 'assignment-col-past',
  ].filter(Boolean).join(' ') || undefined
}

export const dayTitle = (d, today) => {
  const { sunday, holiday, isToday } = dayInfo(d, today)
  return [isToday ? 'Hôm nay' : null, sunday ? 'Chủ nhật' : null, holiday ? `Lễ: ${holiday}` : null]
    .filter(Boolean).join(' · ') || undefined
}

/** Hai dòng: thứ + ngày/tháng. */
export const DayLabel = ({ date }) => (
  <span className="assignment-day">
    <span className="assignment-day__wd">{WEEKDAY_SHORT[dayjs(date).day()]}</span>
    <span className="assignment-day__date">{dayjs(date).format('DD/MM')}</span>
  </span>
)

const LEGEND = [
  { shift: SHIFT_FULL, label: 'N', text: 'Cả ngày' },
  { shift: SHIFT_AM, label: 'S', text: 'Sáng' },
  { shift: SHIFT_PM, label: 'C', text: 'Chiều' },
]

/**
 * Chú thích ô lưới: gọn một dòng «ⓘ Chú thích ô», rê chuột / chạm để xem đủ (ca, hôm nay, ô Tăng ca, cách bấm).
 * Người dùng chốt 2026-12-04: diễn giải chung không chiếm chỗ trong form.
 */
export const ShiftLegend = ({ canEdit, extra = null }) => {
  const content = (
    <div className="assignment-staffing-legend assignment-staffing-legend--popover">
      {LEGEND.map((item) => (
        <span key={item.shift} className="assignment-staffing-legend__item">
          <span className={`assignment-shift-chip assignment-shift-cell--${item.shift}`}>{item.label}</span>
          {item.text}
        </span>
      ))}
      <span className="assignment-staffing-legend__item">
        <span className="assignment-staffing-legend__today" />
        Hôm nay
      </span>
      {extra}
      {canEdit ? <span className="assignment-staffing-legend__hint">Bấm ô để đổi ca: trống → N → S → C</span> : null}
    </div>
  )
  return (
    <div className="assignment-staffing-legend">
      <Popover content={content} trigger={['hover', 'click']} placement="topLeft">
        <span className="assignment-staffing-legend__toggle" role="button" tabIndex={0}>
          <InfoCircleOutlined /> Chú thích ô
        </span>
      </Popover>
    </div>
  )
}

/**
 * Cuộn ngang bảng antd tới cột hôm nay (đặt giữa vùng nhìn).
 * Tự cuộn một lần khi khoảng ngày đổi; trả `scrollToToday` cho nút "Hôm nay".
 */
export const useScrollToToday = (dateColumns, today, ready = true) => {
  const wrapRef = useRef(null)
  const hasToday = useMemo(() => dateColumns.includes(today), [dateColumns, today])

  const scrollToToday = useCallback((smooth = true) => {
    const wrap = wrapRef.current
    if (!wrap) return
    const cell = wrap.querySelector('th.assignment-col-today, .assignment-col-today-anchor')
    // Bảng có scroll.y: header nằm ngoài body, cuộn body thì antd tự đồng bộ header
    const scroller = cell?.closest('.ant-table-content, .staffing-mobile-synced__scroll')
      || wrap.querySelector('.ant-table-body, .ant-table-content, .staffing-mobile-synced__scroll')
    if (!cell || !scroller) return
    const left = cell.offsetLeft - (scroller.clientWidth - cell.offsetWidth) / 2
    scroller.scrollTo({ left: Math.max(0, left), behavior: smooth ? 'smooth' : 'auto' })
  }, [])

  const rangeKey = `${dateColumns[0] || ''}|${dateColumns[dateColumns.length - 1] || ''}`
  useEffect(() => {
    if (!hasToday || !ready) return undefined
    const id = requestAnimationFrame(() => scrollToToday(false))
    return () => cancelAnimationFrame(id)
  }, [rangeKey, hasToday, ready, scrollToToday])

  return { wrapRef, hasToday, scrollToToday }
}

/** Độ rộng Drawer form: rộng hơn khi đang hiện lưới để thấy ~2 tuần không cần cuộn ngang. */
export const formDrawerWidth = (isMobile, withGrid) => {
  if (isMobile) return '100%'
  return withGrid ? 'min(960px, 100vw)' : 'min(720px, 96vw)'
}

/** Số người có ít nhất một ca và tổng ngày công trong khoảng ngày của lưới. */
export const summarizeStaffing = (checked, startDate, endDate) => {
  if (!startDate) return { people: 0, personDays: 0 }
  const from = dayjs(startDate).format('YYYY-MM-DD')
  const to = dayjs(endDate || startDate).format('YYYY-MM-DD')
  let people = 0
  let personDays = 0
  ;(checked || new Map()).forEach((row) => {
    let has = false
    ;(row || new Map()).forEach((shift, d) => {
      if (d < from || d > to) return
      const w = weightFromShift(shift)
      if (!w) return
      has = true
      personDays += w
    })
    if (has) people += 1
  })
  return { people, personDays: Math.round(personDays * 100) / 100 }
}

/** Dòng tóm tắt cho footer Drawer (FormDrawerFooter.summary). */
export const StaffingFooterSummary = ({ checked, startDate, endDate }) => {
  if (!startDate) return null
  const { people, personDays } = summarizeStaffing(checked, startDate, endDate)
  return (
    <span className="assignment-staffing-footer-summary">
      <TeamOutlined />
      {people ? `${people} người · ${personDays} ngày công đã xếp` : 'Chưa xếp nhân viên vào lưới'}
    </span>
  )
}
