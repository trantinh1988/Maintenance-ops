import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Checkbox, Space, Tooltip, message } from 'antd'
import {
  PlusOutlined,
  ExpandAltOutlined,
  ShrinkOutlined,
} from '@ant-design/icons'
import { collectExpandableKeys } from './buildWbsTree'
import {
  collectOverviewExpandKeys,
  readStoredGanttViewMode,
  writeStoredGanttViewMode,
} from './ganttViewMode'
import WbsTreeTable from './WbsTreeTable'
import GanttPanel from './GanttPanel'
import SplitPane from './SplitPane'
import useScrollSync from './useScrollSync'
import { NODE_TYPES } from './buildWbsTree'
import { buildSyncedTaskPatch } from './taskStatusProgress'
import { canEditTask } from '../permissions'
import { assertEndDateNotBeforeStart } from '../utils/dateRangeValidation'
import ScheduleModeToggle from './ScheduleModeToggle'
import BaselineToolbar from './BaselineToolbar'
import MobileProjectWorkspace from './MobileProjectWorkspace'
import {
  readStoredWbsAdvancedMetrics,
  writeStoredWbsAdvancedMetrics,
} from './wbsScheduleMetrics'
import { WBS_FILTERS, buildMatcher, countByFilter, filterWbsTree } from './wbsFilter'
import { freshCountByKey } from './taskUpdates'
import '../projectWorkspace.css'

/** Hàng nút lọc nhanh (kèm số công việc) — dùng chung desktop / mobile */
const WbsFilterBar = ({ value, counts, onChange }) => (
  <div className="wbs-filter-bar" role="toolbar" aria-label="Lọc công việc">
    {WBS_FILTERS.map((f) => {
      const n = counts?.[f.key] ?? 0
      if (f.key !== 'all' && f.key !== value && !n) return null
      return (
        <button
          key={f.key}
          type="button"
          className={`wbs-filter-chip${value === f.key ? ' is-active' : ''}${f.tone ? ` is-${f.tone}` : ''}`}
          aria-pressed={value === f.key}
          onClick={() => onChange?.(f.key)}
        >
          {f.label}
          <span className="wbs-filter-count">{n}</span>
        </button>
      )
    })}
  </div>
)

const DATE_FIELDS = new Set(['start_date', 'planned_end_date', 'due_date'])

const findNodeByKey = (nodes, key) => {
  if (!key) return null
  for (const node of nodes || []) {
    if (node.key === key) return node
    const found = findNodeByKey(node.children, key)
    if (found) return found
  }
  return null
}

