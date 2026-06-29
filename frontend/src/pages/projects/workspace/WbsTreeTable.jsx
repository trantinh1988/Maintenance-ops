import { useMemo, useEffect, useRef, useState, useCallback } from 'react'
import { Table, Button, Popconfirm, Tooltip } from 'antd'
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { NODE_TYPES, flattenVisibleRows, isMetricFieldEditable, ROW_HEIGHT } from './buildWbsTree'
import InlineEditCell from './InlineEditCell'
import { formatDisplayDate } from './ganttUtils'
import {
  TASK_STATUS_OPTIONS,
  ITEM_STATUS_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  getOptionLabel,
} from '../constants'

const nameClass = (nodeType) => {
  if (nodeType === NODE_TYPES.PROJECT) return 'project'
  if (nodeType === NODE_TYPES.PHASE) return 'phase'
  if (nodeType === NODE_TYPES.ITEM || nodeType === NODE_TYPES.VIRTUAL) return 'item'
  return ''
}

const statusOptionsFor = (nodeType) => {
  if (nodeType === NODE_TYPES.PROJECT) return PROJECT_STATUS_OPTIONS
  if (nodeType === NODE_TYPES.TASK || nodeType === NODE_TYPES.SUBTASK) return TASK_STATUS_OPTIONS
  if (nodeType === NODE_TYPES.ITEM) return ITEM_STATUS_OPTIONS
  if (nodeType === NODE_TYPES.PHASE) return ITEM_STATUS_OPTIONS
  return []
}

const canAddChild = (node) => {
  if (node.nodeType === NODE_TYPES.PROJECT) return false
  if (node.nodeType === NODE_TYPES.VIRTUAL) return false
  return [NODE_TYPES.PHASE, NODE_TYPES.ITEM, NODE_TYPES.TASK].includes(node.nodeType)
}

const canEditRow = (node) => {
  if (node.nodeType === NODE_TYPES.PROJECT || node.nodeType === NODE_TYPES.VIRTUAL) return false
  if (node.nodeType === NODE_TYPES.PHASE || node.nodeType === NODE_TYPES.ITEM) {
    return !!node.entityId
  }
  return node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
}

const canDeleteRow = (node) => canEditRow(node)

const countPhaseContents = (node) => {
  let itemCount = 0
  let taskCount = 0
  const walk = (n) => {
    if (n.nodeType === NODE_TYPES.ITEM && n.entityId) itemCount += 1
    if (n.nodeType === NODE_TYPES.TASK || n.nodeType === NODE_TYPES.SUBTASK) taskCount += 1
    ;(n.children || []).forEach(walk)
  }
  ;(node.children || []).forEach(walk)
  return { itemCount, taskCount }
}

const addChildTooltipTitle = (node) => {
  if (node.nodeType === NODE_TYPES.PHASE) return 'Thêm Hạng Mục'
  if (node.nodeType === NODE_TYPES.ITEM) return 'Thêm Công Việc'
  if (node.nodeType === NODE_TYPES.TASK) return 'Thêm công việc con'
  return 'Thêm'
}

const deleteConfirmTitle = (node) => {
  if (node.nodeType === NODE_TYPES.PHASE) {
    const { itemCount, taskCount } = countPhaseContents(node)
    return `Xóa giai đoạn "${node.name}"? Toàn bộ ${itemCount} hạng mục và ${taskCount} công việc bên trong cũng sẽ bị xóa.`
  }
  if (node.nodeType === NODE_TYPES.ITEM) {
    const childCount = node.children?.length ?? 0
    return `Xóa hạng mục "${node.name}"? Toàn bộ ${childCount} công việc bên trong cũng sẽ bị xóa.`
  }
  if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
    return `Xóa công việc "${node.name}"?`
  }
  return 'Xóa mục này?'
}

const formatDurationDays = (value) => (value != null && value > 0 ? `${value}` : '—')

