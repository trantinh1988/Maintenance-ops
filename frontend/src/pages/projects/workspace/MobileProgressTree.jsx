import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react'
import { Button, Collapse, Dropdown, Empty, Modal, Progress, Space, Tag, Tooltip } from 'antd'
import {
  CaretRightOutlined,
  ExpandAltOutlined,
  MoreOutlined,
  PercentageOutlined,
  PlusOutlined,
  ShrinkOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { getNodeNoteTooltip, NODE_TYPES } from './buildWbsTree'
import {
  formatCriticalPathSimple,
  formatScheduleCompareTooltip,
  formatScheduleVarianceSimple,
} from './wbsScheduleMetrics'
import {
  ITEM_STATUS_OPTIONS,
  TASK_STATUS_OPTIONS,
  getOptionColor,
  getOptionLabel,
} from '../constants'

const fmt = (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '—')

const levelPill = (label, bg) => (
  <span
    style={{
      display: 'inline-block',
      background: bg,
      color: '#fff',
      fontSize: 10,
      fontWeight: 800,
      letterSpacing: 0.03,
      padding: '2px 8px',
      borderRadius: 999,
      lineHeight: '16px',
      marginBottom: 4,
    }}
  >
    {label}
  </span>
)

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
const extractGroups = (nodes = []) => {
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
          const tasks = (child.children || []).filter(
            (c) => c.nodeType === NODE_TYPES.TASK || c.nodeType === NODE_TYPES.SUBTASK,
          )
          // include nested subtasks under tasks
          const flatTasks = []
          const collect = (list) => {
            list.forEach((t) => {
              if (t.nodeType === NODE_TYPES.TASK || t.nodeType === NODE_TYPES.SUBTASK) {
                flatTasks.push(t)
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
            tasks: flatTasks.length ? flatTasks : tasks,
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

const TaskCard = ({
  task,
  canEditNode,
  onEditNode,
  onAddChild,
  onDeleteNode,
  onOpenProgress,
  onSelectNode,
  showAdvancedMetrics = false,
}) => {
  const canEdit = canEditNode?.(task)
  const statusOptions =
    task.nodeType === NODE_TYPES.PHASE || task.nodeType === NODE_TYPES.ITEM
      ? ITEM_STATUS_OPTIONS
      : TASK_STATUS_OPTIONS
  const variance = formatScheduleVarianceSimple(task.variancePercent)
  const critical = formatCriticalPathSimple(task)
  const noteTip = getNodeNoteTooltip(task)
  const showProgress = canEdit && (task.nodeType === NODE_TYPES.TASK || task.nodeType === NODE_TYPES.SUBTASK)
  const showAddSubtask = showAdvancedMetrics && canEdit && task.nodeType === NODE_TYPES.TASK

  const menuItems = []
  if (canEdit) {
    menuItems.push({ key: 'edit', label: 'Sửa', onClick: () => onEditNode?.(task) })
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
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelectNode?.(task)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelectNode?.(task)
        }
      }}
      style={{
        display: 'flex',
        marginLeft: 16,
        marginBottom: 8,
        borderRadius: 12,
        border: '1.5px solid #86efac',
        background: '#f0fdf4',
        overflow: 'hidden',
        cursor: 'pointer',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <div style={{ width: 6, flexShrink: 0, background: '#10b981' }} />
      <div style={{ flex: 1, minWidth: 0, padding: '8px 10px 10px' }}>
        {levelPill(task.nodeType === NODE_TYPES.SUBTASK ? 'Công việc con' : 'Công việc', '#059669')}
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 4 }}>
          <span style={{ flex: 1, fontWeight: 700, fontSize: 13, color: '#0f1c38', lineHeight: 1.35 }}>
            {noteTip ? (
              <Tooltip title={<div style={{ whiteSpace: 'pre-wrap', maxWidth: 280 }}>{noteTip}</div>}>
                <span>{task.name}</span>
              </Tooltip>
            ) : (
              task.name
            )}
          </span>
          <Tag
            color={getOptionColor(statusOptions, task.status)}
            style={{ margin: 0, fontSize: 10, borderRadius: 999, padding: '0 5px', flexShrink: 0 }}
          >
            {getOptionLabel(statusOptions, task.status)}
          </Tag>
        </div>

        <div style={{ fontSize: 11, color: '#64748b', marginBottom: 6 }}>
          {fmt(task.startDate)} → {fmt(task.finishDate)}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 8px', marginBottom: 6, fontSize: 11 }}>
          <span>
            Đã xong <strong>{task.progressPercent ?? 0}%</strong>
          </span>
          <Tooltip title={formatScheduleCompareTooltip(task)}>
            <span style={{ color: variance.color, fontWeight: 700 }}>{variance.label}</span>
          </Tooltip>
          {critical.key !== 'empty' && (
            <span
              style={{
                color: critical.color,
                fontWeight: 700,
                background: critical.key === 'critical' ? '#fee2e2' : '#f1f5f9',
                borderRadius: 999,
                padding: '0 6px',
              }}
            >
              {critical.key === 'critical' ? 'Găng' : critical.label}
            </span>
          )}
        </div>

        <Progress
          percent={task.progressPercent || 0}
          size="small"
          showInfo={false}
          style={{ marginBottom: 6 }}
        />

        <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
          {showProgress && (
            <Button
              type="text"
              size="small"
              icon={<PercentageOutlined />}
              title="Cập nhật tiến độ"
              onClick={() => onOpenProgress?.(task)}
            />
          )}
          {menuItems.length > 0 && (
            <Dropdown menu={{ items: menuItems }} trigger={['click']} placement="bottomRight">
              <Button type="text" size="small" icon={<MoreOutlined />} title="Thêm thao tác" />
            </Dropdown>
          )}
        </div>
      </div>
    </div>
  )
}

const HeaderActions = ({ node, canEdit, onEdit, onAdd, onDelete, addTitle, deleteTitle }) => {
  if (!node || !canEdit) return null
  const menuItems = []
  if (onEdit) {
    menuItems.push({ key: 'edit', label: 'Sửa', onClick: () => onEdit(node) })
  }
  if (onDelete) {
    menuItems.push({
      key: 'delete',
      label: 'Xóa',
      danger: true,
      onClick: () => {
        Modal.confirm({
          title: deleteTitle || 'Xóa mục này?',
          okText: 'Xóa',
          okType: 'danger',
          cancelText: 'Hủy',
          onOk: () => onDelete(node),
        })
      },
    })
  }
  return (
    <Space size={0} onClick={(e) => e.stopPropagation()}>
      {onAdd && (
        <Button
          type="text"
          size="small"
          icon={<PlusOutlined />}
          title={addTitle}
          aria-label={addTitle}
          onClick={() => onAdd(node)}
        />
      )}
      {menuItems.length > 0 && (
        <Dropdown menu={{ items: menuItems }} trigger={['click']} placement="bottomRight">
          <Button type="text" size="small" icon={<MoreOutlined />} title="Thêm thao tác" />
        </Dropdown>
      )}
    </Space>
  )
}

/**
 * Cây tiến độ mobile 3 cấp — Collapse giống tab Phân công.
 */
const MobileProgressTree = forwardRef(({
  nodes,
  canEditNode,
  onEditNode,
  onAddChild,
  onDeleteNode,
  onOpenProgress,
  onSelectNode,
  showAdvancedMetrics = false,
}, ref) => {
  const groups = useMemo(() => extractGroups(nodes), [nodes])

  const [activePhases, setActivePhases] = useState([])
  const [activeItems, setActiveItems] = useState([])
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setReady(false)
  }, [nodes])

  useEffect(() => {
    if (ready || !groups.length) return
    const first = groups[0]
    setActivePhases([first.phaseKey])
    setActiveItems(first.items.map((i) => i.itemKey))
    setReady(true)
  }, [groups, ready])

  const allPhaseKeys = useMemo(() => groups.map((g) => g.phaseKey), [groups])
  const allItemKeys = useMemo(
    () => groups.flatMap((g) => g.items.map((it) => it.itemKey)),
    [groups],
  )

  useImperativeHandle(ref, () => ({
    expandAll: () => {
      setActivePhases(allPhaseKeys)
      setActiveItems(allItemKeys)
    },
    collapseAll: () => {
      setActivePhases([])
      setActiveItems([])
    },
  }), [allPhaseKeys, allItemKeys])

  if (!groups.length) {
    return <Empty description="Không có dữ liệu phù hợp" style={{ padding: 32 }} />
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '0 2px 96px' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <div style={{ fontSize: 11, fontWeight: 700 }}>
          <span style={{ color: '#722ed1' }}>① Giai đoạn</span>
          <span style={{ color: '#94a3b8', margin: '0 4px' }}>→</span>
          <span style={{ color: '#1677ff' }}>② Hạng mục</span>
          <span style={{ color: '#94a3b8', margin: '0 4px' }}>→</span>
          <span style={{ color: '#059669' }}>③ Công việc</span>
        </div>
        <Space size={4}>
          <Button
            size="small"
            type="primary"
            ghost
            icon={<ExpandAltOutlined />}
            onClick={() => {
              setActivePhases(allPhaseKeys)
              setActiveItems(allItemKeys)
            }}
          >
            Mở hết
          </Button>
          <Button
            size="small"
            icon={<ShrinkOutlined />}
            onClick={() => {
              setActivePhases([])
              setActiveItems([])
            }}
          >
            Thu hết
          </Button>
        </Space>
      </div>

      <Collapse
        accordion={false}
        activeKey={activePhases}
        onChange={(keys) => setActivePhases(Array.isArray(keys) ? keys : [keys].filter(Boolean))}
        expandIcon={({ isActive }) => (
          <CaretRightOutlined rotate={isActive ? 90 : 0} style={{ fontSize: 14, color: '#722ed1' }} />
        )}
        style={{ background: 'transparent', border: 'none' }}
        items={groups.map((phase) => {
          const canEditPhase = phase.phaseNode && canEditNode?.(phase.phaseNode)
          const variance = formatScheduleVarianceSimple(phase.phaseNode?.variancePercent)
          return {
            key: phase.phaseKey,
            styles: {
              header: {
                background: 'linear-gradient(135deg, #efe6ff, #e4d4ff)',
                borderRadius: 12,
                border: '1.5px solid #c4a8ff',
                borderLeft: '6px solid #722ed1',
                padding: '10px 12px',
                alignItems: 'center',
              },
              body: {
                background: '#f5f8ff',
                border: 'none',
                padding: '10px 6px 6px 8px',
              },
            },
            label: (
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, width: '100%' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {levelPill('Giai đoạn', '#722ed1')}
                  <div style={{ fontWeight: 800, fontSize: 14, color: '#0f1c38', lineHeight: 1.35 }}>
                    {phase.phaseName}
                  </div>
                  <div style={{ marginTop: 2, fontSize: 11, color: '#64748b', fontWeight: 600 }}>
                    {phase.itemCount} hạng mục · {phase.taskCount} công việc
                    {' · '}
                    <span style={{ color: variance.color }}>{variance.label}</span>
                    {' · chạm để mở/đóng'}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                  <span style={{ fontWeight: 800, color: '#722ed1', fontSize: 14 }}>
                    {phase.phaseProgress}%
                  </span>
                  <HeaderActions
                    node={phase.phaseNode}
                    canEdit={canEditPhase}
                    onEdit={onEditNode}
                    onAdd={onAddChild}
                    onDelete={onDeleteNode}
                    addTitle="Thêm hạng mục"
                    deleteTitle="Xóa giai đoạn này?"
                  />
                </div>
              </div>
            ),
            children: (
              <Collapse
                accordion={false}
                activeKey={activeItems}
                onChange={(keys) => setActiveItems(Array.isArray(keys) ? keys : [keys].filter(Boolean))}
                expandIcon={({ isActive }) => (
                  <CaretRightOutlined rotate={isActive ? 90 : 0} style={{ fontSize: 13, color: '#1677ff' }} />
                )}
                style={{ background: 'transparent', border: 'none', marginLeft: 8 }}
                items={phase.items.map((item) => {
                  const canEditItem = item.itemNode && canEditNode?.(item.itemNode)
                  return {
                    key: item.itemKey,
                    styles: {
                      header: {
                        background: item.isVirtual
                          ? '#f1f5f9'
                          : 'linear-gradient(135deg, #eaf3ff, #dcebff)',
                        borderRadius: 10,
                        border: item.isVirtual ? '1.5px solid #cbd5e1' : '1.5px solid #91caff',
                        borderLeft: item.isVirtual ? '6px solid #94a3b8' : '6px solid #1677ff',
                        padding: '8px 10px',
                        marginBottom: 6,
                      },
                      body: {
                        background: 'transparent',
                        border: 'none',
                        padding: '4px 0 2px',
                      },
                    },
                    label: (
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, width: '100%' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {levelPill('Hạng mục', item.isVirtual ? '#64748b' : '#1677ff')}
                          <div style={{ fontWeight: 800, fontSize: 13, color: '#0f1c38', lineHeight: 1.35 }}>
                            {item.itemName}
                          </div>
                          <div style={{ marginTop: 2, fontSize: 11, color: '#64748b', fontWeight: 600 }}>
                            {item.tasks.length} công việc · chạm để mở/đóng
                          </div>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 }}>
                          {!item.isVirtual && (
                            <span style={{ fontWeight: 800, color: '#1677ff', fontSize: 13 }}>
                              {item.itemProgress}%
                            </span>
                          )}
                          {item.itemNode && (
                            <HeaderActions
                              node={item.itemNode}
                              canEdit={canEditItem}
                              onEdit={onEditNode}
                              onAdd={onAddChild}
                              onDelete={onDeleteNode}
                              addTitle="Thêm công việc"
                              deleteTitle="Xóa hạng mục này?"
                            />
                          )}
                        </div>
                      </div>
                    ),
                    children: item.tasks.length ? (
                      item.tasks.map((task) => (
                        <TaskCard
                          key={task.key}
                          task={task}
                          canEditNode={canEditNode}
                          onEditNode={onEditNode}
                          onAddChild={onAddChild}
                          onDeleteNode={onDeleteNode}
                          onOpenProgress={onOpenProgress}
                          onSelectNode={onSelectNode}
                          showAdvancedMetrics={showAdvancedMetrics}
                        />
                      ))
                    ) : (
                      <div style={{ padding: '8px 16px', color: '#94a3b8', fontSize: 12 }}>
                        Chưa có công việc
                      </div>
                    ),
                  }
                })}
              />
            ),
          }
        })}
      />
    </div>
  )
})

MobileProgressTree.displayName = 'MobileProgressTree'

export default MobileProgressTree
