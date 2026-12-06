import { useMemo, useEffect, useRef, useState, useCallback } from 'react'
import { Table, Button, Dropdown, Modal, Tooltip } from 'antd'
import { MoreOutlined, PlusOutlined, TeamOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  NODE_TYPES,
  buildWbsNumberMap,
  flattenVisibleRows,
  getNodeNoteTooltip,
  isMetricFieldEditable,
  ROW_HEIGHT,
} from './buildWbsTree'
import { describeUpdate } from './taskUpdates'
import InlineEditCell from './InlineEditCell'
import { formatDisplayDate, isOverdue } from './ganttUtils'
import {
  TASK_STATUS_OPTIONS,
  ITEM_STATUS_OPTIONS,
  PROJECT_STATUS_OPTIONS,
  getOptionLabel,
} from '../constants'
import {
  formatStaffingHeadcountLabel,
  formatStaffingTooltip,
} from '../staffing/staffingUtils'
import { WBS_COLUMN_TOOLTIPS } from './wbsColumnTooltips'
import {
  formatCriticalPathSimple,
  formatRollupProgressTooltip,
  formatScheduleCompareTooltip,
  formatScheduleVarianceSimple,
} from './wbsScheduleMetrics'

/**
 * Tông màu ô «Đã xong» (2026-12-06): xong = xanh lá · quá hạn = đỏ · chậm hơn kế hoạch
 * tới hôm nay > 5 điểm = cam · đang làm = chữ thường · 0% = mờ (đọc được cả nền tối).
 */
const progressTone = (record) => {
  const pct = record.progressPercent ?? 0
  if (pct >= 100) return 'done'
  if (record.finishDate && isOverdue(record)) return 'late'
  const planned = record.plannedProgress ?? 0
  if (planned - pct > 5) return 'behind'
  return pct > 0 ? 'active' : 'zero'
}

const progressPlanLine = (record) => {
  const pct = record.progressPercent ?? 0
  const planned = record.plannedProgress ?? 0
  const tone = progressTone(record)
  if (tone === 'done') return 'Đã hoàn thành'
  if (tone === 'late') return `Quá hạn kết thúc (${formatDisplayDate(record.finishDate)}) mà chưa xong`
  const gap = Math.round(planned - pct)
  const tail = gap > 5 ? ` · chậm ${gap} điểm` : gap < -5 ? ` · vượt ${-gap} điểm` : ' · đúng kế hoạch'
  return `Kế hoạch tới hôm nay: ${planned}%${tail}`
}

/** Tông màu ô Trạng thái theo ý nghĩa (statusTones): xong · đang làm · quá hạn · tạm dừng · chưa bắt đầu. */
const STATUS_TONE = {
  completed: 'success',
  accepted: 'success',
  closed: 'neutral',
  in_progress: 'info',
  overdue: 'danger',
  on_hold: 'warning',
  pending_acceptance: 'warning',
  planning: 'neutral',
  pending: 'neutral',
  cancelled: 'neutral',
}

const hasNoTasks = (record) =>
  (record.nodeType === NODE_TYPES.ITEM || record.nodeType === NODE_TYPES.PHASE) &&
  record.taskCount != null &&
  record.taskCount === 0

const tipTitle = (key) => (
  <div style={{ whiteSpace: 'pre-wrap', maxWidth: 320 }}>{WBS_COLUMN_TOOLTIPS[key]}</div>
)

const tipHeader = (label, key) => (
  <Tooltip title={tipTitle(key)} placement="top">
    <span className="wbs-col-header-tip">{label}</span>
  </Tooltip>
)

const NAME_COLUMN_DEFAULT_WIDTH = 240
const NAME_COLUMN_MIN_WIDTH = 120
const NAME_COLUMN_MAX_WIDTH = 560
const WBS_GANTT_SYNC_SPACER_HEIGHT = 33
const WBS_HEADER_HEIGHT = 88
const WBS_BODY_MIN_HEIGHT = ROW_HEIGHT * 4

/** Cột cố định ngoài cột tên. Chỉ số nâng cao: So với lịch + Đường găng + Δ+CTP+FT+FTD. */
const WBS_STATIC_COLUMNS_WIDTH_BASE = 564
const WBS_STATIC_COLUMNS_WIDTH_ADVANCED = 564 + 110 + 100 + 52 + 52 + 48 + 48

