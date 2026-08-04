import { useEffect, useMemo, useState } from 'react'
import { Button, Collapse, Empty, Progress, Space, Tag } from 'antd'
import {
  TeamOutlined,
  ExpandAltOutlined,
  ShrinkOutlined,
  CaretRightOutlined,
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

const TaskRow = ({ task, selectedTaskId, onSelectTask }) => {
  const isSelected = selectedTaskId === task.entityId
  const assigneeCount =
    task.raw?.assignments?.length ||
    (task.assignees ? task.assignees.split(',').filter((s) => s.trim()).length : 0)
  const pct = task.progressPercent || 0
  const color = pctColor(pct)

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelectTask(task.entityId, task.key)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelectTask(task.entityId, task.key)
        }
      }}
      style={{
        display: 'flex',
        marginLeft: 16,
        marginBottom: 8,
        borderRadius: 12,
        border: isSelected ? '2px solid #722ed1' : '1.5px solid #86efac',
        background: isSelected ? '#f5f0ff' : '#f0fdf4',
        overflow: 'hidden',
        cursor: 'pointer',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      <div style={{ width: 6, flexShrink: 0, background: isSelected ? '#722ed1' : '#10b981' }} />
      <div style={{ flex: 1, minWidth: 0, padding: '8px 10px' }}>
        {levelPill('Công việc', '#059669')}
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 4 }}>
          <span style={{ flex: 1, fontWeight: 700, fontSize: 13, color: '#0f1c38', lineHeight: 1.35 }}>
            {task.name}
          </span>
          <Tag
            color={getOptionColor(TASK_STATUS_OPTIONS, task.status)}
            style={{ margin: 0, fontSize: 10, borderRadius: 999, padding: '0 5px', flexShrink: 0 }}
          >
            {getOptionLabel(TASK_STATUS_OPTIONS, task.status)}
          </Tag>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', fontSize: 11, color: '#64748b', marginBottom: 4 }}>
          <span>{fmt(task.startDate)} → {fmt(task.finishDate)}</span>
          {assigneeCount > 0 && (
            <span style={{ color: '#0891b2', fontWeight: 700 }}>
              <TeamOutlined /> {assigneeCount} NS
            </span>
          )}
          <span style={{ color, fontWeight: 700 }}>{pct}%</span>
        </div>
        <Progress percent={pct} size="small" showInfo={false} strokeColor={color} style={{ marginBottom: 0 }} />
      </div>
    </div>
  )
}

const MobileStaffingTaskPicker = ({ treeNodes, selectedTaskId, onSelectTask }) => {
  const groups = useMemo(() => extractPhaseItemTaskGroups(treeNodes), [treeNodes])

  const [activePhases, setActivePhases] = useState([])
  const [activeItems, setActiveItems] = useState([])
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (ready || !groups.length) return
    const { phaseKey, itemKey } = findKeysForTask(groups, selectedTaskId)
    if (phaseKey) {
      setActivePhases([phaseKey])
      setActiveItems(
        itemKey
          ? [itemKey]
          : (groups.find((g) => g.phaseKey === phaseKey)?.items.map((i) => i.itemKey) || []),
      )
    } else {
      const first = groups[0]
      setActivePhases([first.phaseKey])
      setActiveItems(first.items.map((i) => i.itemKey))
    }
    setReady(true)
  }, [groups, selectedTaskId, ready])

  const allPhaseKeys = useMemo(() => groups.map((g) => g.phaseKey), [groups])
  const allItemKeys = useMemo(
    () => groups.flatMap((g) => g.items.map((it) => it.itemKey)),
    [groups],
  )

  if (!groups.length) {
    return <Empty description="Chưa có công việc nào" style={{ padding: 32 }} />
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '0 2px 28px' }}>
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
        items={groups.map((phase) => ({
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
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, width: '100%', paddingRight: 4 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                {levelPill('Giai đoạn', '#722ed1')}
                <div style={{ fontWeight: 800, fontSize: 14, color: '#0f1c38', lineHeight: 1.35 }}>
                  {phase.phaseName}
                </div>
                <div style={{ marginTop: 2, fontSize: 11, color: '#64748b', fontWeight: 600 }}>
                  {phase.itemCount} hạng mục · {phase.taskCount} công việc · chạm để mở/đóng
                </div>
              </div>
              <span style={{ flexShrink: 0, fontWeight: 800, color: '#722ed1', fontSize: 14 }}>
                {phase.phaseProgress}%
              </span>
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
              items={phase.items.map((item) => ({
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
                    {!item.isVirtual && (
                      <span style={{ flexShrink: 0, fontWeight: 800, color: '#1677ff', fontSize: 13 }}>
                        {item.itemProgress}%
                      </span>
                    )}
                  </div>
                ),
                children: item.tasks.map((task) => (
                  <TaskRow
                    key={task.key}
                    task={task}
                    selectedTaskId={selectedTaskId}
                    onSelectTask={onSelectTask}
                  />
                )),
              }))}
            />
          ),
        }))}
      />
    </div>
  )
}

export default MobileStaffingTaskPicker
