import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Drawer, Space } from 'antd'
import { ArrowLeftOutlined, FileExcelOutlined, FilePdfOutlined } from '@ant-design/icons'
import StaffingWbsTree from './StaffingWbsTree'
import StaffingTaskGrid from './StaffingTaskGrid'
import MobileStaffingTaskPicker from './MobileStaffingTaskPicker'
import StaffingReportExportModal from '../report/StaffingReportExportModal'
import {
  findFirstStaffingTask,
  findWbsNodeByEntityId,
} from './staffingUtils'
import { canEditTask } from '../permissions'
import StaffingConflictsBar, { useStaffingConflicts } from './StaffingConflicts'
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
  const treeNodes = useMemo(() => (root ? [root] : wbsTree), [root, wbsTree])

  const [selectedTaskId, setSelectedTaskId] = useState(null)
  const [selectedKey, setSelectedKey] = useState(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exportFormat, setExportFormat] = useState('pdf')
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 992px)').matches
  )
  const [mobileGridOpen, setMobileGridOpen] = useState(false)
  const [drawerHeight, setDrawerHeight] = useState(
    typeof window !== 'undefined' ? window.innerHeight : 800
  )

  const openExport = (fmt) => {
    setExportFormat(fmt)
    setExportOpen(true)
  }

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const media = window.matchMedia('(max-width: 992px)')
    setIsMobile(media.matches)
    const updateMobile = (e) => setIsMobile(e.matches)
    media.addEventListener('change', updateMobile)
    return () => media.removeEventListener('change', updateMobile)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const updateH = () => setDrawerHeight(window.innerHeight)
    window.addEventListener('resize', updateH)
    return () => window.removeEventListener('resize', updateH)
  }, [])

  useEffect(() => {
    if (focusTaskId) {
      const node = findWbsNodeByEntityId(treeNodes, focusTaskId)
      if (node) {
        setSelectedTaskId(node.entityId)
        setSelectedKey(node.key)
        if (isMobile) setMobileGridOpen(true)
      }
    }
  }, [focusTaskId, treeNodes, isMobile])

  useEffect(() => {
    if (isMobile) return
    if (selectedTaskId || focusTaskId) return
    if (!treeNodes.length) return
    const first = findFirstStaffingTask(treeNodes)
    if (first) {
      setSelectedTaskId(first.entityId)
      setSelectedKey(first.key)
    }
  }, [treeNodes, selectedTaskId, focusTaskId, isMobile])

  // wbsTree đổi sau mỗi lần lưu lưới → tải lại trùng lịch
  const { data: conflictData, conflictMapForTask } = useStaffingConflicts(projectId, wbsTree)

  const selectConflictTask = (taskId) => {
    const node = findWbsNodeByEntityId(treeNodes, taskId)
    if (!node) return
    setSelectedTaskId(node.entityId)
    setSelectedKey(node.key)
    if (isMobile) setMobileGridOpen(true)
  }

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
    if (isMobile) setMobileGridOpen(true)
  }

  if (!treeNodes.length) {
    return (
      <Alert
        type="info"
        showIcon
        message="Chưa có dữ liệu WBS"
        description="Thêm giai đoạn và công việc trên tab Bảng tiến độ trước."
      />
    )
  }

  return (
    <div className="project-staffing-tab">
      <div className="staffing-tab-toolbar">
        <Space wrap>
          <Button icon={<FilePdfOutlined />} onClick={() => openExport('pdf')} title="PDF nhân công">
            {!isMobile && 'PDF nhân công'}
          </Button>
          <Button icon={<FileExcelOutlined />} onClick={() => openExport('excel')} title="Excel nhân công">
            {!isMobile && 'Excel nhân công'}
          </Button>
        </Space>
      </div>

      <StaffingConflictsBar data={conflictData} onSelectTask={selectConflictTask} />

      {isMobile ? (
        <>
          <MobileStaffingTaskPicker
            treeNodes={treeNodes}
            selectedTaskId={selectedTaskId}
            focusTaskId={focusTaskId}
            onFocusHandled={onFocusTaskHandled}
            onSelectTask={handleSelectTask}
          />
          <Drawer
            open={mobileGridOpen}
            placement="bottom"
            height={drawerHeight}
            title={null}
            closable={false}
            className="staffing-mobile-grid-drawer"
            styles={{
              body: { padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
              header: { display: 'none', padding: 0 },
            }}
          >
            <div className="staffing-mobile-drawer-header">
              <Button
                type="text"
                icon={<ArrowLeftOutlined />}
                onClick={() => setMobileGridOpen(false)}
              >
                Quay lại danh sách
              </Button>
              {taskNode?.name && (
                <div className="staffing-mobile-drawer-task">{taskNode.name}</div>
              )}
            </div>
            <div style={{ flex: 1, overflow: 'auto', padding: '10px 12px 24px' }}>
              <StaffingTaskGrid
                taskNode={taskNode}
                taskRecord={taskRecord}
                projectId={projectId}
                users={users}
                canEdit={canEdit}
                conflictMap={conflictMapForTask(selectedTaskId)}
                onSaved={() => { onRefresh?.(); setMobileGridOpen(false) }}
                isMobile
              />
            </div>
          </Drawer>
        </>
      ) : (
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
              projectId={projectId}
              users={users}
              canEdit={canEdit}
              conflictMap={conflictMapForTask(selectedTaskId)}
              onSaved={onRefresh}
            />
          </main>
        </div>
      )}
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
