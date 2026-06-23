import { useMemo } from 'react'
import { Card, Tooltip, Empty, Tag } from 'antd'
import dayjs from 'dayjs'
import { getOptionLabel, TASK_PRIORITY_OPTIONS } from './constants'

const BAR_COLORS = {
  pending: '#d9d9d9',
  in_progress: '#1677ff',
  completed: '#52c41a',
  overdue: '#ff4d4f',
  on_hold: '#faad14',
}

const ProjectGantt = ({ tasks = [], projectStart, projectEnd, onSelectTask }) => {
  const { rangeStart, rangeEnd, rows, totalDays } = useMemo(() => {
    const dated = tasks.filter((t) => t.start_date || t.due_date)
    if (dated.length === 0) {
      const now = dayjs()
      return { rangeStart: now, rangeEnd: now.add(30, 'day'), rows: [], totalDays: 30 }
    }

    let min = projectStart ? dayjs(projectStart) : null
    let max = projectEnd ? dayjs(projectEnd) : null

    dated.forEach((t) => {
      const s = dayjs(t.start_date || t.due_date)
      const e = dayjs(t.due_date || t.start_date)
      if (!min || s.isBefore(min)) min = s
      if (!max || e.isAfter(max)) max = e
    })

    min = min.startOf('day')
    max = max.add(7, 'day').startOf('day')
    const days = Math.max(max.diff(min, 'day'), 1)

    const rows = dated.map((task) => {
      const start = dayjs(task.start_date || task.due_date).startOf('day')
      const end = dayjs(task.due_date || task.start_date).startOf('day')
      const left = (start.diff(min, 'day') / days) * 100
      const width = Math.max(((end.diff(start, 'day') + 1) / days) * 100, 2)
      return { task, left, width, start, end }
    })

    return { rangeStart: min, rangeEnd: max, rows, totalDays: days }
  }, [tasks, projectStart, projectEnd])

  if (rows.length === 0) {
    return <Empty description="Chưa có công việc có ngày bắt đầu / hạn để hiển thị Gantt" />
  }

  const monthMarkers = []
  let cursor = rangeStart.startOf('month')
  while (cursor.isBefore(rangeEnd)) {
    const left = (cursor.diff(rangeStart, 'day') / totalDays) * 100
    if (left >= 0 && left <= 100) {
      monthMarkers.push({ label: cursor.format('MM/YYYY'), left })
    }
    cursor = cursor.add(1, 'month')
  }

  return (
    <Card size="small" title="Biểu đồ Gantt">
      <div style={{ overflowX: 'auto', paddingBottom: 8 }}>
        <div style={{ minWidth: 720, position: 'relative' }}>
          <div style={{ height: 28, borderBottom: '1px solid #f0f0f0', position: 'relative', marginBottom: 8 }}>
            {monthMarkers.map((m) => (
              <span
                key={m.label}
                style={{
                  position: 'absolute',
                  left: `${m.left}%`,
                  fontSize: 11,
                  color: '#888',
                  transform: 'translateX(-50%)',
                }}
              >
                {m.label}
              </span>
            ))}
          </div>
          {rows.map(({ task, left, width, start, end }) => (
            <div
              key={task.id}
              style={{ display: 'flex', alignItems: 'center', marginBottom: 10, minHeight: 32 }}
            >
              <div
                style={{
                  width: 180,
                  flexShrink: 0,
                  paddingRight: 8,
                  fontSize: 12,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={task.name}
              >
                {task.name}
                {task.parent_task ? (
                  <Tag style={{ marginLeft: 4 }} color="purple">
                    sub
                  </Tag>
                ) : null}
              </div>
              <div style={{ flex: 1, position: 'relative', height: 24, background: '#fafafa', borderRadius: 4 }}>
                <Tooltip
                  title={`${start.format('DD/MM/YYYY')} → ${end.format('DD/MM/YYYY')} | ${getOptionLabel(TASK_PRIORITY_OPTIONS, task.priority)}`}
                >
                  <div
                    onClick={() => onSelectTask?.(task)}
                    style={{
                      position: 'absolute',
                      left: `${left}%`,
                      width: `${width}%`,
                      height: '100%',
                      background: BAR_COLORS[task.status] || '#1677ff',
                      borderRadius: 4,
                      cursor: 'pointer',
                      minWidth: 4,
                      opacity: task.status === 'completed' ? 0.75 : 1,
                    }}
                  />
                </Tooltip>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ marginTop: 8, fontSize: 12, color: '#888' }}>
        {rangeStart.format('DD/MM/YYYY')} — {rangeEnd.format('DD/MM/YYYY')} · {rows.length} công việc
      </div>
    </Card>
  )
}

export default ProjectGantt
