import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Drawer,
  Dropdown,
  Input,
  InputNumber,
  Slider,
  Space,
  message,
} from 'antd'
import {
  PlusOutlined,
  SearchOutlined,
  MoreOutlined,
  CloseOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { NODE_TYPES } from './buildWbsTree'
import { TASK_STATUS_OPTIONS, getOptionLabel } from '../constants'
import MobileProgressTree from './MobileProgressTree'

const PROGRESS_PRESETS = [0, 25, 50, 75, 100]

const isTaskNode = (node) => (
  node?.nodeType === NODE_TYPES.TASK || node?.nodeType === NODE_TYPES.SUBTASK
)

const normalizeText = (value) => (value || '').toString().toLowerCase().trim()

const cloneWithFilteredChildren = (node, children) => ({
  ...node,
  children,
})

const filterTreeBySearch = (nodes, query) => {
  const needle = normalizeText(query)
  if (!needle) return nodes

  const walk = (list = []) => list.reduce((acc, node) => {
    const filteredChildren = walk(node.children || [])
    const textOk = normalizeText(node.name).includes(needle)
    if (textOk || filteredChildren.length > 0) {
      acc.push(cloneWithFilteredChildren(node, filteredChildren))
    }
    return acc
  }, [])

  return walk(nodes)
}

const countNodes = (nodes) => {
  let phase = 0
  let item = 0
  let task = 0
  const walk = (list = []) => {
    list.forEach((node) => {
      if (node.nodeType === NODE_TYPES.PHASE) phase += 1
      else if (node.nodeType === NODE_TYPES.ITEM) item += 1
      else if (isTaskNode(node)) task += 1
      walk(node.children || [])
    })
  }
  walk(nodes)
  return { phase, item, task }
}

const MobileProjectWorkspace = ({
  project,
  treeData,
  access,
  canEditNode,
  onOpenPhaseModal,
  onOpenItemModal,
  onDeleteNode,
  onEditNode,
  onAddChild,
  onSaveTask,
  onScheduleModeChange,
  showAdvancedMetrics = false,
  updateMarks = null,
  onShowAdvancedMetricsChange,
}) => {
  const [searchValue, setSearchValue] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [nav, setNav] = useState({
    level: 'phases',
    phaseNode: null,
    itemNode: null,
    phaseName: null,
    itemName: null,
  })
  const [progressModal, setProgressModal] = useState({
    open: false,
    node: null,
    value: 0,
    saving: false,
  })
  const progressTreeRef = useRef(null)
  const deleteTimersRef = useRef(new Map())

  useEffect(() => () => {
    deleteTimersRef.current.forEach((timerId) => clearTimeout(timerId))
    deleteTimersRef.current.clear()
  }, [])

  const rootChildren = useMemo(() => {
    if (!treeData?.length) return []
    if (treeData[0]?.nodeType === NODE_TYPES.PROJECT) return treeData[0].children || []
    return treeData
  }, [treeData])

  const filteredNodes = useMemo(
    () => filterTreeBySearch(rootChildren, searchValue),
    [rootChildren, searchValue],
  )

  const totalStats = useMemo(() => countNodes(filteredNodes), [filteredNodes])

  const handleNavChange = useCallback((next) => {
    setNav(next)
  }, [])

  const queueDeleteWithUndo = (node) => {
    const key = `undo-delete-${node.key}-${Date.now()}`
    const timerId = setTimeout(async () => {
      try {
        await onDeleteNode(node)
      } catch {
        // Error toast handled upstream.
      } finally {
        deleteTimersRef.current.delete(key)
      }
    }, 5000)

    deleteTimersRef.current.set(key, timerId)

    message.open({
      key,
      duration: 5,
      content: (
        <Space>
          <span>Đã đưa {node.name} vào hàng chờ xóa</span>
          <Button
            type="link"
            size="small"
            onClick={() => {
              const pending = deleteTimersRef.current.get(key)
              if (pending) {
                clearTimeout(pending)
                deleteTimersRef.current.delete(key)
              }
              message.destroy(key)
              message.info('Đã hoàn tác xóa')
            }}
          >
            Hoàn tác
          </Button>
        </Space>
      ),
    })
  }

  const openProgressEditor = (node) => {
    setProgressModal({
      open: true,
      node,
      value: node.progressPercent || 0,
      saving: false,
    })
  }

  const saveProgress = async (nextValue) => {
    if (!progressModal.node?.entityId) return
    const value = nextValue == null ? progressModal.value : nextValue
    setProgressModal((prev) => ({ ...prev, saving: true, value }))
    try {
      await onSaveTask(progressModal.node.entityId, { progress_percent: value })
      message.success('Đã cập nhật tiến độ')
      setProgressModal({ open: false, node: null, value: 0, saving: false })
    } catch {
      message.error('Không cập nhật được tiến độ')
      setProgressModal((prev) => ({ ...prev, saving: false }))
    }
  }

  const fabAction = useMemo(() => {
    if (nav.level === 'items' && nav.phaseNode && access?.canEditProject) {
      return {
        label: 'Thêm hạng mục',
        onClick: () => onAddChild?.(nav.phaseNode),
      }
    }
    if (nav.level === 'tasks' && nav.itemNode && (access?.canEditProject || access?.role === 'member')) {
      return {
        label: 'Thêm công việc',
        onClick: () => onAddChild?.(nav.itemNode),
      }
    }
    if (access?.canEditProject) {
      return {
        label: 'Thêm giai đoạn',
        onClick: () => onOpenPhaseModal?.(),
      }
    }
    return null
  }, [nav, access, onAddChild, onOpenPhaseModal])

  const overflowItems = useMemo(() => {
    const items = [
      {
        key: 'search',
        label: showSearch ? 'Ẩn tìm kiếm' : 'Tìm kiếm',
        icon: <SearchOutlined />,
        onClick: () => setShowSearch((v) => !v),
      },
      {
        key: 'kt',
        label: showAdvancedMetrics ? 'Ẩn chỉ số nâng cao' : 'Hiện chỉ số nâng cao',
        onClick: () => onShowAdvancedMetricsChange?.(!showAdvancedMetrics),
      },
    ]
    if (access?.canEditProject) {
      items.push({
        key: 'schedule',
        label: project?.schedule_mode === 'auto' ? 'Chuyển lịch thủ công' : 'Chuyển lịch tự động',
        onClick: () => onScheduleModeChange?.(project?.schedule_mode === 'auto' ? 'manual' : 'auto'),
      })
      items.push({
        key: 'phase',
        label: 'Thêm giai đoạn',
        onClick: () => onOpenPhaseModal?.(),
      })
      if (nav.phaseNode) {
        items.push({
          key: 'item',
          label: `Thêm hạng mục vào «${nav.phaseName}»`,
          onClick: () => onOpenItemModal?.(nav.phaseNode.entityId || nav.phaseNode.phaseId),
        })
      }
      if (nav.itemNode) {
        items.push({
          key: 'task',
          label: `Thêm công việc vào «${nav.itemName}»`,
          onClick: () => onAddChild?.(nav.itemNode),
        })
      }
    } else if (access?.role === 'member' && nav.itemNode) {
      items.push({
        key: 'task',
        label: `Thêm công việc vào «${nav.itemName}»`,
        onClick: () => onAddChild?.(nav.itemNode),
      })
    }
    return items
  }, [
    showSearch,
    showAdvancedMetrics,
    onShowAdvancedMetricsChange,
    access,
    nav,
    project?.schedule_mode,
    onScheduleModeChange,
    onOpenPhaseModal,
    onOpenItemModal,
    onAddChild,
  ])

  return (
    <div className="project-mobile-workspace mpm-workspace mpm-workspace--compact">
      <div className="mpm-compact-bar">
        <div className="mpm-compact-bar__stats">
          <span className="mpm-compact-bar__pct">{project?.overall_progress ?? 0}%</span>
          <span className="mpm-compact-bar__sep">·</span>
          <span>{totalStats.phase} GĐ</span>
          <span className="mpm-compact-bar__sep">·</span>
          <span>{totalStats.item} HM</span>
          <span className="mpm-compact-bar__sep">·</span>
          <span>{totalStats.task} CV</span>
        </div>
        <div className="mpm-compact-bar__actions">
          <Button
            type="text"
            size="small"
            icon={showSearch ? <CloseOutlined /> : <SearchOutlined />}
            className={searchValue ? 'is-active' : undefined}
            onClick={() => {
              if (showSearch) {
                setShowSearch(false)
                setSearchValue('')
              } else {
                setShowSearch(true)
              }
            }}
            aria-label="Tìm kiếm"
          />
          <Dropdown menu={{ items: overflowItems }} trigger={['click']} placement="bottomRight">
            <Button type="text" size="small" icon={<MoreOutlined />} aria-label="Thêm tùy chọn" />
          </Dropdown>
        </div>
      </div>

      {showSearch && (
        <Input
          allowClear
          autoFocus
          size="small"
          value={searchValue}
          onChange={(e) => setSearchValue(e.target.value)}
          placeholder="Tìm giai đoạn, hạng mục, công việc..."
          prefix={<SearchOutlined />}
          className="mpm-search-compact"
        />
      )}

      <div className="project-mobile-node-list mpm-list-host">
        <MobileProgressTree
          ref={progressTreeRef}
          nodes={filteredNodes}
          canEditNode={canEditNode}
          onEditNode={onEditNode}
          onAddChild={onAddChild}
          onDeleteNode={queueDeleteWithUndo}
          onOpenProgress={openProgressEditor}
          onNavChange={handleNavChange}
          showAdvancedMetrics={showAdvancedMetrics}
          updateMarks={updateMarks}
        />
      </div>

      {fabAction && (
        <button type="button" className="mpm-fab" onClick={fabAction.onClick}>
          <PlusOutlined />
          <span>{fabAction.label}</span>
        </button>
      )}

      <Drawer
        title={null}
        open={progressModal.open}
        onClose={() => setProgressModal({ open: false, node: null, value: 0, saving: false })}
        placement="bottom"
        height="auto"
        className="mpm-progress-drawer"
        destroyOnClose
      >
        <div className="mpm-progress-sheet">
          <div className="mpm-progress-sheet__handle" />
          <div className="mpm-progress-sheet__title">Cập nhật tiến độ</div>
          <div className="mpm-progress-sheet__name">{progressModal.node?.name}</div>
          {progressModal.node?.finishDate && (
            <div className="mpm-progress-sheet__meta">
              Hạn: {dayjs(progressModal.node.finishDate).format('DD/MM/YYYY')}
              {' · '}
              {getOptionLabel(TASK_STATUS_OPTIONS, progressModal.node.status)}
            </div>
          )}

          <div className="mpm-progress-presets">
            {PROGRESS_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`mpm-preset${progressModal.value === preset ? ' is-active' : ''}`}
                disabled={progressModal.saving}
                onClick={() => saveProgress(preset)}
              >
                {preset}%
              </button>
            ))}
          </div>

          <div className="mpm-progress-slider-row">
            <Slider
              min={0}
              max={100}
              value={progressModal.value}
              onChange={(value) => setProgressModal((prev) => ({ ...prev, value }))}
              disabled={progressModal.saving}
            />
            <InputNumber
              min={0}
              max={100}
              value={progressModal.value}
              onChange={(value) => setProgressModal((prev) => ({
                ...prev,
                value: Number(value) || 0,
              }))}
              disabled={progressModal.saving}
            />
          </div>

          <Button
            type="primary"
            block
            size="large"
            loading={progressModal.saving}
            onClick={() => saveProgress()}
          >
            Lưu {progressModal.value}%
          </Button>
        </div>
      </Drawer>
    </div>
  )
}

export default MobileProjectWorkspace