const formatRemainingDays = (record) => {
  if (record.progressPercent >= 100) return 'Xong'
  if (record.remainingDays == null) return '—'
  if (
    record.remainingDays === 0 &&
    record.finishDate &&
    record.status !== 'completed' &&
    dayjs(record.finishDate).isBefore(dayjs(), 'day')
  ) {
    return 'Quá hạn'
  }
  return `${record.remainingDays} ngày`
}

const WbsTreeTable = ({
  treeData,
  expandedRowKeys,
  onExpandedRowsChange,
  scrollRef,
  canEditNode,
  onSaveNode,
  onDeleteNode,
  onEditNode,
  onAddChild,
  userOptions = [],
}) => {
  const tableWrapRef = useRef(null)
  const cellRefs = useRef({})
  const [focusedCell, setFocusedCell] = useState({ rowKey: null, col: 'name' })
  const [editSignal, setEditSignal] = useState(0)
  const [isEditing, setIsEditing] = useState(false)

  const visibleRows = useMemo(
    () => flattenVisibleRows(treeData, expandedRowKeys, true),
    [treeData, expandedRowKeys]
  )

  useEffect(() => {
    if (!scrollRef) return undefined
    const attach = () => {
      const body = tableWrapRef.current?.querySelector('.ant-table-body')
      if (body) scrollRef.current = body
    }
    attach()
    const t = setTimeout(attach, 100)
    const interval = setInterval(attach, 300)
    const stop = setTimeout(() => clearInterval(interval), 2500)
    return () => {
      clearTimeout(t)
      clearInterval(interval)
      clearTimeout(stop)
    }
  }, [scrollRef, treeData, expandedRowKeys])

  useEffect(() => {
    if (visibleRows.length && !focusedCell.rowKey) {
      setFocusedCell({ rowKey: visibleRows[0].key, col: 'name' })
    }
  }, [visibleRows, focusedCell.rowKey])

  const moveFocus = useCallback(
    (direction) => {
      if (!visibleRows.length || isEditing) return
      const idx = visibleRows.findIndex((r) => r.key === focusedCell.rowKey)
      if (idx < 0) return
      const next = direction === 'up' ? Math.max(0, idx - 1) : Math.min(visibleRows.length - 1, idx + 1)
      setFocusedCell({ rowKey: visibleRows[next].key, col: focusedCell.col })
    },
    [visibleRows, focusedCell, isEditing]
  )

  const triggerEdit = useCallback(() => {
    if (isEditing) return
    setEditSignal((n) => n + 1)
  }, [isEditing])

  const cancelEdit = useCallback(() => {
    const refKey = `${focusedCell.rowKey}:${focusedCell.col}`
    cellRefs.current[refKey]?.cancelEdit?.()
    setIsEditing(false)
  }, [focusedCell])

  useEffect(() => {
    const el = tableWrapRef.current
    if (!el) return undefined

    const onKeyDown = (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        moveFocus('up')
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        moveFocus('down')
      } else if (e.key === 'Enter' && !isEditing) {
        e.preventDefault()
        triggerEdit()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        cancelEdit()
      }
    }

    el.addEventListener('keydown', onKeyDown)
    return () => el.removeEventListener('keydown', onKeyDown)
  }, [moveFocus, triggerEdit, cancelEdit, isEditing])

  const isCellFocused = (rowKey, col) =>
    focusedCell.rowKey === rowKey && focusedCell.col === col

  const bindCellRef = (rowKey, col) => (instance) => {
    if (instance) cellRefs.current[`${rowKey}:${col}`] = instance
  }

  const fieldEditable = (record, field) => {
    if (!canEditNode?.(record)) return false
    if (record.nodeType === NODE_TYPES.PROJECT || record.nodeType === NODE_TYPES.VIRTUAL) return false
    if (!isMetricFieldEditable(record, field)) return false
    if (field === 'assignees') {
      return record.nodeType === NODE_TYPES.TASK || record.nodeType === NODE_TYPES.SUBTASK
    }
    if (field === 'status') {
      return statusOptionsFor(record.nodeType).length > 0
    }
    return true
  }

  const renderRowActions = (record) => {
    const editable = canEditNode?.(record)
    const showAdd = canAddChild(record) && editable
    const showEdit = canEditRow(record) && editable
    const showDelete = canDeleteRow(record) && editable
    if (!showAdd && !showEdit && !showDelete) return null

    return (
      <span className="wbs-row-actions">
        {showEdit && (
          <Tooltip title="Sửa">
            <Button
              type="text"
              size="small"
              className="wbs-action-btn"
              icon={<EditOutlined />}
              onClick={(e) => {
                e.stopPropagation()
                onEditNode?.(record)
              }}
            />
          </Tooltip>
        )}
        {showAdd && (
          <Tooltip title={addChildTooltipTitle(record)}>
            <Button
              type="text"
              size="small"
              className="wbs-action-btn"
              icon={<PlusOutlined />}
              onClick={(e) => {
                e.stopPropagation()
                onAddChild?.(record)
              }}
            />
          </Tooltip>
        )}
        {showDelete && (
          <Popconfirm
            title={deleteConfirmTitle(record)}
            okText="Xóa"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => onDeleteNode?.(record)}
          >
            <Tooltip title="Xóa">
              <Button
                type="text"
                size="small"
                className="wbs-action-btn wbs-action-delete"
                icon={<DeleteOutlined />}
                onClick={(e) => e.stopPropagation()}
              />
            </Tooltip>
          </Popconfirm>
        )}
      </span>
    )
  }

  const focusCell = (rowKey, col) => {
    setFocusedCell({ rowKey, col })
    tableWrapRef.current?.focus()
  }

  const columns = useMemo(
    () => [
      {
        title: 'Tên công việc / Giai đoạn',
        dataIndex: 'name',
        key: 'name',
        width: 240,
        ellipsis: true,
        onCell: (record) => ({
          className: isCellFocused(record.key, 'name') ? 'wbs-td-focused' : '',
          onClick: () => {
            setFocusedCell({ rowKey: record.key, col: 'name' })
            tableWrapRef.current?.focus()
          },
        }),
        render: (_, record) => (
          <div className={`wbs-name-cell summary ${nameClass(record.nodeType)}`}>
            <InlineEditCell
              ref={bindCellRef(record.key, 'name')}
              value={record.name}
              type="text"
              editable={fieldEditable(record, 'name')}
              isFocused={isCellFocused(record.key, 'name')}
              editSignal={editSignal}
              onEditingChange={setIsEditing}
              onSave={(v) => onSaveNode?.(record, 'name', v)}
            />
            {renderRowActions(record)}
          </div>
        ),
      },
      {
        title: 'Người phụ trách',
        dataIndex: 'assignees',
        key: 'assignees',
        width: 130,
        ellipsis: true,
        onCell: (record) => ({
          className: isCellFocused(record.key, 'assignees') ? 'wbs-td-focused' : '',
          onClick: () => setFocusedCell({ rowKey: record.key, col: 'assignees' }),
        }),
        render: (_, record) => {
          const isTask = record.nodeType === NODE_TYPES.TASK || record.nodeType === NODE_TYPES.SUBTASK
          const assigneeIds = isTask ? (record.raw?.assignments || []).map((a) => a.user) : []
          const editable = fieldEditable(record, 'assignees')
          if (!editable) {
            return <span className="wbs-cell-readonly">{record.assignees || '—'}</span>
          }
          return (
            <InlineEditCell
              ref={bindCellRef(record.key, 'assignees')}
              value={assigneeIds}
              displayValue={record.assignees || '—'}
              type="select"
              multi
              editable
              isFocused={isCellFocused(record.key, 'assignees')}
              editSignal={editSignal}
              onEditingChange={setIsEditing}
              options={userOptions}
              onSave={(v) => onSaveNode?.(record, 'assignee_ids', v)}
            />
          )
        },
      },
      {
        title: 'Bắt đầu',
        dataIndex: 'startDate',
        key: 'startDate',
        width: 100,
        onCell: (record) => ({
          className: isCellFocused(record.key, 'startDate') ? 'wbs-td-focused' : '',
          onClick: () => focusCell(record.key, 'startDate'),
        }),
        render: (_, record) => (
          <InlineEditCell
            ref={bindCellRef(record.key, 'startDate')}
            value={record.startDate}
            displayValue={formatDisplayDate(record.startDate)}
            type="date"
            editable={fieldEditable(record, 'startDate')}
            quickEdit
            isFocused={isCellFocused(record.key, 'startDate')}
            editSignal={editSignal}
            onEditingChange={setIsEditing}
            onSave={(v) => onSaveNode?.(record, 'start_date', v)}
          />
        ),
      },
      {
        title: 'Kết thúc',
        dataIndex: 'finishDate',
        key: 'finishDate',
        width: 100,
        onCell: (record) => ({
          className: isCellFocused(record.key, 'finishDate') ? 'wbs-td-focused' : '',
          onClick: () => focusCell(record.key, 'finishDate'),
        }),
        render: (_, record) => {
          const field =
            record.nodeType === NODE_TYPES.TASK || record.nodeType === NODE_TYPES.SUBTASK
              ? 'due_date'
              : 'planned_end_date'
          return (
            <InlineEditCell
              ref={bindCellRef(record.key, 'finishDate')}
              value={record.finishDate}
              displayValue={formatDisplayDate(record.finishDate)}
              type="date"
              editable={fieldEditable(record, 'finishDate')}
              quickEdit
              isFocused={isCellFocused(record.key, 'finishDate')}
              editSignal={editSignal}
              onEditingChange={setIsEditing}
              onSave={(v) => onSaveNode?.(record, field, v)}
            />
          )
        },
      },
      {
        title: 'Số ngày',
        dataIndex: 'durationDays',
        key: 'durationDays',
        width: 58,
        align: 'center',
        render: (_, record) => (
          <span className="wbs-cell-readonly">{formatDurationDays(record.durationDays)}</span>
        ),
      },
      {
        title: '% HT',
        dataIndex: 'progressPercent',
        key: 'progressPercent',
        width: 68,
        align: 'center',
        onCell: (record) => ({
          className: isCellFocused(record.key, 'progressPercent') ? 'wbs-td-focused' : '',
          onClick: () => focusCell(record.key, 'progressPercent'),
        }),
        render: (_, record) => {
          const isItem = record.nodeType === NODE_TYPES.ITEM
          const isRollupNode =
            record.nodeType === NODE_TYPES.PROJECT ||
            record.nodeType === NODE_TYPES.PHASE

          // Item node: show custom read-only display with task-count context
          if (isItem) {
            const hasTasks = record.taskCount != null ? record.taskCount > 0 : record.isRollup
            if (!hasTasks) {
              return (
                <Tooltip title="Chưa có công việc — thêm công việc để tính tiến độ">
                  <span className="wbs-cell-readonly" style={{ color: '#bfbfbf', fontSize: 12 }}>
                    —
                  </span>
                </Tooltip>
              )
            }
            const pct = record.progressPercent ?? 0
            const color = pct >= 100 ? '#52c41a' : pct >= 50 ? '#1677ff' : pct > 0 ? '#fa8c16' : '#d9d9d9'
            const taskLabel = record.taskCount != null
              ? `Tổng hợp từ ${record.taskCount} công việc`
              : 'Tổng hợp từ công việc'
            return (
              <Tooltip title={taskLabel}>
                <span
                  className="wbs-cell-readonly"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 2,
                    fontWeight: 600,
                    color,
                    fontSize: 12,
                  }}
                >
                  {pct}%
                  <span style={{ fontSize: 10, opacity: 0.7 }}>↑</span>
                </span>
              </Tooltip>
            )
          }

          // Phase / Project node: read-only rollup summary
          if (isRollupNode) {
            const pct = record.progressPercent ?? 0
            const color = pct >= 100 ? '#52c41a' : pct >= 50 ? '#1677ff' : pct > 0 ? '#fa8c16' : '#d9d9d9'
            return (
              <Tooltip title="Tổng hợp từ các cấp bên dưới">
                <span
                  className="wbs-cell-readonly"
                  style={{ fontWeight: 600, color, fontSize: 12 }}
                >
                  {pct}% ↑
                </span>
              </Tooltip>
            )
          }

          // Task / Subtask: inline editable
          return (
            <InlineEditCell
              ref={bindCellRef(record.key, 'progressPercent')}
              value={record.progressPercent}
              displayValue={`${record.progressPercent ?? 0}%`}
              type="number"
              editable={fieldEditable(record, 'progressPercent')}
              quickEdit
              isFocused={isCellFocused(record.key, 'progressPercent')}
              editSignal={editSignal}
              onEditingChange={setIsEditing}
              onSave={(v) => onSaveNode?.(record, 'progress_percent', v)}
            />
          )
        },
      },
      {
        title: 'Còn lại',
        dataIndex: 'remainingDays',
        key: 'remainingDays',
        width: 72,
        align: 'center',
        render: (_, record) => {
          const label = formatRemainingDays(record)
          const overdue = label === 'Quá hạn'
          return (
            <span className="wbs-cell-readonly" style={overdue ? { color: '#cf1322' } : undefined}>
              {label}
            </span>
          )
        },
      },
      {
        title: 'Trạng thái',
        dataIndex: 'status',
        key: 'status',
        width: 110,
        onCell: (record) => ({
          className: isCellFocused(record.key, 'status') ? 'wbs-td-focused' : '',
          onClick: () => setFocusedCell({ rowKey: record.key, col: 'status' }),
        }),
        render: (_, record) => {
          const opts = statusOptionsFor(record.nodeType)
          const label = opts.length ? getOptionLabel(opts, record.status) : record.status || '—'
          return (
            <InlineEditCell
              ref={bindCellRef(record.key, 'status')}
              value={record.status}
              displayValue={label}
              type="select"
              editable={fieldEditable(record, 'status')}
              isFocused={isCellFocused(record.key, 'status')}
              editSignal={editSignal}
              onEditingChange={setIsEditing}
              options={opts}
              onSave={(v) => onSaveNode?.(record, 'status', v)}
            />
          )
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEditNode, onSaveNode, userOptions, focusedCell, editSignal, isEditing]
  )

  return (
    <div
      ref={tableWrapRef}
      className="wbs-table-wrap"
      tabIndex={0}
      role="grid"
      aria-label="Bảng WBS — dùng mũi tên Lên/Xuống, Enter để sửa, Esc để hủy"
    >
      <div className="wbs-gantt-row-sync-spacer" aria-hidden />
      <Table
        columns={columns}
        dataSource={treeData}
        rowKey="key"
        pagination={false}
        size="small"
        bordered
        virtual
        listItemHeight={ROW_HEIGHT}
        rowClassName={(record) => {
          const classes = []
          if (record.key === focusedCell.rowKey) classes.push('wbs-row-active')
          if (record.isCritical) classes.push('wbs-row-critical')
          return classes.join(' ')
        }}
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange,
          indentSize: 16,
        }}
        scroll={{ x: 700, y: 'calc(100vh - 333px)' }}
        onRow={(record) => ({
          onMouseEnter: () => {
            if (!isEditing) setFocusedCell((prev) => ({ ...prev, rowKey: record.key }))
          },
        })}
      />
    </div>
  )
}

export default WbsTreeTable
