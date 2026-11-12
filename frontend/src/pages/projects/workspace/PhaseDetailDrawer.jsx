import { useEffect, useState } from 'react'
import {
  Button,
  Drawer,
  Empty,
  InputNumber,
  Popconfirm,
  Progress,
  Slider,
  Space,
  Tag,
  message,
} from 'antd'
import {
  CloseOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  PercentageOutlined,
  PlusOutlined,
  RightOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { NODE_TYPES } from './buildWbsTree'
import {
  ITEM_STATUS_OPTIONS,
  TASK_STATUS_OPTIONS,
  getOptionColor,
  getOptionLabel,
} from '../constants'

const fmt = (v) => (v ? dayjs(v).format('DD/MM/YYYY') : '—')

const fmtRem = (v) => {
  if (v == null || v === 0) return ''
  if (v < 0) return `Quá hạn ${Math.abs(v)} ngày`
  return `Còn ${v} ngày`
}

const pctColor = (pct) => {
  if (pct >= 70) return 'var(--c-tx-52c41a)'
  if (pct >= 40) return '#1677ff'
  return '#fa8c16'
}

// ─── Task row ─────────────────────────────────────────────────
const TaskRow = ({ task, canEditNode, onEditTask, onDeleteTask, onProgressTask }) => {
  const pct = task.progressPercent || 0
  const color = pctColor(pct)
  const canEdit = canEditNode(task)
  const assigneeCount =
    task.raw?.assignments?.length ||
    (task.assignees ? task.assignees.split(',').filter((s) => s.trim()).length : 0)
  const rem = fmtRem(task.remainingDays)

  return (
    <div className={`pdd-task-row pdd-task-status-${task.status || 'pending'}`}>
      <div className="pdd-task-top">
        <span className="pdd-task-name">{task.name}</span>
        <Space size={3} className="pdd-task-badges">
          <span style={{ fontSize: 11, fontWeight: 700, color }}>{pct}%</span>
          <Tag
            color={getOptionColor(TASK_STATUS_OPTIONS, task.status)}
            style={{ margin: 0, fontSize: 10, padding: '0 4px', borderRadius: 999 }}
          >
            {getOptionLabel(TASK_STATUS_OPTIONS, task.status)}
          </Tag>
          {assigneeCount > 0 && (
            <Tag color="cyan" style={{ margin: 0, fontSize: 10, padding: '0 4px', borderRadius: 999 }}>
              NS:{assigneeCount}
            </Tag>
          )}
        </Space>
      </div>
      <Progress percent={pct} size="small" showInfo={false} strokeColor={color} style={{ marginBottom: 3 }} />
      <div className="pdd-task-meta">
        <span className="pdd-task-dates">
          {fmt(task.startDate)} → {fmt(task.finishDate)}
          {rem && <span className="pdd-overdue"> · {rem}</span>}
        </span>
        {canEdit && (
          <Space size={0}>
            <Button type="text" size="small" icon={<EditOutlined />} title="Sửa" onClick={() => onEditTask(task)} />
            <Button type="text" size="small" icon={<PercentageOutlined />} title="Cập nhật tiến độ" onClick={() => onProgressTask(task)} />
            <Popconfirm
              title="Xóa công việc này?"
              okText="Xóa"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
              onConfirm={() => onDeleteTask(task)}
            >
              <Button type="text" danger size="small" icon={<DeleteOutlined />} title="Xóa" />
            </Popconfirm>
          </Space>
        )}
      </div>
    </div>
  )
}

// ─── Item section ──────────────────────────────────────────────
const ItemSection = ({
  item,
  canEditNode,
  onEditItem,
  onDeleteItem,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onProgressTask,
}) => {
  const [expanded, setExpanded] = useState(false)
  const tasks = (item.children || []).filter(
    (c) => c.nodeType === NODE_TYPES.TASK || c.nodeType === NODE_TYPES.SUBTASK
  )
  const pct = item.progressPercent || 0
  const color = pctColor(pct)
  const canEdit = canEditNode(item)

  return (
    <div className={`pdd-item-section pdd-item-status-${item.status || 'pending'}`}>
      {/* Header */}
      <div className="pdd-item-header" onClick={() => setExpanded((e) => !e)}>
        <Space size={5} style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
          <Button
            type="text"
            size="small"
            icon={expanded ? <DownOutlined /> : <RightOutlined />}
            style={{ padding: 0, width: 20, flexShrink: 0 }}
          />
          <Tag
            color={getOptionColor(ITEM_STATUS_OPTIONS, item.status)}
            style={{ margin: 0, fontSize: 11, padding: '0 6px', borderRadius: 999, flexShrink: 0 }}
          >
            {getOptionLabel(ITEM_STATUS_OPTIONS, item.status)}
          </Tag>
          <span className="pdd-item-name">{item.name}</span>
        </Space>
        <Space size={2} style={{ flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
          <span style={{ fontSize: 14, fontWeight: 800, color, marginRight: 2 }}>{pct}%</span>
          {canEdit && (
            <>
              <Button
                type="text"
                size="small"
                icon={<PlusOutlined />}
                title="Thêm công việc"
                onClick={() => onAddTask(item)}
              />
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                title="Sửa hạng mục"
                onClick={() => onEditItem(item)}
              />
              <Popconfirm
                title="Xóa hạng mục và công việc bên trong?"
                okText="Xóa"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                onConfirm={() => onDeleteItem(item)}
              >
                <Button type="text" danger size="small" icon={<DeleteOutlined />} title="Xóa" />
              </Popconfirm>
            </>
          )}
        </Space>
      </div>

      {/* Item progress + dates */}
      <div style={{ padding: '2px 12px 6px' }}>
        <Progress percent={pct} size="small" showInfo={false} strokeColor={color} />
        <div className="pdd-item-dates">
          {fmt(item.startDate)} → {fmt(item.finishDate)}
        </div>
      </div>

      {/* Tasks */}
      {expanded && (
        <div className="pdd-task-list">
          {tasks.length === 0 ? (
            <div className="pdd-empty-tasks">Chưa có công việc</div>
          ) : (
            tasks.map((task) => (
              <TaskRow
                key={task.key}
                task={task}
                canEditNode={canEditNode}
                onEditTask={onEditTask}
                onDeleteTask={onDeleteTask}
                onProgressTask={onProgressTask}
              />
            ))
          )}
        </div>
      )}
    </div>
  )
}

// ─── PhaseDetailDrawer ─────────────────────────────────────────
const PhaseDetailDrawer = ({
  open,
  phase,
  canEditNode,
  onClose,
  onEditNode,
  onAddChild,
  onDeleteNode,
  onSaveTask,
  onOpenItemModal,
}) => {
  const [progressModal, setProgressModal] = useState({ open: false, node: null, value: 0, saving: false })
  const [drawerHeight, setDrawerHeight] = useState(
    typeof window !== 'undefined' ? window.innerHeight : 800
  )

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const update = () => setDrawerHeight(window.innerHeight)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  if (!phase) return null

  const items = (phase.children || []).filter((c) => c.nodeType === NODE_TYPES.ITEM)
  const pct = phase.progressPercent || 0
  const color = pctColor(pct)
  const canEdit = canEditNode(phase)
  const rem = fmtRem(phase.remainingDays)

  const openProgress = (taskNode) => {
    setProgressModal({ open: true, node: taskNode, value: taskNode.progressPercent || 0, saving: false })
  }

  const saveProgress = async () => {
    if (!progressModal.node?.entityId) return
    setProgressModal((p) => ({ ...p, saving: true }))
    try {
      await onSaveTask(progressModal.node.entityId, { progress_percent: progressModal.value })
      message.success('Đã cập nhật tiến độ')
      setProgressModal({ open: false, node: null, value: 0, saving: false })
    } catch {
      message.error('Không cập nhật được')
      setProgressModal((p) => ({ ...p, saving: false }))
    }
  }

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        placement="bottom"
        height={drawerHeight}
        title={null}
        closable={false}
        styles={{
          body: { padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
          header: { display: 'none', padding: 0, minHeight: 0 },
        }}
      >
        {/* ── Phase header ── */}
        <div className="pdd-phase-header">
          <div className="pdd-phase-header-row">
            <Button
              type="text"
              icon={<CloseOutlined />}
              onClick={onClose}
              className="pdd-close-btn"
              title="Đóng"
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="pdd-phase-name">{phase.name}</div>
              <div className="pdd-phase-dates">
                {fmt(phase.startDate)} → {fmt(phase.finishDate)}
                {rem && <span className="pdd-overdue"> · {rem}</span>}
              </div>
            </div>
            <div style={{ flexShrink: 0, textAlign: 'right' }}>
              <div>
                <Tag
                  color={getOptionColor(ITEM_STATUS_OPTIONS, phase.status)}
                  style={{ marginBottom: 4, borderRadius: 999, fontSize: 11 }}
                >
                  {getOptionLabel(ITEM_STATUS_OPTIONS, phase.status)}
                </Tag>
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color, lineHeight: 1 }}>{pct}%</div>
            </div>
          </div>

          <Progress
            percent={pct}
            showInfo={false}
            strokeColor={color}
            size="small"
            style={{ margin: '6px 0 8px' }}
          />

          {canEdit && (
            <div className="pdd-phase-actions">
              <Button
                size="small"
                icon={<PlusOutlined />}
                onClick={() => onOpenItemModal?.(phase.entityId)}
              >
                Thêm hạng mục
              </Button>
              <Button
                size="small"
                icon={<EditOutlined />}
                onClick={() => onEditNode(phase)}
              >
                Sửa
              </Button>
              <Popconfirm
                title={`Xóa giai đoạn "${phase.name}"? Toàn bộ hạng mục và công việc bên trong cũng bị xóa.`}
                okText="Xóa"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                onConfirm={() => { onDeleteNode(phase); onClose() }}
              >
                <Button size="small" danger icon={<DeleteOutlined />}>Xóa</Button>
              </Popconfirm>
            </div>
          )}
        </div>

        {/* ── Items + Tasks ── */}
        <div className="pdd-body">
          {items.length === 0 ? (
            <Empty description="Giai đoạn chưa có hạng mục" style={{ paddingTop: 48 }} />
          ) : (
            items.map((item) => (
              <ItemSection
                key={item.key}
                item={item}
                canEditNode={canEditNode}
                onEditItem={(n) => onEditNode(n)}
                onDeleteItem={(n) => onDeleteNode(n)}
                onAddTask={(n) => onAddChild(n)}
                onEditTask={(n) => onEditNode(n)}
                onDeleteTask={(n) => onDeleteNode(n)}
                onProgressTask={openProgress}
              />
            ))
          )}
        </div>
      </Drawer>

      {/* ── Progress drawer ── */}
      <Drawer
        title={progressModal.node ? `Tiến độ — ${progressModal.node.name}` : 'Cập nhật tiến độ'}
        open={progressModal.open}
        onClose={() => setProgressModal({ open: false, node: null, value: 0, saving: false })}
        width={typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches ? '100%' : 400}
        destroyOnClose
        footer={
          <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
            <Button
              onClick={() => setProgressModal({ open: false, node: null, value: 0, saving: false })}
              disabled={progressModal.saving}
            >
              Hủy
            </Button>
            <Button type="primary" loading={progressModal.saving} onClick={saveProgress}>
              Lưu
            </Button>
          </Space>
        }
      >
        <Slider
          min={0}
          max={100}
          value={progressModal.value}
          onChange={(v) => setProgressModal((p) => ({ ...p, value: v }))}
        />
        <InputNumber
          min={0}
          max={100}
          style={{ width: '100%', marginTop: 8 }}
          value={progressModal.value}
          onChange={(v) => setProgressModal((p) => ({ ...p, value: typeof v === 'number' ? v : 0 }))}
        />
      </Drawer>
    </>
  )
}

export default PhaseDetailDrawer
