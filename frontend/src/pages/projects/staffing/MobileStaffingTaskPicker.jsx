import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Empty, Progress, Space, Tag } from 'antd'
import {
  DownOutlined,
  RightOutlined,
  TeamOutlined,
  ExpandAltOutlined,
  ShrinkOutlined,
} from '@ant-design/icons'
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

/** Giai đoạn → Hạng mục → Công việc */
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
        const taskCount = items.reduce((s, it) => s + it.tasks.length, 0)
        groups.push({
          phaseKey: node.key,
          phaseName: node.name,
          phaseProgress: node.progressPercent || 0,
          itemCount: items.length,
          taskCount,
          items,
        })
      }
    })
  }

  walk(nodes)
  return groups
}

const findKeysForTask = (groups, selectedTaskId) => {
  if (selectedTaskId == null) return { phaseKey: null, itemKey: null }
  for (const phase of groups) {
    for (const item of phase.items) {
      if (item.tasks.some((t) => t.entityId === selectedTaskId)) {
        return { phaseKey: phase.phaseKey, itemKey: item.itemKey }
      }
    }
  }
  return { phaseKey: null, itemKey: null }
}

const TaskRow = ({ task, selectedTaskId, onSelectTask }) => {
  const isSelected = selectedTaskId === task.entityId
  const assigneeCount =
    task.raw?.assignments?.length ||
    (task.assignees ? task.assignees.split(',').filter((s) => s.trim()).length : 0)
  const pct = task.progressPercent || 0
  const color = pctColor(pct)

  return (
    <button
      type="button"
      className={`staffing-mobile-task-row${isSelected ? ' selected' : ''}`}
      onClick={() => onSelectTask(task.entityId, task.key)}
    >
      <div className="staffing-mobile-task-accent" aria-hidden />
      <div className="staffing-mobile-task-body">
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
    </button>
  )
}

