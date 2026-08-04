import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
    <div
      className={`staffing-m-task${isSelected ? ' is-selected' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => onSelectTask(task.entityId, task.key)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelectTask(task.entityId, task.key)
        }
      }}
    >
      <div className="staffing-m-task-rail" aria-hidden />
      <div className="staffing-m-task-body">
        <div className="staffing-m-task-level">Công việc</div>
        <div className="staffing-m-task-top">
          <span className="staffing-m-task-name">{task.name}</span>
          <Tag
            color={getOptionColor(TASK_STATUS_OPTIONS, task.status)}
            style={{ margin: 0, fontSize: 10, borderRadius: 999, padding: '0 5px', flexShrink: 0 }}
          >
            {getOptionLabel(TASK_STATUS_OPTIONS, task.status)}
          </Tag>
        </div>
        <div className="staffing-m-task-meta">
          <span>{fmt(task.startDate)} → {fmt(task.finishDate)}</span>
          {assigneeCount > 0 && (
            <span className="staffing-m-task-ns">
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
    </div>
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
  const lastAutoExpandTaskId = useRef(null)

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
    lastAutoExpandTaskId.current = selectedTaskId ?? null
    setInitialized(true)
  }, [groups, selectedTaskId, initialized])

  useEffect(() => {
    if (!initialized || selectedTaskId == null) return
    if (lastAutoExpandTaskId.current === selectedTaskId) return
    lastAutoExpandTaskId.current = selectedTaskId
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

  const togglePhase = useCallback((phaseKey, event) => {
    event?.preventDefault?.()
    event?.stopPropagation?.()
    setExpandedPhases((prev) => {
      const next = new Set(prev)
      if (next.has(phaseKey)) next.delete(phaseKey)
      else next.add(phaseKey)
      return next
    })
  }, [])

  const toggleItem = useCallback((itemKey, event) => {
    event?.preventDefault?.()
    event?.stopPropagation?.()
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
    <div className="staffing-m-picker">
      <div className="staffing-m-toolbar">
        <div className="staffing-m-legend" aria-hidden>
          <span className="staffing-m-legend-gd">① Giai đoạn</span>
          <span className="staffing-m-legend-sep">→</span>
          <span className="staffing-m-legend-hm">② Hạng mục</span>
          <span className="staffing-m-legend-sep">→</span>
          <span className="staffing-m-legend-cv">③ Công việc</span>
        </div>
        <Space size={4} wrap>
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
            className={`staffing-m-phase${phaseOpen ? ' is-open' : ''}`}
          >
            <div
              className="staffing-m-phase-hd"
              role="button"
              tabIndex={0}
              aria-expanded={phaseOpen}
              onClick={(e) => togglePhase(phase.phaseKey, e)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  togglePhase(phase.phaseKey, e)
                }
              }}
            >
              <span className="staffing-m-chevron">
                {phaseOpen ? <DownOutlined /> : <RightOutlined />}
              </span>
              <div className="staffing-m-hd-main">
                <div className="staffing-m-level-tag staffing-m-level-gd">Giai đoạn</div>
                <div className="staffing-m-title">{phase.phaseName}</div>
                <div className="staffing-m-sub">
                  {phase.itemCount} hạng mục · {phase.taskCount} công việc
                </div>
              </div>
              <span className="staffing-m-pct staffing-m-pct-gd">{phase.phaseProgress}%</span>
            </div>

            {phaseOpen && (
              <div className="staffing-m-phase-body">
                {phase.items.map((item) => {
                  const itemOpen = expandedItems.has(item.itemKey)
                  return (
                    <div
                      key={item.itemKey}
                      className={`staffing-m-item${item.isVirtual ? ' is-virtual' : ''}${itemOpen ? ' is-open' : ''}`}
                    >
                      <div
                        className="staffing-m-item-hd"
                        role="button"
                        tabIndex={0}
                        aria-expanded={itemOpen}
                        onClick={(e) => toggleItem(item.itemKey, e)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            toggleItem(item.itemKey, e)
                          }
                        }}
                      >
                        <span className="staffing-m-chevron">
                          {itemOpen ? <DownOutlined /> : <RightOutlined />}
                        </span>
                        <div className="staffing-m-hd-main">
                          <div className="staffing-m-level-tag staffing-m-level-hm">Hạng mục</div>
                          <div className="staffing-m-title">{item.itemName}</div>
                          <div className="staffing-m-sub">{item.tasks.length} công việc</div>
                        </div>
                        {!item.isVirtual && (
                          <span className="staffing-m-pct staffing-m-pct-hm">{item.itemProgress}%</span>
                        )}
                      </div>

                      {itemOpen && (
                        <div className="staffing-m-task-list">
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
