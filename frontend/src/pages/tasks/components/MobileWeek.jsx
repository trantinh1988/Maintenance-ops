import { useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { EnvironmentOutlined } from '@ant-design/icons'
import { defaultWeekDay, slotDate, todayKey, weekStrip } from '../taskModel'
import TaskCard from './TaskCard'

const WEEKDAY_FULL = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy']

/** Tiêu đề ngày đang chọn: "Hôm nay · Thứ Sáu 30/10" / "Quá hạn" / "Chưa phân công" */
function dayHeading(day) {
  if (!day.date) return day.mark
  const d = dayjs(day.date)
  const label = `${WEEKDAY_FULL[d.day()]} ${d.format('DD/MM')}`
  return day.key === 'today' ? `Hôm nay · ${label}` : label
}

/**
 * Chế độ Theo tuần trên mobile: dải ô ngày ngang (T2 … CN, thêm Quá hạn / Chưa phân công / Chưa xếp ngày khi có),
 * mỗi ô có số việc và chấm "đã làm hết"; chạm một ô → việc của ngày đó gom theo công trình, thẻ gọn có nút
 * «Đã làm ngày này» đúng ngày. Mặc định chọn hôm nay (tuần hiện tại) hoặc ngày đầu có việc.
 */
export default function MobileWeek({ tasks, range, showLead, canAct, busyKey, activeId, onOpen, onStart, onMarkDay }) {
  const strip = useMemo(() => weekStrip(tasks, range), [tasks, range])
  const [picked, setPicked] = useState(null)
  const stripRef = useRef(null)
  const today = todayKey()

  // Đổi tuần → chọn lại ô mặc định
  useEffect(() => {
    setPicked(null)
  }, [range.from])

  const currentKey = strip.some((day) => day.key === picked) ? picked : defaultWeekDay(strip)
  const day = strip.find((item) => item.key === currentKey)

  // Đưa ô đang chọn vào giữa dải khi dải dài hơn màn hình
  useEffect(() => {
    const node = stripRef.current?.querySelector('.is-picked')
    node?.scrollIntoView({ inline: 'center', block: 'nearest' })
  }, [currentKey])

  const total = strip.filter((item) => item.date).reduce((sum, item) => sum + item.count, 0)

  return (
    <div className="task-mweek">
      <div className="task-mweek__strip" ref={stripRef} role="tablist" aria-label="Ngày trong tuần">
        {strip.map((item) => {
          const special = !item.date
          const allDone = item.count > 0 && item.done === item.count
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={item.key === currentKey}
              className={[
                'task-mweek__day',
                item.key === currentKey && 'is-picked',
                item.key === 'today' && 'is-today',
                item.key === 'overdue' && 'is-overdue',
                special && 'is-special',
                item.date && item.date < today && 'is-past',
                !item.count && 'is-empty',
              ].filter(Boolean).join(' ')}
              onClick={() => setPicked(item.key)}
            >
              <span className="task-mweek__dow">
                {special ? item.mark : (item.key === 'today' ? 'Nay' : item.mark)}
              </span>
              <span className="task-mweek__date">{special ? item.bubble : dayjs(item.date).format('DD')}</span>
              <span className={`task-mweek__count${allDone ? ' is-done' : ''}`}>
                {item.count ? item.count : '·'}
              </span>
            </button>
          )
        })}
      </div>

      <div className="task-mweek__summary">
        Tuần {range.label}: <b>{total}</b> lượt việc có lịch
      </div>

      {day ? (
        <section className="task-mweek__body">
          <header className="task-mweek__head">
            <strong>{dayHeading(day)}</strong>
            <span>
              {day.count
                ? `${day.count} việc · ${day.sites.length} công trình${day.date && day.done ? ` · ${day.done} đã làm` : ''}`
                : 'Không có việc'}
            </span>
          </header>
          {day.count === 0 ? (
            <div className="task-empty">Không có việc ngày này</div>
          ) : (
            day.sites.map((site) => (
              <div key={site.name} className="task-mweek__site">
                {day.sites.length > 1 ? (
                  <div className="task-mweek__site-name">
                    <EnvironmentOutlined /> {site.name}
                    {site.systems ? <em> · {site.systems}</em> : null}
                  </div>
                ) : null}
                <div className="task-magenda__list">
                  {site.jobs.map((task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      day={slotDate(day.key) || today}
                      compact
                      showLead={showLead}
                      canAct={canAct(task)}
                      busyKey={busyKey}
                      active={activeId === task.id}
                      onOpen={(item) => onOpen(item, slotDate(day.key) || day.key)}
                      onStart={onStart}
                      onMarkDay={onMarkDay}
                    />
                  ))}
                </div>
              </div>
            ))
          )}
        </section>
      ) : null}
    </div>
  )
}