const MobileStaffingTaskPicker = ({ treeNodes, selectedTaskId, onSelectTask }) => {
  const groups = useMemo(() => extractPhaseItemTaskGroups(treeNodes), [treeNodes])

  const allPhaseKeys = useMemo(() => groups.map((g) => g.phaseKey), [groups])
  const allItemKeys = useMemo(
    () => groups.flatMap((g) => g.items.map((it) => it.itemKey)),
    [groups],
  )

  const [expandedPhases, setExpandedPhases] = useState(() => new Set())
  const [expandedItems, setExpandedItems] = useState(() => new Set())
  const [initialized, setInitialized] = useState(false)

  useEffect(() => {
    if (!groups.length || initialized) return
    const { phaseKey, itemKey } = findKeysForTask(groups, selectedTaskId)
    const nextPhases = new Set()
    const nextItems = new Set()
    if (phaseKey) {
      nextPhases.add(phaseKey)
      if (itemKey) nextItems.add(itemKey)
      else {
        const phase = groups.find((g) => g.phaseKey === phaseKey)
        phase?.items.forEach((it) => nextItems.add(it.itemKey))
      }
    } else {
      const first = groups[0]
      if (first) {
        nextPhases.add(first.phaseKey)
        first.items.forEach((it) => nextItems.add(it.itemKey))
      }
    }
    setExpandedPhases(nextPhases)
    setExpandedItems(nextItems)
    setInitialized(true)
  }, [groups, selectedTaskId, initialized])

  useEffect(() => {
    if (!initialized || selectedTaskId == null) return
    const { phaseKey, itemKey } = findKeysForTask(groups, selectedTaskId)
    if (!phaseKey) return
    setExpandedPhases((prev) => {
      if (prev.has(phaseKey)) return prev
      const next = new Set(prev)
      next.add(phaseKey)
      return next
    })
    if (itemKey) {
      setExpandedItems((prev) => {
        if (prev.has(itemKey)) return prev
        const next = new Set(prev)
        next.add(itemKey)
        return next
      })
    }
  }, [selectedTaskId, groups, initialized])

  const togglePhase = useCallback((phaseKey) => {
    setExpandedPhases((prev) => {
      const next = new Set(prev)
      if (next.has(phaseKey)) next.delete(phaseKey)
      else next.add(phaseKey)
      return next
    })
  }, [])

  const toggleItem = useCallback((itemKey) => {
    setExpandedItems((prev) => {
      const next = new Set(prev)
      if (next.has(itemKey)) next.delete(itemKey)
      else next.add(itemKey)
      return next
    })
  }, [])

  const expandAll = useCallback(() => {
    setExpandedPhases(new Set(allPhaseKeys))
    setExpandedItems(new Set(allItemKeys))
  }, [allPhaseKeys, allItemKeys])

  const collapseAll = useCallback(() => {
    setExpandedPhases(new Set())
    setExpandedItems(new Set())
  }, [])

  if (!groups.length) {
    return <Empty description="Chưa có công việc nào" style={{ padding: 32 }} />
  }

  return (
    <div className="staffing-mobile-picker">
      <div className="staffing-mobile-picker-toolbar">
        <span className="staffing-mobile-picker-hint">Chọn công việc để phân công</span>
        <Space size={4}>
          <Button size="small" type="text" icon={<ExpandAltOutlined />} onClick={expandAll}>
            Mở
          </Button>
          <Button size="small" type="text" icon={<ShrinkOutlined />} onClick={collapseAll}>
            Gọn
          </Button>
        </Space>
      </div>

      {groups.map((phase) => {
        const phaseOpen = expandedPhases.has(phase.phaseKey)
        return (
          <div
            key={phase.phaseKey}
            className={`staffing-mobile-phase-group${phaseOpen ? ' is-open' : ''}`}
          >
            <button
              type="button"
              className="staffing-mobile-phase-header"
              onClick={() => togglePhase(phase.phaseKey)}
              aria-expanded={phaseOpen}
            >
              <span className="staffing-mobile-chevron" aria-hidden>
                {phaseOpen ? <DownOutlined /> : <RightOutlined />}
              </span>
              <div className="staffing-mobile-header-main">
                <div className="staffing-mobile-header-title-row">
                  <span className="staffing-mobile-badge staffing-mobile-badge-phase">GD</span>
                  <span className="staffing-mobile-phase-name">{phase.phaseName}</span>
                </div>
                <div className="staffing-mobile-header-sub">
                  {phase.itemCount} hạng mục · {phase.taskCount} công việc
                </div>
              </div>
              <span className="staffing-mobile-phase-pct">{phase.phaseProgress}%</span>
            </button>

            {phaseOpen && (
              <div className="staffing-mobile-phase-body">
                {phase.items.map((item) => {
                  const itemOpen = expandedItems.has(item.itemKey)
                  return (
                    <div
                      key={item.itemKey}
                      className={`staffing-mobile-item-block${item.isVirtual ? ' is-virtual' : ''}${itemOpen ? ' is-open' : ''}`}
                    >
                      <button
                        type="button"
                        className="staffing-mobile-item-header"
                        onClick={() => toggleItem(item.itemKey)}
                        aria-expanded={itemOpen}
                      >
                        <span className="staffing-mobile-chevron" aria-hidden>
                          {itemOpen ? <DownOutlined /> : <RightOutlined />}
                        </span>
                        <div className="staffing-mobile-header-main">
                          <div className="staffing-mobile-header-title-row">
                            <span className="staffing-mobile-badge staffing-mobile-badge-item">
                              HM
                            </span>
                            <span className="staffing-mobile-item-name">{item.itemName}</span>
                          </div>
                          <div className="staffing-mobile-header-sub">
                            {item.tasks.length} công việc
                          </div>
                        </div>
                        {!item.isVirtual && (
                          <span className="staffing-mobile-item-pct">{item.itemProgress}%</span>
                        )}
                      </button>

                      {itemOpen && (
                        <div className="staffing-mobile-task-list">
                          {item.tasks.map((task) => (
                            <TaskRow
                              key={task.key}
                              task={task}
                              selectedTaskId={selectedTaskId}
                              onSelectTask={onSelectTask}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export default MobileStaffingTaskPicker
