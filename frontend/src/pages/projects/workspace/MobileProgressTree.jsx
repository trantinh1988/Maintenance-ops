import { describeUpdate } from './taskUpdates'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { useDrillDownBack } from './useDrillDownBack'
import {
  Button,
  Dropdown,
  Empty,
  Modal,
  Progress,
  Tag,
  Tooltip,
} from 'antd'
import {
  ArrowLeftOutlined,
  MoreOutlined,
  PlusOutlined,
  RightOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { getNodeNoteTooltip, NODE_TYPES } from './buildWbsTree'
import {
  formatCriticalPathSimple,
  formatScheduleCompareTooltip,
  formatScheduleVarianceSimple,
} from './wbsScheduleMetrics'
import {
  TASK_STATUS_OPTIONS,
  getOptionColor,
  getOptionLabel,
} from '../constants'

const fmt = (v) => (v ? dayjs(v).format('DD/MM') : '—')

const pctTone = (pct) => {
  if (pct >= 100) return 'var(--c-tx-059669)'
  if (pct >= 50) return '#1677ff'
  if (pct > 0) return 'var(--c-tx-d97706)'
  return '#94a3b8'
}

const countTasks = (node) => {
  let n = 0
  const walk = (list = []) => {
    list.forEach((c) => {
      if (c.nodeType === NODE_TYPES.TASK || c.nodeType === NODE_TYPES.SUBTASK) n += 1
      walk(c.children || [])
    })
  }
  walk(node.children || [])
  return n
}

/** Giai đoạn → Hạng mục → Công việc (giữ cả HM trống). */
export const extractGroups = (nodes = []) => {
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
        if (child.nodeType === NODE_TYPES.ITEM || child.nodeType === NODE_TYPES.VIRTUAL) {
          const tasks = []
          const collect = (list) => {
            list.forEach((t) => {
              if (t.nodeType === NODE_TYPES.TASK || t.nodeType === NODE_TYPES.SUBTASK) {
                tasks.push(t)
                collect(t.children || [])
              }
            })
          }
          collect(child.children || [])
          items.push({
            itemNode: child,
            itemKey: child.key,
            itemName: child.name,
            itemProgress: child.progressPercent || 0,
            isVirtual: child.nodeType === NODE_TYPES.VIRTUAL,
            tasks,
          })
        } else if (child.nodeType === NODE_TYPES.TASK || child.nodeType === NODE_TYPES.SUBTASK) {
          orphanTasks.push(child)
        }
      })

      if (orphanTasks.length) {
        items.push({
          itemNode: null,
          itemKey: `${node.key}__orphan`,
          itemName: 'Không thuộc hạng mục',
          itemProgress: 0,
          isVirtual: true,
          tasks: orphanTasks,
        })
      }

      groups.push({
        phaseNode: node,
        phaseKey: node.key,
        phaseName: node.name,
        phaseProgress: node.progressPercent || 0,
        itemCount: items.length,
        taskCount: countTasks(node),
        items,
      })
    })
  }

  walk(nodes)
  return groups
}

const ProgressBadge = ({ percent, size = 44, onClick, disabled }) => {
  const pct = percent ?? 0
  const color = pctTone(pct)
  return (
    <button
      type="button"
      className="mpm-progress-badge"
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onClick?.(e)
      }}
      aria-label={`Cập nhật tiến độ ${pct}%`}
    >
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
    </button>
  )
}

const MoreMenu = ({ items }) => {
  if (!items?.length) return null
  return (
    <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
      <Button
        type="text"
        size="small"
        className="mpm-icon-btn"
        icon={<MoreOutlined />}
        onClick={(e) => e.stopPropagation()}
        aria-label="Thêm thao tác"
      />
    </Dropdown>
  )
}

