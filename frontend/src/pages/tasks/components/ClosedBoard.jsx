import { useEffect, useMemo, useState } from 'react'
import { Button, Tag } from 'antd'
import { CameraOutlined } from '@ant-design/icons'
import { fetchWorkPhotoBlob } from '../api'
import { DONE_JOBS, displayStatus } from '../constants'
import { closedStamp, groupClosedColumns, relativeStamp, shortTitle, siteName } from '../taskModel'

function Thumbs({ previews, extra }) {
  const [urls, setUrls] = useState([])
  const ids = (previews || []).map((item) => item.id).join(',')
  useEffect(() => {
    let alive = true
    const created = []
    Promise.all((ids ? ids.split(',') : []).map((id) => fetchWorkPhotoBlob(id, 'thumb')
      .then((url) => {
        created.push(url)
        return url
      })
      .catch(() => ''))).then((next) => {
      if (alive) setUrls(next.filter(Boolean))
    })
    return () => {
      alive = false
      created.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [ids])
  if (!urls.length && !extra) return null
  return (
    <div className="task-closed__thumbs">
      {urls.map((url) => <img key={url} src={url} alt="" />)}
      {extra > 0 ? <span>+{extra}</span> : null}
    </div>
  )
}

function ClosedJob({ task, showLead, activeId, onOpen }) {
  const state = displayStatus(task)
  const extra = Math.max(0, (task.photo_count || 0) - (task.photo_previews || []).length)
  return (
    <button
      type="button"
      className={`task-closed__job${activeId === task.id ? ' is-active' : ''}`}
      onClick={() => onOpen(task, '')}
    >
      <div className="task-closed__job-top">
        <strong>{shortTitle(task)}</strong>
        <Tag color={state.color}>{state.label}</Tag>
      </div>
      <div className="task-closed__job-meta">
        <span>{relativeStamp(closedStamp(task)) || state.label}</span>
        {task.status === 'handed_over' && task.handed_over_to_name ? <span>→ {task.handed_over_to_name}</span> : null}
        {showLead && task.assignee_name ? <span>· {task.assignee_name}</span> : null}
        {!task.photo_count ? <span className="task-closed__warn"><CameraOutlined /> Chưa có ảnh</span> : null}
      </div>
      <Thumbs previews={task.photo_previews} extra={extra} />
    </button>
  )
}

/** Chế độ Đã kết thúc: một cột mỗi loại việc, trong cột nhóm theo công trình, mới nhất trước. */
export default function ClosedBoard({ tasks, showLead, activeId, onOpen }) {
  const columns = useMemo(() => groupClosedColumns(tasks), [tasks])
  const [shown, setShown] = useState({})

  if (!columns.length) return <div className="task-empty">Chưa có việc đã kết thúc trong khoảng này</div>

  return (
    <div className={`task-closed${columns.length === 1 ? ' is-one' : ''}`}>
      {columns.map((column) => {
        const limit = shown[column.key] || DONE_JOBS
        const items = column.items.slice(0, limit)
        const groups = []
        const index = new Map()
        items.forEach((task) => {
          const name = siteName(task)
          if (!index.has(name)) {
            index.set(name, { name, items: [] })
            groups.push(index.get(name))
          }
          index.get(name).items.push(task)
        })
        const rest = column.items.length - items.length
        return (
          <section key={column.key} className="task-closed__col" style={{ '--task-accent': column.color }}>
            <header className="task-closed__head">
              <i />
              <strong>{column.label}</strong>
              <span>{column.items.length}</span>
            </header>
            <div className="task-closed__body">
              {groups.map((group) => (
                <div key={group.name} className="task-closed__site">
                  <div className="task-closed__site-name">{group.name}</div>
                  {group.items.map((task) => (
                    <ClosedJob key={task.id} task={task} showLead={showLead} activeId={activeId} onOpen={onOpen} />
                  ))}
                </div>
              ))}
              {rest > 0 ? (
                <Button block type="dashed" onClick={() => setShown((current) => ({ ...current, [column.key]: limit + DONE_JOBS }))}>
                  Xem thêm {Math.min(DONE_JOBS, rest)}
                </Button>
              ) : null}
            </div>
          </section>
        )
      })}
    </div>
  )
}
