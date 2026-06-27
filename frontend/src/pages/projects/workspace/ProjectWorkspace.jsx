import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button, Space, message } from 'antd'
import {
  PlusOutlined,
  ExpandAltOutlined,
  ShrinkOutlined,
} from '@ant-design/icons'
import { collectExpandableKeys } from './buildWbsTree'
import WbsTreeTable from './WbsTreeTable'
import GanttPanel from './GanttPanel'
import SplitPane from './SplitPane'
import useScrollSync from './useScrollSync'
import { NODE_TYPES } from './buildWbsTree'
import { buildSyncedTaskPatch } from './taskStatusProgress'
import { canEditTask } from '../permissions'
import ScheduleModeToggle from './ScheduleModeToggle'
import DependencyLinkModal from './DependencyLinkModal'
import BaselineModal from './BaselineModal'
import '../projectWorkspace.css'

const DATE_FIELDS = new Set(['start_date', 'planned_end_date', 'due_date'])

const ProjectWorkspace = ({
  project,
  phases,
  tasks,
  users,
  treeData: treeDataProp,
  access,
  userId,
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
  onSyncTaskAssignees,
  onScheduleDateChange,
  onScheduleModeChange,
  scheduleDependencies = [],
}) => {
  const leftScrollRef = useRef(null)
  const rightScrollRef = useRef(null)
  const [dependencyModalOpen, setDependencyModalOpen] = useState(false)
  const [baselineModalOpen, setBaselineModalOpen] = useState(false)
  useScrollSync(leftScrollRef, rightScrollRef)

  const treeData = useMemo(() => {
    if (treeDataProp?.length) return treeDataProp
    return []
  }, [treeDataProp])

  const allExpandableKeys = useMemo(() => collectExpandableKeys(treeData), [treeData])
  const [expandedRowKeys, setExpandedRowKeys] = useState([])
  const initialized = useRef(false)

  useEffect(() => {
    if (treeData.length && !initialized.current) {
      setExpandedRowKeys(collectExpandableKeys(treeData))
      initialized.current = true
    }
  }, [treeData])

  const userOptions = useMemo(
    () => users.map((u) => ({ value: u.id, label: u.full_name || u.username })),
    [users]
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
        if (isDateField && project?.schedule_mode === 'auto' && onScheduleDateChange) {
          const handled = await onScheduleDateChange(node, field, value)
          if (handled) return
        }

        if (node.nodeType === NODE_TYPES.PHASE) {
          await onSavePhase?.(node.entityId, { [field]: value })
        } else if (node.nodeType === NODE_TYPES.ITEM) {
          await onSaveItem?.(node.entityId, { [field]: value })
        } else if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) {
          if (field === 'assignee_ids') {
            await onSyncTaskAssignees?.(node.entityId, value)
            await onRefresh?.()
          } else {
            const patch = buildSyncedTaskPatch(node, field, value)
            await onSaveTask?.(node.entityId, patch)
          }
        } else {
          return
        }
        if (node.nodeType !== NODE_TYPES.TASK && node.nodeType !== NODE_TYPES.SUBTASK) {
          await onRefresh?.()
        }
        message.success('Đã cập nhật')
      } catch {
        message.error('Không cập nhật được')
      }
    },
    [onSavePhase, onSaveItem, onSaveTask, onSyncTaskAssignees, onRefresh, onScheduleDateChange, project?.schedule_mode]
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

  const expandAll = () => setExpandedRowKeys(allExpandableKeys)
  const collapseAll = () => setExpandedRowKeys([treeData[0]?.key].filter(Boolean))

  return (
    <div className="project-workspace">
      <div className="project-workspace-toolbar">
        <Space wrap size={4}>
          {access?.canEditProject && (
            <>
              <Button size="small" icon={<PlusOutlined />} onClick={() => onOpenPhaseModal?.()}>
                Giai đoạn
              </Button>
              <Button
                size="small"
                icon={<PlusOutlined />}
                onClick={() => {
                  const firstPhase = phases[0]
                  if (firstPhase) onOpenItemModal?.(firstPhase.id)
                  else message.warning('Thêm giai đoạn trước')
                }}
              >
                Hạng mục
              </Button>
            </>
          )}
          {(access?.canEditProject || access?.role === 'member') && (
            <Button size="small" icon={<PlusOutlined />} onClick={() => onOpenTaskModal?.()}>
              Công việc
            </Button>
          )}
          <Button size="small" icon={<ExpandAltOutlined />} onClick={expandAll}>
            Mở rộng
          </Button>
          <Button size="small" icon={<ShrinkOutlined />} onClick={collapseAll}>
            Thu gọn
          </Button>
          {access?.canEditProject && (
            <>
              <ScheduleModeToggle
                value={project?.schedule_mode}
                disabled={!access?.canEditProject}
                onChange={onScheduleModeChange}
              />
              <Button size="small" onClick={() => setDependencyModalOpen(true)}>
                Liên kết FS
              </Button>
              <Button size="small" onClick={() => setBaselineModalOpen(true)}>
                Baseline / CPM
              </Button>
            </>
          )}
        </Space>
      </div>
      <BaselineModal
        open={baselineModalOpen}
        projectId={project?.id}
        activeBaselineId={project?.active_baseline}
        onClose={() => setBaselineModalOpen(false)}
        onChanged={onRefresh}
      />
      <DependencyLinkModal
        open={dependencyModalOpen}
        projectId={project?.id}
        treeData={treeData}
        onClose={() => setDependencyModalOpen(false)}
        onCreated={onRefresh}
      />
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
            userOptions={userOptions}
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
            dependencies={scheduleDependencies}
          />
        }
      />
    </div>
  )
}

export default ProjectWorkspace
