import { useMemo, useState } from 'react'
import { Pagination, Progress, Table, Tag, Tooltip } from 'antd'
import { CameraOutlined } from '@ant-design/icons'
import { displayStatus, sourceMeta } from '../constants'
import { colorIncidentPriority, labelIncidentPriority } from '../../../constants/incidentRepairLabels'
import {
  closedStamp,
  compareUrgency,
  executorsOn,
  isClosedTask,
  needsConfirm,
  nextWorkDay,
  progressHint,
  progressOf,
  scheduleInfo,
  siteName,
  todayKey,
  systemLine,
} from '../taskModel'
import TaskCard from './TaskCard'

const MOBILE_PAGE = 15

function crewLine(task, today) {
  const day = nextWorkDay(task, today)
  if (!day) return ''
  const names = executorsOn(task, day)
  return names.length ? names.join(', ') : ''
}

/** Chế độ Danh sách: bảng sắp xếp được (desktop) / thẻ phân trang (mobile). */
export default function TaskListView({
  tasks,
  narrow,
  showLead,
  canAct,
  busyKey,
  activeId,
  onOpen,
  onStart,
  onMarkDay,
}) {
  const today = todayKey()
  const sorted = useMemo(() => [...tasks].sort((a, b) => {
    const closedA = isClosedTask(a)
    const closedB = isClosedTask(b)
    if (closedA !== closedB) return closedA ? 1 : -1
    if (closedA) return String(closedStamp(b)).localeCompare(String(closedStamp(a)))
    return compareUrgency(a, b, today)
  }), [tasks, today])
  const [requestedPage, setPage] = useState(1)
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(sorted.length / MOBILE_PAGE)))

  if (!sorted.length) return <div className="task-empty">Không có việc trong bộ lọc này</div>

  if (narrow) {
    const items = sorted.slice((page - 1) * MOBILE_PAGE, page * MOBILE_PAGE)
    return (
      <div className="task-list-mobile">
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
        {sorted.length > MOBILE_PAGE ? (
          <Pagination
            size="small"
            className="task-list-mobile__pager"
            current={page}
            pageSize={MOBILE_PAGE}
            total={sorted.length}
            showSizeChanger={false}
            onChange={setPage}
          />
        ) : null}
      </div>
    )
  }

  const columns = [
    {
      title: 'Việc',
      key: 'title',
      width: 280,
      render: (_, task) => {
        const source = sourceMeta(task.source_type, task.source_label)
        return (
          <div className="task-table__title" style={{ '--task-accent': source.color }}>
            <span className="task-card__source"><i />{source.label}</span>
            <strong>{task.title || source.label}</strong>
            {task.viewer_role === 'executor' ? <Tag color="orange">Bạn thực hiện</Tag> : null}
            {task.priority === 'urgent' || task.priority === 'high' ? (
              <Tag color={colorIncidentPriority(task.priority)}>{labelIncidentPriority(task.priority)}</Tag>
            ) : null}
          </div>
        )
      },
    },
    {
      title: 'Công trình',
      key: 'site',
      width: 220,
      sorter: (a, b) => siteName(a).localeCompare(siteName(b), 'vi'),
      render: (_, task) => (
        <div className="task-table__site">
          <span>{siteName(task)}</span>
          {systemLine(task) || task.zone_name ? (
            <small>{[systemLine(task), task.zone_name].filter(Boolean).join(' · ')}</small>
          ) : null}
        </div>
      ),
    },
    showLead ? {
      title: 'Người phụ trách',
      key: 'lead',
      width: 160,
      sorter: (a, b) => (a.assignee_name || '').localeCompare(b.assignee_name || '', 'vi'),
      render: (_, task) => task.assignee_name || '—',
    } : null,
    {
      title: 'Người làm (ngày gần nhất)',
      key: 'crew',
      width: 190,
      render: (_, task) => crewLine(task, today) || <span className="task-muted">—</span>,
    },
    {
      title: 'Lịch / hạn',
      key: 'schedule',
      width: 200,
      sorter: (a, b) => compareUrgency(a, b, today),
      render: (_, task) => {
        const info = scheduleInfo(task, today)
        return <span className={`task-card__when is-${info.tone}`}>{info.label}</span>
      },
    },
    {
      title: 'Tiến độ',
      key: 'progress',
      width: 130,
      sorter: (a, b) => progressOf(a).percent - progressOf(b).percent,
      render: (_, task) => {
        const progress = progressOf(task)
        if (!progress.total) return <span className="task-muted">—</span>
        return (
          <Tooltip title={progressHint(progress)}>
            <span className="task-card__progress">
              <Progress percent={progress.percent} size="small" showInfo={false} />
              <em>{progress.done}/{progress.total}</em>
            </span>
          </Tooltip>
        )
      },
    },
    {
      title: 'Cập nhật gần nhất',
      key: 'note',
      ellipsis: true,
      render: (_, task) => (
        <span className="task-table__note">
          {task.photo_count ? <span className="task-card__count"><CameraOutlined /> {task.photo_count}</span> : null}
          {task.last_note?.body || <span className="task-muted">Chưa có ghi chú</span>}
        </span>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 130,
      sorter: (a, b) => displayStatus(a).label.localeCompare(displayStatus(b).label, 'vi'),
      render: (_, task) => {
        const state = displayStatus(task)
        return (
          <span className="task-table__status">
            <Tag color={state.color}>{state.label}</Tag>
            {needsConfirm(task) ? <Tag color="gold">Cần xác nhận</Tag> : null}
          </span>
        )
      },
    },
  ].filter(Boolean)

  return (
    <Table
      className="task-table"
      size="middle"
      rowKey="id"
      columns={columns}
      dataSource={sorted}
      scroll={{ x: 1250 }}
      rowClassName={(task) => (task.id === activeId ? 'is-active' : '')}
      onRow={(task) => ({ onClick: () => onOpen(task, '') })}
      pagination={{ pageSize: 20, showSizeChanger: true, pageSizeOptions: [20, 50, 100], showTotal: (total) => `${total} việc` }}
    />
  )
}