const isScrollableElement = (el) => {
  if (!el) return false
  return el.scrollHeight - el.clientHeight > 1
}

const resolveWbsScrollElement = (rootEl) => {
  if (!rootEl) return null

  const body = rootEl.querySelector('.ant-table-body')
  const virtualHolder = rootEl.querySelector('.ant-table-tbody-virtual-holder')
  const content = rootEl.querySelector('.ant-table-content')

  if (isScrollableElement(body)) return body
  if (isScrollableElement(virtualHolder)) return virtualHolder
  if (isScrollableElement(content)) return content

  return body || virtualHolder || content || null
}

const createColumnResizeHandler = (getWidth, setWidth, minWidth, maxWidth) => (e) => {
  e.preventDefault()
  e.stopPropagation()
  const startX = e.clientX
  const startWidth = getWidth()

  const onMouseMove = (moveEvent) => {
    const delta = moveEvent.clientX - startX
    const next = Math.max(minWidth, Math.min(maxWidth, startWidth + delta))
    setWidth(next)
  }

  const onMouseUp = () => {
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    window.removeEventListener('mousemove', onMouseMove)
    window.removeEventListener('mouseup', onMouseUp)
  }

  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
  window.addEventListener('mousemove', onMouseMove)
  window.addEventListener('mouseup', onMouseUp)
}

const ResizableColumnTitle = ({ label, tipKey, ariaLabel, onResizeStart }) => (
  <div className="wbs-resizable-col-header">
    {tipKey ? (
      <Tooltip title={tipTitle(tipKey)} placement="top">
        <span className="wbs-resizable-col-title wbs-col-header-tip">{label}</span>
      </Tooltip>
    ) : (
      <span className="wbs-resizable-col-title">{label}</span>
    )}
    <span
      className="wbs-col-resize-handle"
      onMouseDown={onResizeStart}
      onClick={(e) => e.stopPropagation()}
      role="separator"
      aria-orientation="vertical"
      aria-label={ariaLabel}
    />
  </div>
)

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

