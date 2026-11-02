import { useMemo, useState } from 'react'
import { Button } from 'antd'
import { buildAgenda, todayKey } from '../taskModel'
import TaskCard from './TaskCard'

const GROUP_LIMIT = 12

/** Chế độ Hôm nay: Quá hạn · Hôm nay · Sắp tới · Chưa có lịch gần — thẻ có thao tác nhanh. */
export default function TodayAgenda({ tasks, showLead, canAct, busyKey, activeId, onOpen, onStart, onMarkDay }) {
  const today = todayKey()
  const groups = useMemo(() => buildAgenda(tasks, today), [tasks, today])
  const [expanded, setExpanded] = useState({})
  const visible = groups.filter((group) => group.items.length)

  if (!visible.length) {
    return <div className="task-empty">Không có việc đang giữ trong bộ lọc này</div>
  }

  return (
    <div className="task-agenda">
      {visible.map((group) => {
        const open = expanded[group.key] || group.items.length <= GROUP_LIMIT
        const items = open ? group.items : group.items.slice(0, GROUP_LIMIT)
        return (
          <section
            key={group.key}
            className={`task-agenda__group is-${group.tone}`}
            data-agenda-group={group.key}
          >
            <header className="task-agenda__head">
              <strong>{group.title}</strong>
              <span className="task-agenda__count">{group.items.length}</span>
              <em>{group.hint}</em>
            </header>
            <div className="task-agenda__grid">
              {items.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  day={today}
                  showLead={showLead}
                  canAct={canAct(task)}
                  busyKey={busyKey}
                  active={activeId === task.id}
                  onOpen={onOpen}
                  onStart={onStart}
                  onMarkDay={onMarkDay}
                />
              ))}
            </div>
            {group.items.length > GROUP_LIMIT ? (
              <Button
                type="link"
                className="task-agenda__more"
                onClick={() => setExpanded((current) => ({ ...current, [group.key]: !open }))}
              >
                {open ? 'Thu gọn' : `Xem thêm ${group.items.length - GROUP_LIMIT} việc`}
              </Button>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
