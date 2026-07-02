import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Space } from 'antd'
import { FileExcelOutlined, FilePdfOutlined } from '@ant-design/icons'
import StaffingWbsTree from './StaffingWbsTree'
import StaffingTaskGrid from './StaffingTaskGrid'
import StaffingReportExportModal from '../report/StaffingReportExportModal'
import {
  findFirstStaffingTask,
  findWbsNodeByEntityId,
} from './staffingUtils'
import { canEditTask } from '../permissions'
import './projectStaffing.css'

const ProjectStaffingTab = ({
  projectId,
  project,
  phases = [],
  wbsTree = [],
  tasks = [],
  users = [],
  access,
  userId,
  focusTaskId,
  onFocusTaskHandled,
  onRefresh,
}) => {
  const root = wbsTree[0]
  const treeNodes = root ? [root] : wbsTree

  const [selectedTaskId, setSelectedTaskId] = useState(null)
  const [selectedKey, setSelectedKey] = useState(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState('pdf')

  const openExport = (fmt) => {
    setExportFormat(fmt)
    setExportOpen(true)
  }

  useEffect(() => {
    if (focusTaskId) {
      const node = findWbsNodeByEntityId(treeNodes, focusTaskId)
      if (node) {
        setSelectedTaskId(node.entityId)
        setSelectedKey(node.key)
      }
      onFocusTaskHandled?.()
    }
  }, [focusTaskId, treeNodes, onFocusTaskHandled])

  useEffect(() => {
    if (selectedTaskId || focusTaskId) return
    if (!treeNodes.length) return
    const first = findFirstStaffingTask(treeNodes)
    if (first) {
      setSelectedTaskId(first.entityId)
      setSelectedKey(first.key)
    }
  }, [treeNodes, selectedTaskId, focusTaskId])

  const taskNode = useMemo(
    () => findWbsNodeByEntityId(treeNodes, selectedTaskId),
    [treeNodes, selectedTaskId]
  )

  const taskRecord = useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) || taskNode?.raw || null,
    [tasks, selectedTaskId, taskNode]
  )

  const canEdit = taskRecord
    ? canEditTask(access, taskRecord, userId)
    : Boolean(access?.canEditProject)

  const handleSelectTask = (entityId, key) => {
    setSelectedTaskId(entityId)
    setSelectedKey(key)
  }

  if (!treeNodes.length) {
    return (
      <Alert
        type="info"
        showIcon
        message="Chưa có dữ liệu WBS"
        description="Thêm giai đoạn và công việc trên tab Workspace trước."
      />
    )
  }

  return (
    <div className="project-staffing-tab">
      <div className="staffing-tab-toolbar">
        <Space wrap>
          <Button icon={<FilePdfOutlined />} onClick={() => openExport('pdf')}>
            PDF nhân công
          </Button>
          <Button icon={<FileExcelOutlined />} onClick={() => openExport('excel')}>
            Excel nhân công
          </Button>
        </Space>
      </div>
      <div className="staffing-tab-layout">
        <aside className="staffing-tab-sidebar">
          <div className="staffing-sidebar-title">Cây WBS</div>
          <StaffingWbsTree
            treeData={treeNodes}
            selectedKey={selectedKey}
            onSelectTask={handleSelectTask}
          />
        </aside>
        <main className="staffing-tab-main">
          <StaffingTaskGrid
            taskNode={taskNode}
            taskRecord={taskRecord}
            users={users}
            canEdit={canEdit}
            onSaved={onRefresh}
          />
        </main>
      </div>
      <StaffingReportExportModal
        open={exportOpen}
        projectId={projectId}
        projectName={project?.name}
        projectStartDate={project?.start_date}
        projectPlannedEndDate={project?.planned_end_date}
        phases={phases}
        users={users}
        contextTaskId={selectedTaskId}
        contextTaskName={taskNode?.name || taskRecord?.name}
        initialFormat={exportFormat}
        onClose={() => setExportOpen(false)}
      />
    </div>
  )
}

export default ProjectStaffingTab
