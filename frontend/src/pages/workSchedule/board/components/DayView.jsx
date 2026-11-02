import { Empty, Tag } from 'antd'
import dayjs from 'dayjs'
import { fmtHours } from '../boardModel'
import JobRow from './JobRow'

const dayStats = (day, showOt) => {
  const people = new Set()
  let ot = 0
  day.jobs.forEach((job) => job.people.forEach((p) => {
    people.add(p.user_id)
    ot += p.ot?.hours || 0
  }))
  ;(day.ot_unmatched || []).forEach((o) => { ot += o.ot?.hours || 0 })
  return [
    `${day.jobs.length} việc`,
    `${people.size} người`,
    showOt && ot > 0 ? `OT ${fmtHours(ot)} giờ` : null,
  ].filter(Boolean).join(' · ')
}

/** Theo ngày: mỗi ngày một khối, liệt kê việc + người. Ngày trống vẫn hiện (khoảng ≤ 31 ngày). */
export default function DayView({ board, showOt, showEmptyDays, onOpenJob, onOtJob }) {
  const days = (board?.days || []).filter((d) => showEmptyDays || d.jobs.length || d.ot_unmatched?.length)
  if (!days.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có lịch trong khoảng ngày đã chọn" />
  }
  return (
    <div className="wsb-days">
      {days.map((day) => (
        <section
          key={day.date}
          className={`wsb-day${day.is_today ? ' is-today' : ''}${day.is_off_day || day.holiday ? ' is-off' : ''}`}
        >
          <header className="wsb-day__head">
            <div className="wsb-day__date">
              <span className="wsb-day__wd">{day.weekday}</span>
              <span className="wsb-day__dm">{dayjs(day.date).format('DD/MM/YYYY')}</span>
              {day.is_today ? <Tag bordered={false} color="blue">Hôm nay</Tag> : null}
              {day.holiday ? <Tag bordered={false} color="orange">Lễ: {day.holiday}</Tag> : null}
              {!day.holiday && day.is_off_day ? <Tag bordered={false} color="orange">Ngày nghỉ</Tag> : null}
            </div>
            <div className="wsb-day__stats">{dayStats(day, showOt)}</div>
          </header>
          {day.jobs.length ? (
            <div className="wsb-day__jobs">
              {day.jobs.map((job) => (
                <JobRow
                  key={job.key}
                  job={job}
                  showOt={showOt}
                  onOpen={(j) => onOpenJob(j, day)}
                  onOt={onOtJob ? (j) => onOtJob(j, day) : null}
                />
              ))}
            </div>
          ) : (
            <div className="wsb-day__empty">Chưa có lịch</div>
          )}
          {showOt && day.ot_unmatched?.length ? (
            <div className="wsb-day__warn">
              <strong>OT không có trên lịch ngày này:</strong>{' '}
              {day.ot_unmatched.map((o) => (
                `${o.full_name}${o.ot.start && o.ot.end ? ` ${o.ot.start}–${o.ot.end}` : ''} (${fmtHours(o.ot.hours)} giờ)`
              )).join(' · ')}
              {' — kiểm tra lưới phân công hoặc bảng OT.'}
            </div>
          ) : null}
        </section>
      ))}
    </div>
  )
}
