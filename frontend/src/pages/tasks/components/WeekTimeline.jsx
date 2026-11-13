import { useLayoutEffect, useMemo, useRef } from 'react'
import { buildTimeline, dayDone, dayPhoto, isExecutorView, jobsOnDay, otOnlyOn, shortTitle, slotDate } from '../taskModel'
import { displayStatus as displayStatusOf, sourceMeta } from '../constants'

function pillTitle(task, dayKey, showLead) {
  const date = slotDate(dayKey)
  const parts = [sourceMeta(task.source_type, task.source_label).label, task.title || shortTitle(task)]
  if (isExecutorView(task)) parts.push('Bạn là người thực hiện')
  else if (dayKey === 'unstaffed') parts.push('Chưa phân công theo ngày')
  else if (dayDone(task, date)) parts.push('Đã làm ngày này')
  else parts.push(displayStatusOf(task).label)
  if (showLead && task.assignee_name) parts.push(task.assignee_name)
  if (dayPhoto(task, date)) parts.push('có ảnh ngày này')
  return parts.join(' · ')
}

function DayPill({ task, dayKey, showLead, activeId, onOpen }) {
  const source = sourceMeta(task.source_type, task.source_label)
  const state = displayStatusOf(task)
  const date = slotDate(dayKey)
  const done = dayDone(task, date)
  const photo = dayPhoto(task, date)
  const otOnly = otOnlyOn(task, date)
  return (
    <button
      type="button"
      className={[
        'task-pill',
        `is-${state.tone}`,
        activeId === task.id && 'is-active',
        done && 'is-day-done',
        isExecutorView(task) && 'is-executor',
        dayKey === 'unstaffed' && 'is-unstaffed',
      ].filter(Boolean).join(' ')}
      style={{ '--task-accent': source.color }}
      title={pillTitle(task, dayKey, showLead)}
      onClick={() => onOpen(task, date || dayKey)}
    >
      <i />
      <span>{shortTitle(task)}</span>
      {done ? <b className="is-done">Đã làm</b> : null}
      {photo ? <b>Ảnh</b> : null}
      {otOnly ? <b className="is-ot">Chỉ OT</b> : null}
    </button>
  )
}

function dayClass(day) {
  return [
    'task-week__day',
    day.key === 'today' && 'is-today',
    day.key === 'overdue' && 'is-overdue',
    (day.key === 'unstaffed' || day.key === 'unscheduled') && 'is-muted',
  ].filter(Boolean).join(' ')
}

export function TimelineLegend() {
  return (
    <div className="task-legend">
      <span><i className="is-warning" />Chờ thực hiện</span>
      <span><i className="is-info" />Đang làm</span>
      <span><i className="is-success" />Đã làm trong ngày</span>
      <span><i className="is-executor" />Bạn thực hiện</span>
      <span><b>Ảnh</b>Có ảnh ngày đó</span>
    </div>
  )
}

/** Lưới tuần (desktop): hàng = công trình, cột = ngày. */
export function WeekGrid({ tasks, range, showLead, activeId, onOpen }) {
  const { days, sites } = useMemo(() => buildTimeline(tasks, range), [range, tasks])
  const scrollerRef = useRef(null)
  const centeredWeek = useRef('')
  const hasSites = sites.length > 0

  // Cột Hôm nay nằm ngoài màn hình (cuối tuần, có cột Quá hạn…) → cuộn ngang đưa nó ra giữa.
  // Chỉ làm khi mở / đổi tuần, không giật lại sau mỗi lần tải lại nền.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller || centeredWeek.current === range.from) return
    const cell = scroller.querySelector('.task-week-grid__head .task-week__day.is-today')
    centeredWeek.current = range.from
    if (!cell) {
      scroller.scrollLeft = 0
      return
    }
    const corner = scroller.querySelector('.task-week-grid__corner')?.offsetWidth || 0
    const box = scroller.getBoundingClientRect()
    const rect = cell.getBoundingClientRect()
    const visible = scroller.clientWidth - corner
    const offset = scroller.scrollLeft + (rect.left - box.left) - corner
    scroller.scrollLeft = Math.max(0, offset - (visible - rect.width) / 2)
  }, [range.from, hasSites])

  if (!hasSites) return <div className="task-empty">Không có việc trong tuần {range.label}</div>
  return (
    <div className="task-week-grid" ref={scrollerRef}>
      <div className="task-week-grid__table" style={{ '--day-count': days.length }}>
        <div className="task-week-grid__head">
          <div className="task-week-grid__corner">Công trình</div>
          {days.map((day) => (
            <div key={day.key} className={dayClass(day)}>
              <span className="task-week__mark">{day.mark}</span>
              <span className="task-week__bubble">{day.bubble}</span>
              {day.sub ? <span className="task-week__sub">{day.sub}</span> : null}
            </div>
          ))}
        </div>
        {sites.map((site) => (
          <div key={site.name} className="task-lane">
            <div className="task-lane__site">
              <div className="task-lane__site-main">
                <span>{site.name}</span>
                {site.systems ? <small>{site.systems}</small> : null}
              </div>
              <em>{site.jobs.length}</em>
            </div>
            {days.map((day) => {
              const jobs = jobsOnDay(site, day.key)
              return (
                <div key={day.key} className={`task-lane__cell${day.key === 'today' ? ' is-today' : ''}`}>
                  {jobs.map((task) => (
                    <DayPill key={task.id} task={task} dayKey={day.key} showLead={showLead} activeId={activeId} onOpen={onOpen} />
                  ))}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
