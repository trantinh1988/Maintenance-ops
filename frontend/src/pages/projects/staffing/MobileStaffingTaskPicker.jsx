import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Empty, Input, Progress, Segmented, Tag } from 'antd'
import {
  ArrowLeftOutlined,
  RightOutlined,
  SearchOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { NODE_TYPES } from '../workspace/buildWbsTree'
import { TASK_STATUS_OPTIONS, getOptionColor, getOptionLabel } from '../constants'
import { useDrillDownBack } from '../workspace/useDrillDownBack'

const fmt = (v) => (v ? dayjs(v).format('DD/MM') : '—')

const pctColor = (pct) => {
  if (pct >= 70) return 'var(--c-tx-52c41a)'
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
          itemCount: items.length,
          taskCount: items.reduce((s, it) => s + it.tasks.length, 0),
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

const assigneeCountOf = (task) => (
  task.raw?.assignments?.length ||
  (task.assignees ? task.assignees.split(',').filter((s) => s.trim()).length : 0)
)

const ProgressBadge = ({ percent, size = 40 }) => {
  const pct = percent ?? 0
  const color = pctColor(pct)
  return (
    <div className="mpm-progress-badge" aria-hidden>
      <Progress
        type="circle"
        percent={pct}
        size={size}
        strokeColor={color}
        trailColor="var(--c-bg-e2e8f0)"
        format={() => (
          <span style={{ fontSize: size > 40 ? 12 : 11, fontWeight: 800, color }}>
            {pct}%
          </span>
        )}
      />
    </div>
  )
}

const LevelCard = ({
  tone = 'phase',
  title,
  subtitle,
  percent,
  badges,
  onOpen,
}) => (
  <div
    role="button"
    tabIndex={0}
    className={`mpm-level-card mpm-level-card--${tone}`}
    onClick={onOpen}
    onKeyDown={(e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        onOpen?.()
      }
    }}
  >
    <div className="mpm-level-card__body">
      <div className="mpm-level-card__text">
        <div className="mpm-level-card__title">{title}</div>
        {subtitle && <div className="mpm-level-card__sub">{subtitle}</div>}
        {badges?.length > 0 && (
          <div className="mpm-level-card__badges">
            {badges.map((b) => (
              <span key={b.key} className="mpm-chip">{b.label}</span>
            ))}
          </div>
        )}
      </div>
      <div className="mpm-level-card__side">
        {percent != null && <ProgressBadge percent={percent} size={40} />}
        <RightOutlined className="mpm-chevron" />
      </div>
    </div>
  </div>
)

const TaskCard = ({ task, selectedTaskId, onSelectTask }) => {
  const isSelected = selectedTaskId === task.entityId
  const assigneeCount = assigneeCountOf(task)
  const pct = task.progressPercent || 0

  return (
    <div
      role="button"
      tabIndex={0}
      className={`mpm-task-card staffing-drill-task${isSelected ? ' is-selected' : ''}`}
      onClick={() => onSelectTask(task.entityId, task.key)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelectTask(task.entityId, task.key)
        }
      }}
    >
      <div className="mpm-task-card__main">
        <div className="mpm-task-card__top">
          <div className="mpm-task-card__name">{task.name}</div>
          <Tag
            color={getOptionColor(TASK_STATUS_OPTIONS, task.status)}
            className="mpm-status-tag"
          >
            {getOptionLabel(TASK_STATUS_OPTIONS, task.status)}
          </Tag>
        </div>
        <div className="mpm-task-card__meta">
          <span>
            {fmt(task.startDate)} → {fmt(task.finishDate)}
          </span>
          {assigneeCount > 0 && (
            <span style={{ color: 'var(--c-tx-0891b2)', fontWeight: 700 }}>
              <TeamOutlined /> {assigneeCount} NS
            </span>
          )}
        </div>
        <div className="staffing-drill-task__cta">Chạm để phân công nhân sự</div>
      </div>
      <div className="mpm-task-card__actions">
        <ProgressBadge percent={pct} size={52} />
        <RightOutlined className="mpm-chevron" />
      </div>
    </div>
  )
}

/**
 * Phân công mobile — drill-down 1 cấp một lần (GĐ → HM → CV), đồng bộ Bảng tiến độ.
 * `focusTaskId`: nhảy tới đúng HM chứa công việc (từ Bảng tiến độ / deep-link).
 */
const normalizeText = (value) => (value || '').toString().toLowerCase().trim()

const filterGroups = (groups, query, unstaffedOnly) => {
  const needle = normalizeText(query)
  if (!needle && !unstaffedOnly) return groups

  return groups
    .map((phase) => {
      const items = phase.items
        .map((item) => {
          const tasks = item.tasks.filter((task) => {
            const textOk =
              !needle ||
              normalizeText(phase.phaseName).includes(needle) ||
              normalizeText(item.itemName).includes(needle) ||
              normalizeText(task.name).includes(needle)
            const staffOk = !unstaffedOnly || assigneeCountOf(task) === 0
            return textOk && staffOk
          })
          return tasks.length ? { ...item, tasks } : null
        })
        .filter(Boolean)

      if (!items.length) return null
      return {
        ...phase,
        items,
        itemCount: items.length,
        taskCount: items.reduce((s, it) => s + it.tasks.length, 0),
      }
    })
    .filter(Boolean)
}

