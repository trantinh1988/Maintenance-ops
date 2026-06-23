import { useMemo } from 'react'
import { Calendar, Badge, Card } from 'antd'
import dayjs from 'dayjs'

const ProjectCalendar = ({ tasks = [], onSelectTask }) => {
  const tasksByDate = useMemo(() => {
    const map = {}
    tasks.forEach((task) => {
      const key = task.due_date || task.start_date
      if (!key) return
      const d = dayjs(key).format('YYYY-MM-DD')
      if (!map[d]) map[d] = []
      map[d].push(task)
    })
    return map
  }, [tasks])

  const dateCellRender = (value) => {
    const key = value.format('YYYY-MM-DD')
    const dayTasks = tasksByDate[key] || []
    if (dayTasks.length === 0) return null
    return (
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {dayTasks.slice(0, 3).map((task) => (
          <li key={task.id}>
            <Badge
              status={task.status === 'overdue' ? 'error' : task.status === 'completed' ? 'success' : 'processing'}
              text={
                <span
                  style={{ fontSize: 11, cursor: 'pointer' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    onSelectTask?.(task)
                  }}
                >
                  {task.name}
                </span>
              }
            />
          </li>
        ))}
        {dayTasks.length > 3 && (
          <li style={{ fontSize: 11, color: '#888' }}>+{dayTasks.length - 3} việc</li>
        )}
      </ul>
    )
  }

  return (
    <Card size="small" title="Lịch công việc (theo hạn / ngày bắt đầu)">
      <Calendar cellRender={dateCellRender} />
      <Card size="small" type="inner" title="Gợi ý" style={{ marginTop: 12 }}>
        <span style={{ color: '#666', fontSize: 13 }}>
          Bấm vào tên công việc trên lịch để mở chi tiết. Ngày hiển thị ưu tiên theo hạn hoàn thành.
        </span>
      </Card>
    </Card>
  )
}

export default ProjectCalendar
