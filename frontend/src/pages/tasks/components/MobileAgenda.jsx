import { useEffect, useMemo, useState } from 'react'
import { Button } from 'antd'
import { CheckCircleOutlined, DownOutlined, UpOutlined } from '@ant-design/icons'
import { buildAgenda, defaultAgendaGroup, splitDoneToday, todayKey } from '../taskModel'
import TaskCard from './TaskCard'

const GROUP_LIMIT = 10

/** Nhãn ngắn trên thanh chọn nhóm (mobile) */
const SHORT_TITLE = { overdue: 'Quá hạn', today: 'Hôm nay', soon: 'Sắp tới', later: 'Chưa lịch' }

/**
 * Chế độ Hôm nay trên mobile: thanh chọn nhóm dính trên cùng (Hôm nay · Quá hạn · Sắp tới · Chưa có lịch, kèm số),
 * mỗi lần chỉ hiện một nhóm, thẻ gọn. Trong nhóm Hôm nay: việc còn phải làm trước, việc đã bấm «Đã làm ngày này»
 * gom xuống cuối và thu gọn. `jumpTick` đổi (nút Hôm nay của thanh dưới) → chọn lại nhóm Hôm nay.
 */
export default function MobileAgenda({ tasks, showLead, canAct, busyKey, activeId, onOpen, onStart, onMarkDay, jumpTick }) {
  const today = todayKey()
  const groups = useMemo(() => buildAgenda(tasks, today), [tasks, today])
  const [picked, setPicked] = useState(null)
  const [showAll, setShowAll] = useState(false)
  const [showDone, setShowDone] = useState(false)

  const fallback = defaultAgendaGroup(groups)
  const current = groups.find((group) => group.key === picked && group.items.length) ? picked : fallback
  const group = groups.find((item) => item.key === current)

  // Nút "Hôm nay" (thanh dưới): mở nhóm Hôm nay và bung cả phần đã làm — thấy đủ việc hôm nay
  useEffect(() => {
    if (!jumpTick) return
    setPicked('today')
    setShowDone(true)
  }, [jumpTick])

  useEffect(() => {
    setShowAll(false)
  }, [current])

  if (!groups.some((item) => item.items.length)) {
    return <div className="task-empty">Không có việc đang giữ trong bộ lọc này</div>
  }

  const { todo, done } = current === 'today' ? splitDoneToday(group.items, today) : { todo: group.items, done: [] }
  // Không còn việc phải làm → phần đã làm luôn mở (khỏi bấm thêm)
  const doneOpen = showDone || !todo.length
  const list = showAll ? todo : todo.slice(0, GROUP_LIMIT)
  const card = (task) => (
    <TaskCard
      key={task.id}
      task={task}
      day={today}
      compact
      showLead={showLead}
      canAct={canAct(task)}
      busyKey={busyKey}
      active={activeId === task.id}
      onOpen={onOpen}
      onStart={onStart}
      onMarkDay={onMarkDay}
    />
  )

  return (
    <div className="task-magenda" data-agenda-group="today">
      <div className="task-magenda__tabs" role="tablist" aria-label="Nhóm việc">
        {groups.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={item.key === current}
            disabled={!item.items.length}
            className={`task-magenda__tab is-${item.tone}${item.key === current ? ' is-active' : ''}`}
            onClick={() => setPicked(item.key)}
          >
            {SHORT_TITLE[item.key] || item.title}
            <b>{item.items.length}</b>
          </button>
        ))}
      </div>

      <div className="task-magenda__hint">
        {current === 'today'
          ? `${group.hint} · ${todo.length} còn phải làm${done.length ? ` · ${done.length} đã làm` : ''}`
          : group.hint}
      </div>

      {todo.length ? (
        <div className="task-magenda__list">{list.map(card)}</div>
      ) : current === 'today' ? (
        <div className="task-magenda__clear">
          <CheckCircleOutlined /> {done.length ? 'Đã làm hết việc hôm nay' : 'Hôm nay không có việc'}
        </div>
      ) : null}

      {todo.length > GROUP_LIMIT ? (
        <Button type="link" block className="task-magenda__more" onClick={() => setShowAll((value) => !value)}>
          {showAll ? 'Thu gọn' : `Xem thêm ${todo.length - GROUP_LIMIT} việc`}
        </Button>
      ) : null}

      {done.length ? (
        <div className="task-magenda__done">
          <button type="button" className="task-magenda__done-head" onClick={() => setShowDone((value) => !value)}>
            <CheckCircleOutlined /> Đã làm hôm nay <b>{done.length}</b>
            {doneOpen ? <UpOutlined /> : <DownOutlined />}
          </button>
          {doneOpen ? <div className="task-magenda__list">{done.map(card)}</div> : null}
        </div>
      ) : null}
    </div>
  )
}