const ProjectWorkspace = ({
  project,
  phases,
  treeData: treeDataProp,
  scheduleDependencies = [],
  access,
  userId,
  userIds = [],
  overview = null,
  freshIds = null,
  onMarkUpdatesSeen,
  taskFilter = 'all',
  onTaskFilterChange,
  onRefresh,
  onOpenPhaseModal,
  onOpenItemModal,
  onOpenTaskModal,
  onDeleteTask,
  onDeleteItem,
  onDeletePhase,
  onSavePhase,
  onSaveItem,
  onSaveTask,
  onScheduleDateChange,
  onScheduleModeChange,
  onOpenStaffing,
}) => {
  const leftScrollRef = useRef(null)
  const rightScrollRef = useRef(null)
  useScrollSync(leftScrollRef, rightScrollRef)

  const fullTree = useMemo(() => {
    if (treeDataProp?.length) return treeDataProp
    return []
  }, [treeDataProp])

  const filterCtx = useMemo(() => ({ userIds, overview, freshIds }), [userIds, overview, freshIds])
  const filterCounts = useMemo(() => countByFilter(fullTree, filterCtx), [fullTree, filterCtx])
  const filterActive = taskFilter && taskFilter !== 'all'
  const treeData = useMemo(() => {
    if (!filterActive) return fullTree
    return filterWbsTree(fullTree, buildMatcher(taskFilter, filterCtx)).tree
  }, [fullTree, filterActive, taskFilter, filterCtx])

  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === 'undefined') return false
    return window.matchMedia('(max-width: 768px)').matches
  })

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const media = window.matchMedia('(max-width: 768px)')
    const onChange = (event) => setIsMobile(event.matches)
    setIsMobile(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const allExpandableKeys = useMemo(() => collectExpandableKeys(treeData), [treeData])
  const [expandedRowKeys, setExpandedRowKeys] = useState([])
  const [ganttViewMode, setGanttViewMode] = useState(readStoredGanttViewMode)
  const [showAdvancedMetrics, setShowAdvancedMetrics] = useState(readStoredWbsAdvancedMetrics)
  const [selectedRowKey, setSelectedRowKey] = useState(null)
  const initialized = useRef(false)

  const selectedNode = useMemo(
    () => findNodeByKey(treeData, selectedRowKey),
    [treeData, selectedRowKey]
  )

  const handleSelectRow = useCallback((node) => {
    if (!node || node.nodeType === NODE_TYPES.PROJECT || node.nodeType === NODE_TYPES.VIRTUAL) {
      setSelectedRowKey(null)
      return
    }
    setSelectedRowKey(node.key)
  }, [])

  useEffect(() => {
    if (treeData.length && !initialized.current) {
      const mode = readStoredGanttViewMode()
      setGanttViewMode(mode)
      setExpandedRowKeys(
        mode === 'overview'
          ? collectOverviewExpandKeys(treeData)
          : collectExpandableKeys(treeData)
      )
      initialized.current = true
    }
  }, [treeData])

  // Đang lọc: mở hết nhánh còn lại để thấy ngay công việc khớp; bỏ lọc: trả về chế độ xem đã chọn
  const prevFilterRef = useRef(taskFilter)
  useEffect(() => {
    if (filterActive) {
      setExpandedRowKeys(collectExpandableKeys(treeData))
    } else if (prevFilterRef.current && prevFilterRef.current !== 'all') {
      setExpandedRowKeys(
        ganttViewMode === 'overview' ? collectOverviewExpandKeys(treeData) : collectExpandableKeys(treeData)
      )
    }
    prevFilterRef.current = taskFilter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskFilter, filterActive, treeData])

  const freshCount = filterCounts.fresh || 0
  const freshByKey = useMemo(() => freshCountByKey(treeData, freshIds || new Set()), [treeData, freshIds])
  /** Đánh dấu «mới cập nhật» trên từng dòng: cập nhật gần nhất theo công việc + tập việc mới */
  const updateMarks = useMemo(
    () => ({ updates: overview?.task_updates || {}, freshIds: freshIds || new Set(), freshByKey }),
    [overview?.task_updates, freshIds, freshByKey],
  )

  const filterBar = (
    <>
      <WbsFilterBar value={taskFilter || 'all'} counts={filterCounts} onChange={onTaskFilterChange} />
      {freshCount > 0 && (
        <div className="wbs-fresh-note">
          <span className="wbs-fresh-dot" aria-hidden />
          <span>
            {freshCount} công việc có cập nhật mới từ người làm kể từ lần bạn xem trước
            (ảnh, ghi chú, tiến độ). Rê chuột vào chấm xanh để xem ai cập nhật gì.
          </span>
          {taskFilter !== 'fresh' && (
            <button type="button" onClick={() => onTaskFilterChange?.('fresh')}>Chỉ xem việc mới</button>
          )}
          <button type="button" onClick={() => { onMarkUpdatesSeen?.(); if (taskFilter === 'fresh') onTaskFilterChange?.('all') }}>
            Đánh dấu đã xem
          </button>
        </div>
      )}
    </>
  )

  const canEditNode = useCallback(
    (node) => {
      if (access?.isObserver) return false
      if (node.nodeType === NODE_TYPES.PROJECT || node.nodeType === NODE_TYPES.VIRTUAL) return false
      if (node.nodeType === NODE_TYPES.PHASE || node.nodeType === NODE_TYPES.ITEM) {
        return access?.canEditProject
      }
      if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
        return canEditTask(access, node.raw, userId)
      }
      return false
    },
    [access, userId]
  )

  const handleSaveNode = useCallback(
    async (node, field, value) => {
      try {
        const isDateField = DATE_FIELDS.has(field)
        if (isDateField) {
          const isTask =
            node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
          const nextStart = field === 'start_date' ? value : node.startDate
          const nextEnd = field === 'start_date' ? node.finishDate : value
          const endLabel = isTask
            ? 'Hạn hoàn thành không được nhỏ hơn ngày bắt đầu'
            : 'Ngày kết thúc không được nhỏ hơn ngày bắt đầu'
          if (!assertEndDateNotBeforeStart(nextStart, nextEnd, endLabel)) {
            const err = new Error('invalid_date_range')
            err.code = 'invalid_date_range'
            throw err
          }
        }
        if (isDateField && project?.schedule_mode === 'auto' && onScheduleDateChange) {
          const handled = await onScheduleDateChange(node, field, value)
          if (handled) return
        }

        if (node.nodeType === NODE_TYPES.PHASE) {
          await onSavePhase?.(node.entityId, { [field]: value })
        } else if (node.nodeType === NODE_TYPES.ITEM) {
          await onSaveItem?.(node.entityId, { [field]: value })
        } else if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
          const patch = buildSyncedTaskPatch(node, field, value)
          await onSaveTask?.(node.entityId, patch)
        } else {
          return
        }
        // Tasks normally refresh via debounced patch callback; date cells need an
        // immediate refresh so Bắt đầu/Kết thúc reflect the saved value.
        if (
          node.nodeType !== NODE_TYPES.TASK &&
          node.nodeType !== NODE_TYPES.SUBTASK
        ) {
          await onRefresh?.()
        } else if (isDateField) {
          await onRefresh?.()
        }
        message.success('Đã cập nhật')
      } catch (error) {
        if (error?.code === 'invalid_date_range') throw error
        message.error('Không cập nhật được')
        throw error
      }
    },
    [onSavePhase, onSaveItem, onSaveTask, onRefresh, onScheduleDateChange, project?.schedule_mode]
  )

  const handleGanttDateChange = useCallback(
    async (node, { startDate, finishDate, dragMode }) => {
      if (!canEditNode(node)) return

      const finishField =
        node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK
          ? 'due_date'
          : 'planned_end_date'

      const startChanged = startDate !== node.startDate
      const finishChanged = finishDate !== node.finishDate
      if (!startChanged && !finishChanged) return

      try {
        if (project?.schedule_mode === 'auto' && onScheduleDateChange) {
          const field = dragMode === 'resize-end' ? finishField : 'start_date'
          const value = field === 'start_date' ? startDate : finishDate
          const handled = await onScheduleDateChange(node, field, value)
          if (handled) return
        }

        if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
          const patch = {}
          if (startChanged) patch.start_date = startDate
          if (finishChanged) patch[finishField] = finishDate
          await onSaveTask?.(node.entityId, patch)
        }
        message.success('Đã cập nhật lịch')
      } catch {
        message.error('Không cập nhật được lịch')
      }
    },
    [
      canEditNode,
      onSaveTask,
      onScheduleDateChange,
      project?.schedule_mode,
    ]
  )

  const handleSelectNode = useCallback(
    (node) => {
      if (node.nodeType === NODE_TYPES.PROJECT) return
      if (node.nodeType === NODE_TYPES.PHASE) onOpenPhaseModal?.(node.raw)
      else if (node.nodeType === NODE_TYPES.ITEM && node.entityId) onOpenItemModal?.(node.phaseId, node.raw)
      else if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
        onOpenTaskModal?.(node.raw)
      }
    },
    [onOpenPhaseModal, onOpenItemModal, onOpenTaskModal]
  )

  const handleAddChild = useCallback(
    (node) => {
      if (node.nodeType === NODE_TYPES.PHASE) {
        onOpenItemModal?.(node.entityId || node.phaseId)
      } else if (node.nodeType === NODE_TYPES.ITEM) {
        onOpenTaskModal?.(null, null, { phase: node.phaseId, item: node.entityId })
      } else if (node.nodeType === NODE_TYPES.TASK) {
        onOpenTaskModal?.(null, node.raw)
      }
    },
    [onOpenItemModal, onOpenTaskModal]
  )

  const handleDeleteNode = useCallback(
    async (node) => {
      try {
        if (node.nodeType === NODE_TYPES.PHASE && node.entityId) {
          await onDeletePhase?.(node.entityId)
        } else if (node.nodeType === NODE_TYPES.ITEM && node.entityId) {
          await onDeleteItem?.(node.entityId)
        } else if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
          await onDeleteTask?.(node.entityId)
        }
      } catch {
        /* thông báo lỗi đã xử lý ở ProjectDetail */
      }
    },
    [onDeletePhase, onDeleteTask, onDeleteItem]
  )

  const expandAll = () => {
    setGanttViewMode('detail')
    writeStoredGanttViewMode('detail')
    setExpandedRowKeys(allExpandableKeys)
  }
  const collapseAll = () => {
    setGanttViewMode('overview')
    writeStoredGanttViewMode('overview')
    setExpandedRowKeys(collectOverviewExpandKeys(treeData))
  }

  const handleGanttViewModeChange = useCallback(
    (mode) => {
      setGanttViewMode(mode)
      writeStoredGanttViewMode(mode)
      setExpandedRowKeys(
        mode === 'overview'
          ? collectOverviewExpandKeys(treeData)
          : allExpandableKeys
      )
    },
    [treeData, allExpandableKeys]
  )

  return (
    <div className="project-workspace">
      {filterBar}
      {filterActive && treeData.length === 0 && (
        <div className="wbs-filter-empty">
          Không có công việc nào khớp bộ lọc.{' '}
          <button type="button" onClick={() => onTaskFilterChange?.('all')}>Xem tất cả</button>
        </div>
      )}
      {isMobile ? (
        <MobileProjectWorkspace
          project={project}
          phases={phases}
          treeData={treeData}
          access={access}
          userId={userId}
          canEditNode={canEditNode}
          onOpenPhaseModal={onOpenPhaseModal}
          onOpenItemModal={onOpenItemModal}
          onOpenTaskModal={onOpenTaskModal}
          onDeleteNode={handleDeleteNode}
          onEditNode={handleSelectNode}
          onAddChild={handleAddChild}
          onSaveTask={onSaveTask}
          onScheduleModeChange={onScheduleModeChange}
          showAdvancedMetrics={showAdvancedMetrics}
          updateMarks={updateMarks}
          onShowAdvancedMetricsChange={(next) => {
            setShowAdvancedMetrics(next)
            writeStoredWbsAdvancedMetrics(next)
          }}
        />
      ) : (
        <>
          <div className="project-workspace-toolbar">
            <Space wrap size={4}>
              {access?.canEditProject && (
                <>
                  <Button size="small" icon={<PlusOutlined />} onClick={() => onOpenPhaseModal?.()}>
                    Giai đoạn
                  </Button>
                  <Tooltip
                    title={
                      selectedNode?.nodeType === NODE_TYPES.PHASE
                        ? `Thêm hạng mục vào «${selectedNode.name}»`
                        : 'Chọn một giai đoạn trên bảng trước'
                    }
                  >
                    <Button
                      size="small"
                      icon={<PlusOutlined />}
                      onClick={() => {
                        if (selectedNode?.nodeType === NODE_TYPES.PHASE) {
                          onOpenItemModal?.(selectedNode.entityId || selectedNode.phaseId)
                          return
                        }
                        message.warning('Chọn một giai đoạn trên bảng trước khi thêm hạng mục')
                      }}
                    >
                      Hạng mục
                    </Button>
                  </Tooltip>
                </>
              )}
              {(access?.canEditProject || access?.role === 'member') && (
                <Tooltip
                  title={
                    selectedNode?.nodeType === NODE_TYPES.ITEM
                      ? `Thêm công việc vào «${selectedNode.name}»`
                      : 'Chọn một hạng mục trên bảng trước'
                  }
                >
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      if (selectedNode?.nodeType === NODE_TYPES.ITEM) {
                        onOpenTaskModal?.(null, null, {
                          phase: selectedNode.phaseId,
                          item: selectedNode.entityId,
                        })
                        return
                      }
                      message.warning('Chọn một hạng mục trên bảng trước khi thêm công việc')
                    }}
                  >
                    Công việc
                  </Button>
                </Tooltip>
              )}
              <Button size="small" icon={<ExpandAltOutlined />} onClick={expandAll}>
                Mở rộng
              </Button>
              <Button size="small" icon={<ShrinkOutlined />} onClick={collapseAll}>
                Thu gọn
              </Button>
              <Tooltip title="Hiện thêm cột cho người lập kế hoạch: So với lịch, Đường găng, Δ, CTP (chỉ số tiến độ), FT / FTD (ngày được trễ).">
                <Checkbox
                  checked={showAdvancedMetrics}
                  onChange={(e) => {
                    const next = e.target.checked
                    setShowAdvancedMetrics(next)
                    writeStoredWbsAdvancedMetrics(next)
                  }}
                >
                  Chỉ số nâng cao
                </Checkbox>
              </Tooltip>
              {access?.canEditProject && (
                <>
                  <ScheduleModeToggle
                    value={project?.schedule_mode}
                    disabled={!access?.canEditProject}
                    onChange={onScheduleModeChange}
                  />
                  <BaselineToolbar
                    projectId={project?.id}
                    activeBaselineId={project?.active_baseline_id}
                    canEdit={!!access?.canEditProject}
                    onChanged={onRefresh}
                  />
                </>
              )}
            </Space>
          </div>
          <SplitPane
            defaultRatio={0.48}
            left={
              <WbsTreeTable
                treeData={treeData}
                expandedRowKeys={expandedRowKeys}
                onExpandedRowsChange={setExpandedRowKeys}
                scrollRef={leftScrollRef}
                canEditNode={canEditNode}
                onSaveNode={handleSaveNode}
                onDeleteNode={handleDeleteNode}
                onEditNode={handleSelectNode}
                onAddChild={handleAddChild}
                onOpenStaffing={onOpenStaffing}
                onSelectRow={handleSelectRow}
                selectedRowKey={selectedRowKey}
                showAdvancedMetrics={showAdvancedMetrics}
                updateMarks={updateMarks}
              />
            }
            right={
              <GanttPanel
                treeData={treeData}
                project={project}
                expandedRowKeys={expandedRowKeys}
                scrollRef={rightScrollRef}
                onSelectNode={handleSelectNode}
                canEditNode={canEditNode}
                onGanttDateChange={handleGanttDateChange}
                onOpenStaffing={onOpenStaffing}
                viewMode={ganttViewMode}
                onViewModeChange={handleGanttViewModeChange}
                dependencies={scheduleDependencies}
              />
            }
          />
        </>
      )}
    </div>
  )
}

export default ProjectWorkspace
