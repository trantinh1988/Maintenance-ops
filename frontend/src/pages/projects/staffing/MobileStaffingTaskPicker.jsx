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

const extractPhaseTaskGroups = (nodes) => {
  const groups = []

  const walkForTasks = (list, acc) => {
    list.forEach((node) => {
      if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
        acc.push(node)
      } else {
        walkForTasks(node.children || [], acc)
      }
    })
  }

  const walk = (list) => {
    list.forEach((node) => {
      if (node.nodeType === NODE_TYPES.PROJECT) {
        walk(node.children || [])
      } else if (node.nodeType === NODE_TYPES.PHASE) {
        const tasks = []
        walkForTasks(node.children || [], tasks)
        if (tasks.length) {
          groups.push({
            phaseKey: node.key,
            phaseName: node.name,
            phaseProgress: node.progressPercent || 0,
            tasks,
          })
        }
      }
    })
  }

  walk(nodes)
  return groups
}

const MobileStaffingTaskPicker = ({ treeNodes, selectedTaskId, onSelectTask }) => {
  const groups = useMemo(() => extractPhaseTaskGroups(treeNodes), [treeNodes])

  if (!groups.length) {
    return <Empty description="Chưa có công việc nào" style={{ padding: 32 }} />
  }

  return (
    <div className="staffing-mobile-picker">
      {groups.map(({ phaseKey, phaseName, phaseProgress, tasks }) => (
        <div key={phaseKey} className="staffing-mobile-phase-group">
          <div className="staffing-mobile-phase-header">
            <span className="staffing-mobile-phase-name">{phaseName}</span>
            <span className="staffing-mobile-phase-pct">{phaseProgress}%</span>
          </div>
          <div className="staffing-mobile-task-list">
            {tasks.map((task) => {
              const isSelected = selectedTaskId === task.entityId
              const assigneeCount =
                task.raw?.assignments?.length ||
                (task.assignees ? task.assignees.split(',').filter((s) => s.trim()).length : 0)
              const pct = task.progressPercent || 0
              const color = pctColor(pct)
              return (
                <div
                  key={task.key}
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
            })}
          </div>
        </div>
      ))}
    </div>
  )
}

export default MobileStaffingTaskPicker
