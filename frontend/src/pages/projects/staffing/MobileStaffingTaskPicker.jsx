import { useMemo } from 'react'
import { Empty, Progress, Tag } from 'antd'
import { TeamOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { NODE_TYPES } from '../workspace/buildWbsTree'
import { TASK_STATUS_OPTIONS, getOptionColor, getOptionLabel } from '../constants'

const fmt = (v) => (v ? dayjs(v).format('DD/MM') : '—')

const pctColor = (pct) => {
  if (pct >= 70) return '#52c41a'
  if (pct >= 40) return '#1677ff'
  return '#fa8c16'
}

const collectTasks = (list, acc) => {
  list.forEach((node) => {
    if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
      acc.push(node)
    } else {
      collectTasks(node.children || [], acc)
    }
  })
}

/**
 * Giai đoạn → Hạng mục → Công việc (để mobile biết CV thuộc hạng mục nào).
 */
const extractPhaseItemTaskGroups = (nodes) => {
  const groups = []

  const walk = (list) => {
    list.forEach((node) => {
      if (node.nodeType === NODE_TYPES.PROJECT) {
        walk(node.children || [])
        return
      }
      if (node.nodeType !== NODE_TYPES.PHASE) return

      const items = []
      const orphanTasks = []

      ;(node.children || []).forEach((child) => {
        if (child.nodeType === NODE_TYPES.ITEM) {
          const tasks = []
          collectTasks(child.children || [], tasks)
          if (tasks.length) {
            items.push({
              itemKey: child.key,
              itemName: child.name,
              itemProgress: child.progressPercent || 0,
              tasks,
            })
          }
        } else if (child.nodeType === NODE_TYPES.VIRTUAL) {
          const tasks = []
          collectTasks(child.children || [], tasks)
          if (tasks.length) {
            items.push({
              itemKey: child.key,
              itemName: child.name || 'Không thuộc hạng mục',
              itemProgress: child.progressPercent || 0,
              tasks,
              isVirtual: true,
            })
          }
        } else if (child.nodeType === NODE_TYPES.TASK || child.nodeType === NODE_TYPES.SUBTASK) {
          orphanTasks.push(child)
        } else {
          collectTasks(child.children || [], orphanTasks)
        }
      })

      if (orphanTasks.length) {
        items.push({
          itemKey: `${node.key}__orphan`,
          itemName: 'Không thuộc hạng mục',
          itemProgress: 0,
          tasks: orphanTasks,
          isVirtual: true,
        })
      }

      if (items.length) {
        groups.push({
          phaseKey: node.key,
          phaseName: node.name,
          phaseProgress: node.progressPercent || 0,
          items,
        })
      }
    })
  }

  walk(nodes)
  return groups
}

const TaskRow = ({ task, selectedTaskId, onSelectTask }) => {
  const isSelected = selectedTaskId === task.entityId
  const assigneeCount =
    task.raw?.assignments?.length ||
    (task.assignees ? task.assignees.split(',').filter((s) => s.trim()).length : 0)
  const pct = task.progressPercent || 0
  const color = pctColor(pct)

  return (
    <div
      className={`staffing-mobile-task-row${isSelected ? ' selected' : ''}`}
      onClick={() => onSelectTask(task.entityId, task.key)}
      role="button"
      tabIndex={0}
    >
      <div className="staffing-mobile-task-top">
        <span className="staffing-mobile-task-name">{task.name}</span>
        <Tag
          color={getOptionColor(TASK_STATUS_OPTIONS, task.status)}
          style={{ margin: 0, fontSize: 10, borderRadius: 999, padding: '0 5px', flexShrink: 0 }}
        >
          {getOptionLabel(TASK_STATUS_OPTIONS, task.status)}
        </Tag>
      </div>
      <div className="staffing-mobile-task-meta">
        <span>{fmt(task.startDate)} → {fmt(task.finishDate)}</span>
        {assigneeCount > 0 && (
          <span className="staffing-mobile-task-ns">
            <TeamOutlined /> {assigneeCount} NS
          </span>
        )}
        <span style={{ color, fontWeight: 700 }}>{pct}%</span>
      </div>
      <Progress
        percent={pct}
        size="small"
        showInfo={false}
        strokeColor={color}
        style={{ marginBottom: 0 }}
      />
    </div>
  )
}

const MobileStaffingTaskPicker = ({ treeNodes, selectedTaskId, onSelectTask }) => {
  const groups = useMemo(() => extractPhaseItemTaskGroups(treeNodes), [treeNodes])

  if (!groups.length) {
    return <Empty description="Chưa có công việc nào" style={{ padding: 32 }} />
  }

  return (
    <div className="staffing-mobile-picker">
      {groups.map(({ phaseKey, phaseName, phaseProgress, items }) => (
        <div key={phaseKey} className="staffing-mobile-phase-group">
          <div className="staffing-mobile-phase-header">
            <span className="staffing-mobile-phase-name">
              <span className="staffing-mobile-level-label">Giai đoạn</span>
              {phaseName}
            </span>
            <span className="staffing-mobile-phase-pct">{phaseProgress}%</span>
          </div>

          {items.map(({ itemKey, itemName, itemProgress, tasks, isVirtual }) => (
            <div key={itemKey} className="staffing-mobile-item-block">
              <div className={`staffing-mobile-item-header${isVirtual ? ' is-virtual' : ''}`}>
                <span className="staffing-mobile-item-name">
                  <span className="staffing-mobile-level-label">Hạng mục</span>
                  {itemName}
                </span>
                {!isVirtual && (
                  <span className="staffing-mobile-item-pct">{itemProgress}%</span>
                )}
              </div>
              <div className="staffing-mobile-task-list">
                {tasks.map((task) => (
                  <TaskRow
                    key={task.key}
                    task={task}
                    selectedTaskId={selectedTaskId}
                    onSelectTask={onSelectTask}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export default MobileStaffingTaskPicker