const MobileStaffingTaskPicker = ({
  treeNodes,
  selectedTaskId,
  focusTaskId = null,
  onSelectTask,
  onFocusHandled,
}) => {
  const allGroups = useMemo(() => extractPhaseItemTaskGroups(treeNodes), [treeNodes])
  const [phaseKey, setPhaseKey] = useState(null)
  const [itemKey, setItemKey] = useState(null)
  const [searchValue, setSearchValue] = useState('')
  const [scope, setScope] = useState('all')

  const groups = useMemo(
    () => filterGroups(allGroups, searchValue, scope === 'unstaffed'),
    [allGroups, searchValue, scope],
  )

  const activePhase = useMemo(
    () => groups.find((g) => g.phaseKey === phaseKey) || null,
    [groups, phaseKey],
  )
  const activeItem = useMemo(
    () => activePhase?.items.find((it) => it.itemKey === itemKey) || null,
    [activePhase, itemKey],
  )

  const level = activeItem ? 'tasks' : activePhase ? 'items' : 'phases'

  const handleBack = useCallback(() => {
    if (itemKey) setItemKey(null)
    else setPhaseKey(null)
  }, [itemKey])

  const backHandlers = useDrillDownBack({
    enabled: true,
    canGoBack: level !== 'phases',
    onBack: handleBack,
  })

  useEffect(() => {
    if (!allGroups.length || focusTaskId == null) return
    const { phaseKey: pKey, itemKey: iKey } = findKeysForTask(allGroups, focusTaskId)
    if (pKey) {
      setPhaseKey(pKey)
      if (iKey) setItemKey(iKey)
    }
    onFocusHandled?.()
  }, [allGroups, focusTaskId, onFocusHandled])

  useEffect(() => {
    if (phaseKey && !groups.some((g) => g.phaseKey === phaseKey)) {
      setPhaseKey(null)
      setItemKey(null)
    }
  }, [groups, phaseKey])

  useEffect(() => {
    if (itemKey && activePhase && !activePhase.items.some((it) => it.itemKey === itemKey)) {
      setItemKey(null)
    }
  }, [activePhase, itemKey])

  if (!allGroups.length) {
    return (
      <Empty description="Chưa có công việc nào" className="mpm-empty">
        <div style={{ color: 'var(--app-text-secondary)', fontSize: 12 }}>
          Thêm công việc trên tab Bảng tiến độ trước
        </div>
      </Empty>
    )
  }

  return (
    <div className="mpm-tree staffing-drill-tree" {...backHandlers}>
      <div className="staffing-drill-filters">
        <Input
          allowClear
          value={searchValue}
          onChange={(e) => setSearchValue(e.target.value)}
          placeholder="Tìm giai đoạn, hạng mục, công việc..."
          prefix={<SearchOutlined />}
        />
        <Segmented
          block
          value={scope}
          onChange={setScope}
          options={[
            { label: 'Tất cả', value: 'all' },
            { label: 'Chưa có NS', value: 'unstaffed' },
          ]}
        />
      </div>

      {level !== 'phases' && (
        <div className="mpm-breadcrumb">
          <Button
            type="text"
            size="small"
            icon={<ArrowLeftOutlined />}
            className="mpm-back-btn"
            onClick={handleBack}
          >
            Quay lại
          </Button>
          <div className="mpm-breadcrumb__path">
            <button
              type="button"
              className="mpm-crumb"
              onClick={() => {
                setPhaseKey(null)
                setItemKey(null)
              }}
            >
              Giai đoạn
            </button>
            {activePhase && (
              <>
                <span className="mpm-crumb-sep">/</span>
                <button
                  type="button"
                  className={`mpm-crumb${level === 'items' ? ' is-current' : ''}`}
                  onClick={() => setItemKey(null)}
                >
                  {activePhase.phaseName}
                </button>
              </>
            )}
            {activeItem && (
              <>
                <span className="mpm-crumb-sep">/</span>
                <span className="mpm-crumb is-current">{activeItem.itemName}</span>
              </>
            )}
          </div>
        </div>
      )}

      {level === 'phases' && (
        <div className="mpm-list">
          {!groups.length ? (
            <Empty description="Không có kết quả phù hợp" image={Empty.PRESENTED_IMAGE_SIMPLE} />
          ) : (
            groups.map((phase) => (
              <LevelCard
                key={phase.phaseKey}
                tone="phase"
                title={phase.phaseName}
                subtitle={`Tiến độ giai đoạn ${phase.phaseProgress}%`}
                percent={phase.phaseProgress}
                badges={[
                  { key: 'hm', label: `${phase.itemCount} hạng mục` },
                  { key: 'cv', label: `${phase.taskCount} công việc` },
                ]}
                onOpen={() => {
                  setPhaseKey(phase.phaseKey)
                  setItemKey(null)
                }}
              />
            ))
          )}
        </div>
      )}

      {level === 'items' && activePhase && (
        <div className="mpm-list">
          {activePhase.items.map((item) => (
            <LevelCard
              key={item.itemKey}
              tone={item.isVirtual ? 'virtual' : 'item'}
              title={item.itemName}
              subtitle={`${item.tasks.length} công việc`}
              percent={item.isVirtual ? null : item.itemProgress}
              badges={item.isVirtual ? [{ key: 'v', label: 'Không thuộc hạng mục' }] : []}
              onOpen={() => setItemKey(item.itemKey)}
            />
          ))}
        </div>
      )}

      {level === 'tasks' && activeItem && (
        <div className="mpm-list mpm-list--tasks">
          {activeItem.tasks.map((task) => (
            <TaskCard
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
}

export default MobileStaffingTaskPicker