const LevelCard = ({
  tone = 'phase',
  title,
  subtitle,
  percent,
  badges,
  onOpen,
  menuItems,
  trailing,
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
              <span key={b.key} className={`mpm-chip${b.danger ? ' is-danger' : ''}`} style={b.style}>
                {b.label}
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="mpm-level-card__side" onClick={(e) => e.stopPropagation()}>
        {trailing ?? (percent != null && <ProgressBadge percent={percent} size={40} disabled />)}
        <MoreMenu items={menuItems} />
        <RightOutlined className="mpm-chevron" />
      </div>
    </div>
  </div>
)

const TaskCard = ({
  task,
  canEditNode,
  onEditNode,
  onAddChild,
  onDeleteNode,
  onOpenProgress,
  showAdvancedMetrics = false,
  updateMarks = null,
}) => {
  const canEdit = canEditNode?.(task)
  const fresh = updateMarks?.freshIds?.has(Number(task.entityId))
    ? updateMarks.updates?.[String(task.entityId)]
    : null
  const variance = formatScheduleVarianceSimple(task.variancePercent)
  const critical = formatCriticalPathSimple(task)
  const noteTip = getNodeNoteTooltip(task)
  const showProgress = canEdit && (task.nodeType === NODE_TYPES.TASK || task.nodeType === NODE_TYPES.SUBTASK)
  const showAddSubtask = showAdvancedMetrics && canEdit && task.nodeType === NODE_TYPES.TASK
  const overdue = (task.remainingDays || 0) < 0 && (task.progressPercent || 0) < 100

  const menuItems = []
  if (canEdit) {
    menuItems.push({ key: 'edit', label: 'Sửa thông tin', onClick: () => onEditNode?.(task) })
  }
  if (showAddSubtask) {
    menuItems.push({
      key: 'add-subtask',
      label: 'Thêm công việc con',
      onClick: () => onAddChild?.(task),
    })
  }
  if (showProgress) {
    menuItems.push({
      key: 'progress',
      label: 'Cập nhật tiến độ',
      onClick: () => onOpenProgress?.(task),
    })
  }
  if (canEdit) {
    menuItems.push({
      key: 'delete',
      label: 'Xóa',
      danger: true,
      onClick: () => {
        Modal.confirm({
          title: 'Xóa công việc này?',
          okText: 'Xóa',
          okType: 'danger',
          cancelText: 'Hủy',
          onOk: () => onDeleteNode?.(task),
        })
      },
    })
  }

  return (
    <div className={`mpm-task-card${overdue ? ' is-overdue' : ''}${fresh ? ' is-fresh' : ''}`}>
      <div className="mpm-task-card__main">
        <div className="mpm-task-card__top">
          <div className="mpm-task-card__name">
            {noteTip ? (
              <Tooltip title={<div style={{ whiteSpace: 'pre-wrap', maxWidth: 280 }}>{noteTip}</div>}>
                <span>{task.name}</span>
              </Tooltip>
            ) : (
              task.name
            )}
          </div>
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
          {overdue && <span className="mpm-overdue-text">Quá hạn</span>}
        </div>
        {fresh && (
          <div className="mpm-task-card__fresh">
            <span className="wbs-fresh-dot" aria-hidden />
            <span>{describeUpdate(fresh)}</span>
          </div>
        )}

        {showAdvancedMetrics && (
          <div className="mpm-task-card__metrics">
            <Tooltip title={formatScheduleCompareTooltip(task)}>
              <span style={{ color: variance.color, fontWeight: 700 }}>{variance.label}</span>
            </Tooltip>
            {critical.key !== 'empty' && (
              <span
                className={`mpm-chip${critical.key === 'critical' ? ' is-danger' : ''}`}
                style={{ color: critical.color }}
              >
                {critical.key === 'critical' ? 'Găng' : critical.label}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="mpm-task-card__actions">
        <ProgressBadge
          percent={task.progressPercent || 0}
          size={52}
          disabled={!showProgress}
          onClick={showProgress ? () => onOpenProgress?.(task) : undefined}
        />
        <MoreMenu items={menuItems} />
      </div>
    </div>
  )
}

/**
 * Bảng tiến độ mobile — điều hướng 1 cấp một lần (GĐ → HM → CV).
 */
const MobileProgressTree = forwardRef(({
  nodes,
  canEditNode,
  onEditNode,
  onAddChild,
  onDeleteNode,
  onOpenProgress,
  onNavChange,
  showAdvancedMetrics = false,
  updateMarks = null,
}, ref) => {
  const groups = useMemo(() => extractGroups(nodes), [nodes])
  const [phaseKey, setPhaseKey] = useState(null)
  const [itemKey, setItemKey] = useState(null)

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

  useEffect(() => {
    onNavChange?.({
      level,
      phaseNode: activePhase?.phaseNode || null,
      itemNode: activeItem?.itemNode || null,
      phaseName: activePhase?.phaseName || null,
      itemName: activeItem?.itemName || null,
    })
  }, [level, activePhase, activeItem, onNavChange])

  useImperativeHandle(ref, () => ({
    expandAll: () => {},
    collapseAll: () => {
      setPhaseKey(null)
      setItemKey(null)
    },
    goRoot: () => {
      setPhaseKey(null)
      setItemKey(null)
    },
    getNav: () => ({
      level,
      phaseNode: activePhase?.phaseNode || null,
      itemNode: activeItem?.itemNode || null,
    }),
  }), [level, activePhase, activeItem])

  if (!groups.length) {
    return (
      <Empty description="Không có dữ liệu phù hợp" className="mpm-empty">
        <div style={{ color: 'var(--app-text-secondary)', fontSize: 12, marginBottom: 8 }}>
          Thử bỏ bộ lọc hoặc thêm giai đoạn mới
        </div>
      </Empty>
    )
  }

  const buildNodeMenu = (node, { addTitle, deleteTitle } = {}) => {
    if (!node || !canEditNode?.(node)) return []
    const items = [
      { key: 'edit', label: 'Sửa', onClick: () => onEditNode?.(node) },
    ]
    if (onAddChild) {
      items.push({ key: 'add', label: addTitle || 'Thêm', onClick: () => onAddChild(node) })
    }
    items.push({
      key: 'delete',
      label: 'Xóa',
      danger: true,
      onClick: () => {
        Modal.confirm({
          title: deleteTitle || 'Xóa mục này?',
          okText: 'Xóa',
          okType: 'danger',
          cancelText: 'Hủy',
          onOk: () => onDeleteNode?.(node),
        })
      },
    })
    return items
  }

  return (
    <div className="mpm-tree" {...backHandlers}>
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
          {groups.map((phase) => {
            const variance = formatScheduleVarianceSimple(phase.phaseNode?.variancePercent)
            const badges = [
              { key: 'hm', label: `${phase.itemCount} hạng mục` },
              { key: 'cv', label: `${phase.taskCount} công việc` },
            ]
            if (showAdvancedMetrics && variance.key !== 'empty') {
              badges.push({
                key: 'var',
                label: variance.label,
                style: { color: variance.color, fontWeight: 700 },
              })
            }
            return (
              <LevelCard
                key={phase.phaseKey}
                tone="phase"
                title={phase.phaseName}
                subtitle={`Tiến độ giai đoạn ${phase.phaseProgress}%`}
                percent={phase.phaseProgress}
                badges={badges}
                onOpen={() => {
                  setPhaseKey(phase.phaseKey)
                  setItemKey(null)
                }}
                menuItems={buildNodeMenu(phase.phaseNode, {
                  addTitle: 'Thêm hạng mục',
                  deleteTitle: 'Xóa giai đoạn này?',
                })}
              />
            )
          })}
        </div>
      )}

      {level === 'items' && activePhase && (
        <div className="mpm-list">
          {activePhase.items.length === 0 ? (
            <Empty
              description="Chưa có hạng mục"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              className="mpm-empty"
            >
              {canEditNode?.(activePhase.phaseNode) && (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => onAddChild?.(activePhase.phaseNode)}
                >
                  Thêm hạng mục
                </Button>
              )}
            </Empty>
          ) : (
            activePhase.items.map((item) => (
              <LevelCard
                key={item.itemKey}
                tone={item.isVirtual ? 'virtual' : 'item'}
                title={item.itemName}
                subtitle={`${item.tasks.length} công việc`}
                percent={item.isVirtual ? null : item.itemProgress}
                badges={item.isVirtual ? [{ key: 'v', label: 'Không thuộc hạng mục' }] : []}
                onOpen={() => setItemKey(item.itemKey)}
                menuItems={
                  item.itemNode
                    ? buildNodeMenu(item.itemNode, {
                        addTitle: 'Thêm công việc',
                        deleteTitle: 'Xóa hạng mục này?',
                      })
                    : []
                }
              />
            ))
          )}
        </div>
      )}

      {level === 'tasks' && activeItem && (
        <div className="mpm-list mpm-list--tasks">
          {activeItem.tasks.length === 0 ? (
            <Empty
              description="Chưa có công việc"
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              className="mpm-empty"
            >
              {activeItem.itemNode && canEditNode?.(activeItem.itemNode) && (
                <Button
                  type="primary"
                  icon={<PlusOutlined />}
                  onClick={() => onAddChild?.(activeItem.itemNode)}
                >
                  Thêm công việc
                </Button>
              )}
            </Empty>
          ) : (
            activeItem.tasks.map((task) => (
              <TaskCard
                key={task.key}
                task={task}
                canEditNode={canEditNode}
                onEditNode={onEditNode}
                onAddChild={onAddChild}
                onDeleteNode={onDeleteNode}
                onOpenProgress={onOpenProgress}
                showAdvancedMetrics={showAdvancedMetrics}
                updateMarks={updateMarks}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
})

MobileProgressTree.displayName = 'MobileProgressTree'

export default MobileProgressTree