/** + theo cấp chính: Giai đoạn→Hạng mục, Hạng mục→Công việc. Việc con chỉ qua menu nâng cao. */
const canAddChildPrimary = (node) => {
  if (node.nodeType === NODE_TYPES.PROJECT || node.nodeType === NODE_TYPES.VIRTUAL) return false
  return node.nodeType === NODE_TYPES.PHASE || node.nodeType === NODE_TYPES.ITEM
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
  if (node.nodeType === NODE_TYPES.PHASE) return 'Thêm hạng mục'
  if (node.nodeType === NODE_TYPES.ITEM) return 'Thêm công việc'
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

const isTaskLike = (n) => n.nodeType === NODE_TYPES.TASK || n.nodeType === NODE_TYPES.SUBTASK
const isFreshNode = (record, marks) =>
  Boolean(marks && isTaskLike(record) && marks.freshIds?.has(Number(record.entityId)))

/**
 * Chấm «mới cập nhật»: công việc có ảnh / ghi chú / sửa tiến độ của người khác kể từ lần xem trước
 * (chấm xanh); nhánh cha hiện số việc mới bên dưới khi đang thu gọn. Rê chuột = ai, làm gì, lúc nào.
 */
const UpdateMark = ({ record, marks }) => {
  if (!marks) return null
  if (isTaskLike(record)) {
    const u = marks.updates?.[String(record.entityId)]
    if (!u || !marks.freshIds?.has(Number(record.entityId))) return null
    return (
      <Tooltip title={describeUpdate(u)} placement="topLeft">
        <span className="wbs-fresh-dot" role="img" aria-label="Mới cập nhật" />
      </Tooltip>
    )
  }
  const n = marks.freshByKey?.get(record.key)
  if (!n) return null
  return (
    <Tooltip title={`${n} công việc bên dưới có cập nhật mới`}>
      <span className="wbs-fresh-count">{n} mới</span>
    </Tooltip>
  )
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
  onOpenStaffing,
  onSelectRow,
  selectedRowKey = null,
  showAdvancedMetrics = false,
  updateMarks = null,
}) => {
  const tableWrapRef = useRef(null)
  const cellRefs = useRef({})
  const [focusedCell, setFocusedCell] = useState({ rowKey: null, col: 'name' })
  const [editSignal, setEditSignal] = useState(0)
  const [isEditing, setIsEditing] = useState(false)
  const [nameColumnWidth, setNameColumnWidth] = useState(NAME_COLUMN_DEFAULT_WIDTH)
  const [tableScrollY, setTableScrollY] = useState(480)

  const selectRow = useCallback(
    (record) => {
      onSelectRow?.(record)
    },
    [onSelectRow]
  )

  const nameColumnWidthRef = useRef(nameColumnWidth)
  nameColumnWidthRef.current = nameColumnWidth

  const handleNameColumnResizeStart = useCallback(
    createColumnResizeHandler(
      () => nameColumnWidthRef.current,
      setNameColumnWidth,
      NAME_COLUMN_MIN_WIDTH,
      NAME_COLUMN_MAX_WIDTH
    ),
    []
  )

  const visibleRows = useMemo(
    () => flattenVisibleRows(treeData, expandedRowKeys, true),
    [treeData, expandedRowKeys]
  )

  const wbsNumberMap = useMemo(() => buildWbsNumberMap(treeData), [treeData])

  useEffect(() => {
    if (!scrollRef) return undefined

    let lastEl = null
    const attach = () => {
      const nextEl = resolveWbsScrollElement(tableWrapRef.current)
      if (!nextEl || nextEl === lastEl) return
      lastEl = nextEl
      scrollRef.current = nextEl
    }

    attach()
    const interval = setInterval(attach, 250)
    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(attach)
        : null
    mo?.observe(tableWrapRef.current, { childList: true, subtree: true })

    return () => {
      clearInterval(interval)
      mo?.disconnect()
    }
  }, [scrollRef, treeData, expandedRowKeys])

  useEffect(() => {
    const wrapEl = tableWrapRef.current
    if (!wrapEl) return undefined

    const recalcScrollHeight = () => {
      const next = Math.max(
        WBS_BODY_MIN_HEIGHT,
        wrapEl.clientHeight - WBS_GANTT_SYNC_SPACER_HEIGHT - WBS_HEADER_HEIGHT
      )
      setTableScrollY(next)
    }

    recalcScrollHeight()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recalcScrollHeight) : null
    ro?.observe(wrapEl)

    return () => ro?.disconnect()
  }, [])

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
      const nextRow = visibleRows[next]
      setFocusedCell({ rowKey: nextRow.key, col: focusedCell.col })
      selectRow(nextRow)
    },
    [visibleRows, focusedCell, isEditing, selectRow]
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
    if (field === 'status') {
      return statusOptionsFor(record.nodeType).length > 0
    }
    return true
  }

  const renderRowActions = (record) => {
    const editable = canEditNode?.(record)
    const showAdd = canAddChildPrimary(record) && editable
    const showEdit = canEditRow(record) && editable
    const showDelete = canDeleteRow(record) && editable
    const showAddSubtask =
      showAdvancedMetrics && editable && record.nodeType === NODE_TYPES.TASK
    if (!showAdd && !showEdit && !showDelete && !showAddSubtask) return null

    const menuItems = []
    if (showEdit) {
      menuItems.push({
        key: 'edit',
        label: 'Sửa',
        onClick: () => onEditNode?.(record),
      })
    }
    if (showAddSubtask) {
      menuItems.push({
        key: 'add-subtask',
        label: 'Thêm công việc con',
        onClick: () => onAddChild?.(record),
      })
    }
    if (showDelete) {
      menuItems.push({
        key: 'delete',
        label: 'Xóa',
        danger: true,
        onClick: () => {
          Modal.confirm({
            title: deleteConfirmTitle(record),
            okText: 'Xóa',
            okType: 'danger',
            cancelText: 'Hủy',
            onOk: () => onDeleteNode?.(record),
          })
        },
      })
    }

    return (
      <span className="wbs-row-actions wbs-row-actions-visible" onClick={(e) => e.stopPropagation()}>
        {showAdd && (
          <Tooltip title={addChildTooltipTitle(record)}>
            <Button
              type="text"
              size="small"
              className="wbs-action-btn"
              icon={<PlusOutlined />}
              aria-label={addChildTooltipTitle(record)}
              onClick={(e) => {
                e.stopPropagation()
                onAddChild?.(record)
              }}
            />
          </Tooltip>
        )}
        {menuItems.length > 0 && (
          <Dropdown menu={{ items: menuItems }} trigger={['click']} placement="bottomRight">
            <Tooltip title="Thêm thao tác">
              <Button
                type="text"
                size="small"
                className="wbs-action-btn"
                icon={<MoreOutlined />}
                aria-label="Thêm thao tác"
                onClick={(e) => e.stopPropagation()}
              />
            </Tooltip>
          </Dropdown>
        )}
      </span>
    )
  }

  const focusCell = (rowKey, col, record) => {
    setFocusedCell({ rowKey, col })
    if (record) selectRow(record)
    tableWrapRef.current?.focus()
  }

  const columns = useMemo(
    () => [
      {
        title: (
          <ResizableColumnTitle
            label="Tên công việc / Giai đoạn"
            tipKey="name"
            ariaLabel="Điều chỉnh độ rộng cột Tên công việc"
            onResizeStart={handleNameColumnResizeStart}
          />
        ),
        dataIndex: 'name',
        key: 'name',
        width: nameColumnWidth,
        ellipsis: true,
        onCell: (record) => ({
          className: isCellFocused(record.key, 'name') ? 'wbs-td-focused' : '',
          onClick: () => focusCell(record.key, 'name', record),
        }),
        render: (_, record) => {
          const wbsPrefix = wbsNumberMap.get(record.key)
          const noteTip = getNodeNoteTooltip(record)
          const isTaskRollup =
            (record.nodeType === NODE_TYPES.TASK || record.nodeType === NODE_TYPES.SUBTASK) &&
            record.isRollup
          const cell = (
            <div className={`wbs-name-cell summary ${nameClass(record.nodeType)}`}>
              {wbsPrefix ? (
                <span className="wbs-number-prefix" aria-hidden="true">
                  {wbsPrefix}
                </span>
              ) : null}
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
              {isTaskRollup && (
                <Tooltip title={formatRollupProgressTooltip(record)}>
                  <span className="wbs-rollup-badge">Tổng hợp</span>
                </Tooltip>
              )}
              <UpdateMark record={record} marks={updateMarks} />
              {renderRowActions(record)}
            </div>
          )
          if (!noteTip) return cell
          return (
            <Tooltip
              title={<div style={{ whiteSpace: 'pre-wrap', maxWidth: 360 }}>{noteTip}</div>}
              placement="topLeft"
              mouseEnterDelay={0.35}
            >
              {cell}
            </Tooltip>
          )
        },
      },
      {
        title: (
          <Tooltip title={tipTitle('staffing')} placement="top">
            <span className="wbs-col-header-tip">NS</span>
          </Tooltip>
        ),
        key: 'staffing',
        width: 56,
        align: 'center',
        ellipsis: true,
        render: (_, record) => {
          const isTask =
            record.nodeType === NODE_TYPES.TASK || record.nodeType === NODE_TYPES.SUBTASK
          if (!isTask) return null
          const label = formatStaffingHeadcountLabel(record.staffingSummary)
          const tooltip = formatStaffingTooltip(record.staffingSummary)
          if (!label) {
            return (
              <Tooltip title={tooltip}>
                <button
                  type="button"
                  className="wbs-staffing-link muted"
                  onClick={(e) => {
                    e.stopPropagation()
                    onOpenStaffing?.(record)
                  }}
                >
                  <TeamOutlined /> —
                </button>
              </Tooltip>
            )
          }
          return (
            <Tooltip title={tooltip}>
              <button
                type="button"
                className="wbs-staffing-link"
                onClick={(e) => {
                  e.stopPropagation()
                  onOpenStaffing?.(record)
                }}
              >
                {label}
              </button>
            </Tooltip>
          )
        },
      },
      {
        title: tipHeader('Bắt đầu', 'startDate'),
        dataIndex: 'startDate',
        key: 'startDate',
        width: 100,
        onCell: (record) => ({
          className: isCellFocused(record.key, 'startDate') ? 'wbs-td-focused' : '',
          onClick: () => focusCell(record.key, 'startDate', record),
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
        title: tipHeader('Kết thúc', 'finishDate'),
        dataIndex: 'finishDate',
        key: 'finishDate',
        width: 100,
        onCell: (record) => ({
          className: isCellFocused(record.key, 'finishDate') ? 'wbs-td-focused' : '',
          onClick: () => focusCell(record.key, 'finishDate', record),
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
        title: tipHeader('Số ngày', 'durationDays'),
        dataIndex: 'durationDays',
        key: 'durationDays',
        width: 58,
        align: 'center',
        render: (_, record) => (
          <span className="wbs-cell-readonly">{formatDurationDays(record.durationDays)}</span>
        ),
      },
      {
        title: tipHeader('Đã xong', 'progressPercent'),
        dataIndex: 'progressPercent',
        key: 'progressPercent',
        width: 72,
        align: 'center',
        onCell: (record) => ({
          className: [
            isCellFocused(record.key, 'progressPercent') ? 'wbs-td-focused' : '',
            `wbs-pct-td wbs-pct--${progressTone(record)}`,
          ].join(' '),
          onClick: () => focusCell(record.key, 'progressPercent', record),
        }),
        render: (_, record) => {
          const isRollupNode =
            record.nodeType === NODE_TYPES.PROJECT ||
            record.nodeType === NODE_TYPES.PHASE ||
            record.nodeType === NODE_TYPES.ITEM ||
            ((record.nodeType === NODE_TYPES.TASK || record.nodeType === NODE_TYPES.SUBTASK) &&
              record.isRollup)

          if (hasNoTasks(record)) {
            return (
              <Tooltip title="Chưa có công việc — thêm công việc để tính tiến độ">
                <span className="wbs-cell-readonly wbs-cell-muted">—</span>
              </Tooltip>
            )
          }

          const planLine = progressPlanLine(record)
          if (isRollupNode) {
            return (
              <Tooltip
                title={
                  <div style={{ whiteSpace: 'pre-wrap' }}>
                    {`${planLine}\n${formatRollupProgressTooltip(record)}`}
                  </div>
                }
              >
                <span className="wbs-cell-readonly wbs-pct is-rollup">
                  {record.progressPercent ?? 0}%
                </span>
              </Tooltip>
            )
          }

          return (
            <Tooltip title={planLine} mouseEnterDelay={0.4}>
              <span className="wbs-pct">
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
              </span>
            </Tooltip>
          )
        },
      },
      ...(showAdvancedMetrics
        ? [
            {
              title: tipHeader('So với lịch', 'scheduleVariance'),
              dataIndex: 'variancePercent',
              key: 'scheduleVariance',
              width: 110,
              align: 'center',
              render: (_, record) => {
                const { label, color } = formatScheduleVarianceSimple(record.variancePercent)
                return (
                  <Tooltip title={formatScheduleCompareTooltip(record)}>
                    <span className="wbs-cell-readonly" style={{ fontSize: 12, fontWeight: 600, color }}>
                      {label}
                    </span>
                  </Tooltip>
                )
              },
            },
            {
              title: tipHeader('Đường găng', 'criticalPath'),
              key: 'criticalPath',
              width: 100,
              align: 'center',
              render: (_, record) => {
                const { label, color } = formatCriticalPathSimple(record)
                return (
                  <span className="wbs-cell-readonly" style={{ fontSize: 12, fontWeight: 600, color }}>
                    {label}
                  </span>
                )
              },
            },
            {
              title: tipHeader('Δ', 'variancePercent'),
              dataIndex: 'variancePercent',
              key: 'variancePercent',
              width: 52,
              align: 'center',
              render: (_, record) => {
                const v = record.variancePercent ?? 0
                const color = v < 0 ? 'var(--c-tx-cf1322)' : v > 0 ? 'var(--c-tx-389e0d)' : '#8c8c8c'
                const label = v > 0 ? `+${v}` : `${v}`
                return (
                  <Tooltip title={formatScheduleCompareTooltip(record)}>
                    <span className="wbs-cell-readonly" style={{ fontSize: 12, fontWeight: 600, color }}>
                      {label}
                    </span>
                  </Tooltip>
                )
              },
            },
            {
              title: tipHeader('CTP', 'spi'),
              dataIndex: 'spi',
              key: 'spi',
              width: 52,
              align: 'center',
              render: (_, record) => {
                const spi = record.spi
                if (spi == null || Number.isNaN(Number(spi))) {
                  return <span className="wbs-cell-readonly" style={{ color: '#bfbfbf' }}>—</span>
                }
                const n = Number(spi)
                const color = n < 1 ? 'var(--c-tx-cf1322)' : n > 1 ? 'var(--c-tx-389e0d)' : 'var(--app-gray-8)'
                return (
                  <Tooltip title={formatScheduleCompareTooltip(record)}>
                    <span className="wbs-cell-readonly" style={{ fontSize: 12, fontWeight: 600, color }}>
                      {n.toFixed(2)}
                    </span>
                  </Tooltip>
                )
              },
            },
            {
              title: tipHeader('FT', 'totalFloat'),
              dataIndex: 'totalFloat',
              key: 'totalFloat',
              width: 48,
              align: 'center',
              render: (_, record) => {
                if (record.nodeType !== NODE_TYPES.TASK && record.nodeType !== NODE_TYPES.SUBTASK) {
                  return <span className="wbs-cell-readonly" style={{ color: '#bfbfbf' }}>—</span>
                }
                const v = record.totalFloat
                if (v == null) {
                  return <span className="wbs-cell-readonly" style={{ color: '#bfbfbf' }}>—</span>
                }
                const color = v <= 0 ? 'var(--c-tx-cf1322)' : 'var(--app-gray-8)'
                return (
                  <span className="wbs-cell-readonly" style={{ fontSize: 12, fontWeight: 600, color }}>
                    {v}
                  </span>
                )
              },
            },
            {
              title: tipHeader('FTD', 'freeFloat'),
              dataIndex: 'freeFloat',
              key: 'freeFloat',
              width: 48,
              align: 'center',
              render: (_, record) => {
                if (record.nodeType !== NODE_TYPES.TASK && record.nodeType !== NODE_TYPES.SUBTASK) {
                  return <span className="wbs-cell-readonly" style={{ color: '#bfbfbf' }}>—</span>
                }
                const v = record.freeFloat
                if (v == null) {
                  return <span className="wbs-cell-readonly" style={{ color: '#bfbfbf' }}>—</span>
                }
                const color = v <= 0 ? 'var(--c-tx-cf1322)' : 'var(--app-gray-8)'
                return (
                  <span className="wbs-cell-readonly" style={{ fontSize: 12, fontWeight: 600, color }}>
                    {v}
                  </span>
                )
              },
            },
          ]
        : []),
      {
        title: tipHeader('Còn lại', 'remainingDays'),
        dataIndex: 'remainingDays',
        key: 'remainingDays',
        width: 72,
        align: 'center',
        render: (_, record) => {
          const label = formatRemainingDays(record)
          const overdue = label === 'Quá hạn'
          return (
            <span className="wbs-cell-readonly" style={overdue ? { color: 'var(--c-tx-cf1322)' } : undefined}>
              {label}
            </span>
          )
        },
      },
      {
        title: tipHeader('Trạng thái', 'status'),
        dataIndex: 'status',
        key: 'status',
        width: 110,
        onCell: (record) => ({
          className: [
            isCellFocused(record.key, 'status') ? 'wbs-td-focused' : '',
            `wbs-status-td wbs-status--${hasNoTasks(record) ? 'empty' : STATUS_TONE[record.status] || 'neutral'}`,
          ].join(' '),
          onClick: () => focusCell(record.key, 'status', record),
        }),
        render: (_, record) => {
          const opts = statusOptionsFor(record.nodeType)
          if (hasNoTasks(record)) {
            return <span className="wbs-cell-readonly wbs-cell-muted">Chưa có công việc</span>
          }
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
    [canEditNode, onSaveNode, focusedCell, editSignal, isEditing, nameColumnWidth, handleNameColumnResizeStart, wbsNumberMap, onOpenStaffing, showAdvancedMetrics, selectRow, updateMarks]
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
          if (record.key === focusedCell.rowKey || record.key === selectedRowKey) {
            classes.push('wbs-row-active')
          }
          if (record.key === selectedRowKey) classes.push('wbs-row-selected')
          if (getNodeNoteTooltip(record)) classes.push('wbs-row-has-note')
          if (isFreshNode(record, updateMarks)) classes.push('wbs-row-fresh')
          return classes.join(' ')
        }}
        expandable={{
          expandedRowKeys,
          onExpandedRowsChange,
          indentSize: 16,
        }}
        scroll={{
          x:
            nameColumnWidth +
            (showAdvancedMetrics
              ? WBS_STATIC_COLUMNS_WIDTH_ADVANCED
              : WBS_STATIC_COLUMNS_WIDTH_BASE),
          y: tableScrollY,
        }}
      />
    </div>
  )
}

export default WbsTreeTable
