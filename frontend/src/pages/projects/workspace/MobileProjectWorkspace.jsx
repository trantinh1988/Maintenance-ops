import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  Drawer,
  Empty,
  FloatButton,
  Input,
  InputNumber,
  Popconfirm,
  Progress,
  Skeleton,
  Select,
  Slider,
  Space,
  Tag,
  Tooltip,
  message,
} from 'antd'
import {
  PlusOutlined,
  EditOutlined,
  DeleteOutlined,
  DownOutlined,
  RightOutlined,
  PercentageOutlined,
  SearchOutlined,
  ExpandAltOutlined,
  ShrinkOutlined,
} from '@ant-design/icons'
import { VariableSizeList as List } from 'react-window'
import dayjs from 'dayjs'
import { collectExpandableKeys, getNodeNoteTooltip, NODE_TYPES } from './buildWbsTree'
import {
  ITEM_STATUS_OPTIONS,
  TASK_STATUS_OPTIONS,
  getOptionColor,
  getOptionLabel,
} from '../constants'
import ScheduleModeToggle from './ScheduleModeToggle'
import PhaseDetailDrawer from './PhaseDetailDrawer'
import {
  formatCriticalPathSimple,
  formatScheduleVarianceSimple,
} from './wbsScheduleMetrics'

const STATUS_FILTER_OPTIONS = [
  { value: 'all', label: 'Tất cả trạng thái' },
  ...TASK_STATUS_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label })),
]

const NODE_TYPE_META = {
  [NODE_TYPES.PHASE]: { label: 'Giai đoạn', className: 'mobile-node-phase' },
  [NODE_TYPES.ITEM]: { label: 'Hạng mục', className: 'mobile-node-item' },
  [NODE_TYPES.TASK]: { label: 'Công việc', className: 'mobile-node-task' },
  [NODE_TYPES.SUBTASK]: { label: 'Công việc con', className: 'mobile-node-task' },
}

const BRANCH_SKELETON_COUNT = 2
const BRANCH_SKELETON_DELAY_MS = 420
const SKELETON_ROW_HEIGHT = 152
const MOBILE_CHARS_PER_LINE = 24
const MOBILE_EXTRA_LINE_PX = 22
const NODE_BASE_HEIGHT = {
  [NODE_TYPES.PHASE]: 148,
  [NODE_TYPES.ITEM]: 160,
  [NODE_TYPES.TASK]: 196,
  [NODE_TYPES.SUBTASK]: 196,
}
const getEstimatedRowHeight = (node) => {
  if (!node) return 172
  const base = NODE_BASE_HEIGHT[node.nodeType] ?? 152
  const extraLines = Math.max(0, Math.ceil((node.name || '').length / MOBILE_CHARS_PER_LINE) - 1)
  return base + extraLines * MOBILE_EXTRA_LINE_PX + 8
}

const canAddChildNode = (node) => (
  node.nodeType === NODE_TYPES.PHASE
  || node.nodeType === NODE_TYPES.ITEM
  || node.nodeType === NODE_TYPES.TASK
)

const getStatusOptionsByNodeType = (nodeType) => {
  if (nodeType === NODE_TYPES.PHASE || nodeType === NODE_TYPES.ITEM) {
    return ITEM_STATUS_OPTIONS
  }
  return TASK_STATUS_OPTIONS
}

const formatDate = (value) => (value ? dayjs(value).format('DD/MM/YYYY') : '—')

const formatRemaining = (value) => {
  if (value == null) return ''
  if (value < 0) return `Quá hạn ${Math.abs(value)} ngày`
  if (value === 0) return ''
  return `Còn ${value} ngày`
}

const isTaskNode = (node) => (
  node?.nodeType === NODE_TYPES.TASK || node?.nodeType === NODE_TYPES.SUBTASK
)

const isOverdueTask = (node) => isTaskNode(node) && (node.remainingDays || 0) < 0

const isMineTask = (node, userId) => {
  if (!isTaskNode(node) || !userId) return false
  return (node.raw?.assignments || []).some((assignment) => assignment.user === userId)
}

const isTaskInCurrentWeek = (node) => {
  if (!isTaskNode(node)) return false
  if (!node.startDate && !node.finishDate) return false

  const weekStart = dayjs().startOf('week')
  const weekEnd = dayjs().endOf('week')
  const start = node.startDate ? dayjs(node.startDate) : null
  const finish = node.finishDate ? dayjs(node.finishDate) : start
  if (!finish) return false
  return finish.isAfter(weekStart.subtract(1, 'day')) && (start || finish).isBefore(weekEnd.add(1, 'day'))
}

const normalizeText = (value) => (value || '').toString().toLowerCase().trim()

const cloneWithFilteredChildren = (node, children) => ({
  ...node,
  children,
})

const filterTree = (nodes, query, statusFilter, quickFilters, userId) => {
  const needle = normalizeText(query)
  const hasQuickFilter = quickFilters.overdue || quickFilters.mine || quickFilters.thisWeek

  const passQuickFilter = (node) => {
    if (!hasQuickFilter) return true
    if (!isTaskNode(node)) return false

    if (quickFilters.overdue && !isOverdueTask(node)) return false
    if (quickFilters.mine && !isMineTask(node, userId)) return false
    if (quickFilters.thisWeek && !isTaskInCurrentWeek(node)) return false
    return true
  }

  const matches = (node) => {
    const textOk = !needle || normalizeText(node.name).includes(needle)
    const statusOk = statusFilter === 'all' || node.status === statusFilter
    const quickOk = passQuickFilter(node)
    return textOk && statusOk && quickOk
  }

  const walk = (list = []) => list.reduce((acc, node) => {
    const filteredChildren = walk(node.children || [])
    if (matches(node) || filteredChildren.length > 0) {
      acc.push(cloneWithFilteredChildren(node, filteredChildren))
    }
    return acc
  }, [])

  return walk(nodes)
}

const buildVirtualRows = (nodes, expandedSet, branchLoadingMap) => {
  const rows = []

  const walk = (list = [], depth = 0) => {
    list.forEach((node) => {
      rows.push({ kind: 'node', key: node.key, node, depth })

      const hasChildren = (node.children || []).length > 0
      const expanded = expandedSet.has(node.key)
      if (!hasChildren || !expanded) return

      if (branchLoadingMap[node.key]) {
        for (let idx = 0; idx < BRANCH_SKELETON_COUNT; idx += 1) {
          rows.push({
            kind: 'skeleton',
            key: `${node.key}-skeleton-${idx}`,
            depth: depth + 1,
          })
        }
        return
      }

      walk(node.children || [], depth + 1)
    })
  }

  walk(nodes, 0)
  return rows
}

const collectExpandableFromTree = (nodes = [], parentKey = null, acc = {}) => {
  nodes.forEach((node) => {
    const children = node.children || []
    const hasChildren = children.length > 0
    if (hasChildren) {
      acc[node.key] = {
        key: node.key,
        parentKey,
        childrenKeys: children.map((child) => child.key),
      }
      collectExpandableFromTree(children, node.key, acc)
    }
  })
  return acc
}

const VirtualListInner = forwardRef(({ style, ...rest }, ref) => (
  <div ref={ref} style={{ ...style, paddingBottom: 96 }} {...rest} />
))
VirtualListInner.displayName = 'VirtualListInner'

const MobileNodeSkeleton = ({ depth = 0 }) => (
  <div className="mobile-node-skeleton-wrap" style={{ marginLeft: depth > 0 ? 8 : 0 }}>
    <div className="mobile-node-skeleton">
      <Skeleton active title={{ width: '42%' }} paragraph={{ rows: 2, width: ['80%', '55%'] }} />
    </div>
  </div>
)

const MobileNodeCard = ({
  node,
  depth,
  expandedKeys,
  onToggle,
  canEditNode,
  onEditNode,
  onAddChild,
  onDeleteNode,
  onOpenProgress,
  onSelectNode,
  onPrefetchNearby,
  onHeightMeasured,
  onOpenDrawer,
}) => {
  const SWIPE_ACTION_WIDTH = 132
  const cardWrapRef = useRef(null)
  const cardSlideRef = useRef(null)
  const touchCurrentOffsetRef = useRef(0)
  const hasChildren = (node.children || []).length > 0
  const expanded = expandedKeys.has(node.key)
  const typeMeta = NODE_TYPE_META[node.nodeType] || { label: 'Mục', className: 'mobile-node-default' }
  const statusOptions = getStatusOptionsByNodeType(node.nodeType)
  const canEdit = canEditNode(node)
  const [offsetX, setOffsetX] = useState(0)
  const [touchStartX, setTouchStartX] = useState(0)
  const [touchStartY, setTouchStartY] = useState(0)
  const [touchStartOffset, setTouchStartOffset] = useState(0)
  const [isDragging, setIsDragging] = useState(false)

  useEffect(() => {
    const el = cardWrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => {
      onHeightMeasured?.(node.key, Math.ceil(el.offsetHeight) + 8)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [node.key, onHeightMeasured])
  const showProgressControl = (
    (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK)
    && canEdit
  )
  const assigneeCount = (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK)
    ? (node.raw?.assignments?.length
      || (node.assignees ? node.assignees.split(',').filter((s) => s.trim()).length : 0))
    : 0
  const noteTip = getNodeNoteTooltip(node)

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value))

  const handleTouchStart = (event) => {
    if (!canEdit) return
    const touch = event.touches?.[0]
    if (!touch) return
    setTouchStartX(touch.clientX)
    setTouchStartY(touch.clientY)
    setTouchStartOffset(touchCurrentOffsetRef.current)
    setIsDragging(true)
  }

  const handleTouchMove = (event) => {
    if (!isDragging || !canEdit) return
    const touch = event.touches?.[0]
    if (!touch) return
    const deltaX = touch.clientX - touchStartX
    const deltaY = touch.clientY - touchStartY
    if (Math.abs(deltaY) > Math.abs(deltaX)) return
    const nextOffset = clamp(touchStartOffset + deltaX, -SWIPE_ACTION_WIDTH, 0)
    touchCurrentOffsetRef.current = nextOffset
    if (cardSlideRef.current) {
      cardSlideRef.current.style.transition = 'none'
      cardSlideRef.current.style.transform = `translateX(${nextOffset}px)`
    }
  }

  const handleTouchEnd = () => {
    if (!isDragging || !canEdit) return
    setIsDragging(false)
    const cur = touchCurrentOffsetRef.current
    const finalOffset = cur <= -SWIPE_ACTION_WIDTH / 2 ? -SWIPE_ACTION_WIDTH : 0
    touchCurrentOffsetRef.current = finalOffset
    if (cardSlideRef.current) {
      cardSlideRef.current.style.transition = 'transform 200ms ease'
      cardSlideRef.current.style.transform = `translateX(${finalOffset}px)`
    }
    setOffsetX(finalOffset)
  }

  const closeSwipe = () => {
    touchCurrentOffsetRef.current = 0
    if (cardSlideRef.current) {
      cardSlideRef.current.style.transition = 'transform 200ms ease'
      cardSlideRef.current.style.transform = 'translateX(0px)'
    }
    setOffsetX(0)
  }

  const handleNodeTap = () => {
    onSelectNode?.(node)
    if (touchCurrentOffsetRef.current < 0) {
      closeSwipe()
      return
    }
    if (node.nodeType === NODE_TYPES.PHASE) {
      onOpenDrawer?.(node.key)
    }
  }

  return (
    <div ref={cardWrapRef} className="mobile-node-swipe-wrap" style={{ marginLeft: depth > 0 ? 8 : 0 }}>
      {canEdit && (
        <div className="mobile-node-swipe-actions" aria-hidden={offsetX === 0}>
          <Button
            type="text"
            className="mobile-node-swipe-edit"
            icon={<EditOutlined />}
            onClick={() => {
              closeSwipe()
              onEditNode(node)
            }}
          >
            Sửa
          </Button>
          <Popconfirm
            title={`Xóa ${typeMeta.label.toLowerCase()} này?`}
            okText="Xóa"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
            onConfirm={() => {
              closeSwipe()
              onDeleteNode(node)
            }}
          >
            <Button
              type="text"
              danger
              className="mobile-node-swipe-delete"
              icon={<DeleteOutlined />}
            >
              Xóa
            </Button>
          </Popconfirm>
        </div>
      )}

      <div
        ref={cardSlideRef}
        className={`mobile-node-card ${typeMeta.className} mobile-node-status-${node.status || 'pending'}`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="mobile-node-card-hit" onClick={handleNodeTap}>
          <div className="mobile-node-card-header">
            <Space size={6}>
              {hasChildren && (
                <Button
                  type="text"
                  size="small"
                  icon={expanded ? <DownOutlined /> : <RightOutlined />}
                  className="mobile-node-expand-btn"
                  onClick={(event) => {
                    event.stopPropagation()
                    if (node.nodeType === NODE_TYPES.PHASE && onOpenDrawer) {
                      onOpenDrawer(node.key)
                    } else {
                      onToggle(node)
                    }
                  }}
                  onTouchStart={() => onPrefetchNearby?.(node)}
                  onMouseEnter={() => onPrefetchNearby?.(node)}
                />
              )}
              {!hasChildren && <span className="mobile-node-expand-placeholder" />}
              <Tag className="mobile-node-type-tag">{typeMeta.label}</Tag>
              <Tag color={getOptionColor(statusOptions, node.status)}>
                {getOptionLabel(statusOptions, node.status)}
              </Tag>
              {(node.nodeType === NODE_TYPES.PHASE || node.nodeType === NODE_TYPES.ITEM) && (
                <span style={{ fontSize: 12, fontWeight: 700, color: '#1677ff', marginLeft: 2, flexShrink: 0 }}>
                  HT {node.progressPercent || 0}%
                </span>
              )}
            </Space>
          </div>

          <div className="mobile-node-card-name">
            {noteTip ? (
              <Tooltip
                title={<div style={{ whiteSpace: 'pre-wrap', maxWidth: 280 }}>{noteTip}</div>}
                trigger={['click', 'hover']}
              >
                <span>{node.name}</span>
              </Tooltip>
            ) : (
              node.name
            )}
          </div>

          <div className="mobile-node-card-meta">
            <span>
              {formatDate(node.startDate)}
              {' → '}
              {formatDate(node.finishDate)}
            </span>
            {formatRemaining(node.remainingDays) && (
              <span>{formatRemaining(node.remainingDays)}</span>
            )}
          </div>

          <div className="mobile-node-metrics">
            <span className="mobile-node-metric">
              HT <strong>{node.progressPercent ?? 0}%</strong>
            </span>
            <span className="mobile-node-metric">
              KH <strong>{node.plannedProgress ?? 0}%</strong>
            </span>
            {(() => {
              const variance = formatScheduleVarianceSimple(node.variancePercent)
              return (
                <span className="mobile-node-metric" style={{ color: variance.color }}>
                  {variance.label}
                </span>
              )
            })()}
            {isTaskNode(node) && (() => {
              const critical = formatCriticalPathSimple(node)
              if (critical.key === 'empty') return null
              return (
                <span
                  className={`mobile-node-metric mobile-node-critical${critical.key === 'critical' ? ' is-critical' : ''}`}
                  style={{ color: critical.color }}
                >
                  {critical.key === 'critical' ? 'Găng' : critical.label}
                </span>
              )
            })()}
          </div>

          {(node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) && (
            <div className="mobile-node-progress-row">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <span className="mobile-node-progress-title">Tiến độ thực tế</span>
                {assigneeCount > 0 && (
                  <Tag color="cyan" style={{ margin: 0, fontSize: 11, borderRadius: 999, padding: '0 6px' }}>
                    NS: {assigneeCount}
                  </Tag>
                )}
              </div>
              <Progress percent={node.progressPercent || 0} size="small" showInfo={false} />
            </div>
          )}

          <div className="mobile-node-actions">
            {canEdit && (
              <Button
                type="text"
                size="small"
                icon={<EditOutlined />}
                title="Sửa"
                onClick={(event) => {
                  event.stopPropagation()
                  onEditNode(node)
                }}
              />
            )}

            {canEdit && canAddChildNode(node) && (
              <Button
                type="text"
                size="small"
                icon={<PlusOutlined />}
                title="Thêm con"
                onClick={(event) => {
                  event.stopPropagation()
                  onAddChild(node)
                }}
              />
            )}

            {showProgressControl && (
              <Button
                type="text"
                size="small"
                icon={<PercentageOutlined />}
                title="Cập nhật tiến độ"
                onClick={(event) => {
                  event.stopPropagation()
                  onOpenProgress(node)
                }}
              />
            )}

            {canEdit && (
              <Popconfirm
                title={`Xóa ${typeMeta.label.toLowerCase()} này?`}
                okText="Xóa"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                onConfirm={() => onDeleteNode(node)}
              >
                <Button
                  type="text"
                  danger
                  size="small"
                  icon={<DeleteOutlined />}
                  title="Xóa"
                  onClick={(event) => event.stopPropagation()}
                />
              </Popconfirm>
            )}
          </div>
        </div>
      </div>

    </div>
  )
}

const MobileProjectWorkspace = ({
  project,
  phases,
  treeData,
  access,
  canEditNode,
  onOpenPhaseModal,
  onOpenItemModal,
  onOpenTaskModal,
  onDeleteNode,
  onEditNode,
  onAddChild,
  onSaveTask,
  onScheduleModeChange,
  userId,
}) => {
  const [searchValue, setSearchValue] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [quickFilters, setQuickFilters] = useState({ overdue: false, mine: false, thisWeek: false })
  const [expandedRowKeys, setExpandedRowKeys] = useState([])
  const [branchLoadingMap, setBranchLoadingMap] = useState({})
  const [listContainerHeight, setListContainerHeight] = useState(400)
  const nodeListRef = useRef(null)
  const [phaseDrawerKey, setPhaseDrawerKey] = useState(null)
  const [phaseDrawerOpen, setPhaseDrawerOpen] = useState(false)
  const [activeNode, setActiveNode] = useState(null)
  const [actionSheet, setActionSheet] = useState({ open: false, node: null })
  const [sheetProgress, setSheetProgress] = useState(0)
  const [progressModal, setProgressModal] = useState({ open: false, node: null, value: 0, saving: false })
  const deleteTimersRef = useRef(new Map())
  const statusUndoRef = useRef(new Map())
  const branchLoadingTimersRef = useRef(new Map())
  const prefetchedBranchKeysRef = useRef(new Set())
  const listRef = useRef(null)
  const rowHeightCacheRef = useRef(new Map())
  const prevRowKeysRef = useRef('')
  const lastScrollOffsetRef = useRef(0)
  const scrollDirectionRef = useRef('down')

  const rootChildren = useMemo(() => {
    if (!treeData?.length) return []
    const root = treeData[0]
    if (root?.nodeType === NODE_TYPES.PROJECT) return root.children || []
    return treeData
  }, [treeData])

  const filteredNodes = useMemo(
    () => filterTree(rootChildren, searchValue, statusFilter, quickFilters, userId),
    [rootChildren, searchValue, statusFilter, quickFilters, userId]
  )

  const expandedSet = useMemo(() => new Set(expandedRowKeys), [expandedRowKeys])
  const expandableMetaByKey = useMemo(() => collectExpandableFromTree(filteredNodes), [filteredNodes])

  const phaseDrawerNode = useMemo(() => {
    if (!phaseDrawerKey) return null
    const walk = (nodes) => {
      for (const n of nodes) {
        if (n.key === phaseDrawerKey) return n
        if (n.children?.length) { const found = walk(n.children); if (found) return found }
      }
      return null
    }
    return walk(filteredNodes)
  }, [phaseDrawerKey, filteredNodes])
  const virtualRows = useMemo(
    () => buildVirtualRows(filteredNodes, expandedSet, branchLoadingMap),
    [filteredNodes, expandedSet, branchLoadingMap]
  )
  useEffect(() => {
    if (phaseDrawerOpen && phaseDrawerKey && !phaseDrawerNode) {
      setPhaseDrawerOpen(false)
      setPhaseDrawerKey(null)
    }
  }, [phaseDrawerOpen, phaseDrawerKey, phaseDrawerNode])

  useEffect(() => {
    const el = nodeListRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(() => {
      const h = el.clientHeight
      if (h > 50) setListContainerHeight(h)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => () => {
    deleteTimersRef.current.forEach((timerId) => clearTimeout(timerId))
    deleteTimersRef.current.clear()
    statusUndoRef.current.clear()
    branchLoadingTimersRef.current.forEach((timerId) => clearTimeout(timerId))
    branchLoadingTimersRef.current.clear()
    prefetchedBranchKeysRef.current.clear()
  }, [])

  useEffect(() => {
    const newKeys = virtualRows.map((r) => r.key).join(',')
    if (prevRowKeysRef.current !== newKeys) {
      rowHeightCacheRef.current.clear()
      listRef.current?.resetAfterIndex(0, false)
      prevRowKeysRef.current = newKeys
    }
  }, [virtualRows])

  const getItemSize = useCallback((index) => {
    const row = virtualRows[index]
    if (!row) return 172
    if (row.kind === 'skeleton') return SKELETON_ROW_HEIGHT
    const cached = rowHeightCacheRef.current.get(row.key)
    if (cached !== undefined) return cached
    return getEstimatedRowHeight(row.node)
  }, [virtualRows])

  const handleHeightMeasured = useCallback((key, height) => {
    if (rowHeightCacheRef.current.get(key) === height) return
    rowHeightCacheRef.current.set(key, height)
    const idx = virtualRows.findIndex((r) => r.key === key)
    if (idx >= 0) listRef.current?.resetAfterIndex(idx, false)
  }, [virtualRows])

  const handleListScroll = useCallback(({ scrollOffset }) => {
    const delta = scrollOffset - lastScrollOffsetRef.current
    if (Math.abs(delta) > 8) {
      scrollDirectionRef.current = delta > 0 ? 'down' : 'up'
    }
    lastScrollOffsetRef.current = scrollOffset
    const avgH = 172
    const firstVis = Math.max(0, Math.floor(scrollOffset / avgH))
    const visCount = Math.ceil(listContainerHeight / avgH)
    const lastVis = firstVis + visCount
    const goingDown = scrollDirectionRef.current === 'down'
    const rangeStart = goingDown ? lastVis : Math.max(0, firstVis - 6)
    const rangeEnd = goingDown ? Math.min(virtualRows.length, lastVis + 6) : firstVis
    for (let i = rangeStart; i < rangeEnd; i++) {
      const row = virtualRows[i]
      if (row?.kind === 'node' && expandableMetaByKey[row.node.key]) {
        prefetchedBranchKeysRef.current.add(row.node.key)
      }
    }
  }, [virtualRows, listContainerHeight, expandableMetaByKey])

  const totalStats = useMemo(() => {
    const counts = { phase: 0, item: 0, task: 0 }
    const walk = (list = []) => {
      list.forEach((node) => {
        if (node.nodeType === NODE_TYPES.PHASE) counts.phase += 1
        if (node.nodeType === NODE_TYPES.ITEM) counts.item += 1
        if (node.nodeType === NODE_TYPES.TASK || node.nodeType === NODE_TYPES.SUBTASK) counts.task += 1
        walk(node.children || [])
      })
    }
    walk(filteredNodes)
    return counts
  }, [filteredNodes])

  const toggleExpanded = (node) => {
    const key = node.key
    const hasChildren = (node.children || []).length > 0
    if (!hasChildren) return

    const isExpanded = expandedSet.has(key)
    if (isExpanded) {
      const timerId = branchLoadingTimersRef.current.get(key)
      if (timerId) {
        clearTimeout(timerId)
        branchLoadingTimersRef.current.delete(key)
      }
      setBranchLoadingMap((prev) => ({ ...prev, [key]: false }))
      setExpandedRowKeys((prev) => prev.filter((k) => k !== key))
      return
    }

    const isPrefetched = prefetchedBranchKeysRef.current.has(key)
    setExpandedRowKeys((prev) => [...prev, key])

    if (isPrefetched) {
      setBranchLoadingMap((prev) => ({ ...prev, [key]: false }))
      prefetchedBranchKeysRef.current.delete(key)
      return
    }

    setBranchLoadingMap((prev) => ({ ...prev, [key]: true }))
    const timerId = setTimeout(() => {
      setBranchLoadingMap((prev) => ({ ...prev, [key]: false }))
      branchLoadingTimersRef.current.delete(key)
    }, BRANCH_SKELETON_DELAY_MS)
    branchLoadingTimersRef.current.set(key, timerId)
  }

  const prefetchNearbyBranches = useCallback((node) => {
    const current = expandableMetaByKey[node?.key]
    if (!current) return

    const parentKey = current.parentKey
    const siblingKeys = parentKey
      ? (expandableMetaByKey[parentKey]?.childrenKeys || [])
      : filteredNodes.map((item) => item.key)

    const currentIdx = siblingKeys.indexOf(node.key)
    const candidates = []
    if (currentIdx > 0) candidates.push(siblingKeys[currentIdx - 1])
    if (currentIdx >= 0 && currentIdx < siblingKeys.length - 1) candidates.push(siblingKeys[currentIdx + 1])
    ;(current.childrenKeys || []).slice(0, 2).forEach((childKey) => candidates.push(childKey))

    candidates.forEach((candidateKey) => {
      if (expandableMetaByKey[candidateKey]) {
        prefetchedBranchKeysRef.current.add(candidateKey)
      }
    })
  }, [expandableMetaByKey, filteredNodes])

  const expandAll = () => {
    setBranchLoadingMap({})
    prefetchedBranchKeysRef.current.clear()
    setExpandedRowKeys(collectExpandableKeys(rootChildren))
  }

  const collapseAll = () => {
    branchLoadingTimersRef.current.forEach((timerId) => clearTimeout(timerId))
    branchLoadingTimersRef.current.clear()
    prefetchedBranchKeysRef.current.clear()
    setBranchLoadingMap({})
    setExpandedRowKeys([])
  }

  const queueDeleteWithUndo = (node) => {
    const key = `undo-delete-${node.key}-${Date.now()}`
    const timerId = setTimeout(async () => {
      try {
        await onDeleteNode(node)
      } catch {
        // Error toast is handled in ProjectDetail.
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

  const handleDeleteNode = (node) => {
    queueDeleteWithUndo(node)
  }

  const openProgressEditor = (node) => {
    setProgressModal({
      open: true,
      node,
      value: node.progressPercent || 0,
      saving: false,
    })
  }

  const saveProgress = async () => {
    if (!progressModal.node?.entityId) return
    setProgressModal((prev) => ({ ...prev, saving: true }))
    try {
      await onSaveTask(progressModal.node.entityId, { progress_percent: progressModal.value })
      message.success('Đã cập nhật tiến độ')
      setProgressModal({ open: false, node: null, value: 0, saving: false })
    } catch {
      message.error('Không cập nhật được tiến độ')
      setProgressModal((prev) => ({ ...prev, saving: false }))
    }
  }

  const openActionSheetForNode = (node) => {
    setActiveNode(node)
    setSheetProgress(node?.progressPercent || 0)
    setActionSheet({ open: true, node })
  }

  const closeActionSheet = () => {
    setActionSheet({ open: false, node: null })
  }

  const handleQuickStatusChange = async (node, nextStatus) => {
    if (!isTaskNode(node) || !canEditNode(node) || !node.entityId || node.status === nextStatus) return
    const oldStatus = node.status
    try {
      await onSaveTask(node.entityId, { status: nextStatus })
      const undoKey = `undo-status-${node.entityId}-${Date.now()}`
      statusUndoRef.current.set(undoKey, { taskId: node.entityId, oldStatus })

      message.open({
        key: undoKey,
        duration: 5,
        content: (
          <Space>
            <span>Đã chuyển trạng thái: {getOptionLabel(TASK_STATUS_OPTIONS, nextStatus)}</span>
            <Button
              type="link"
              size="small"
              onClick={async () => {
                const pending = statusUndoRef.current.get(undoKey)
                if (!pending) return
                try {
                  await onSaveTask(pending.taskId, { status: pending.oldStatus })
                  message.success('Đã hoàn tác trạng thái')
                } catch {
                  message.error('Không hoàn tác được trạng thái')
                } finally {
                  statusUndoRef.current.delete(undoKey)
                  message.destroy(undoKey)
                }
              }}
            >
              Hoàn tác
            </Button>
          </Space>
        ),
      })
    } catch {
      message.error('Không cập nhật được trạng thái')
    }
  }

  const handleOpenPhaseDrawer = useCallback((phaseKey) => {
    setPhaseDrawerKey(phaseKey)
    setPhaseDrawerOpen(true)
  }, [])

  const activeNodeTypeLabel = NODE_TYPE_META[activeNode?.nodeType]?.label || null

  const handleContextAdd = () => {
    if (activeNode && canAddChildNode(activeNode) && canEditNode(activeNode)) {
      onAddChild(activeNode)
      return
    }

    if (access?.canEditProject) {
      onOpenPhaseModal?.()
      return
    }

    if (access?.role === 'member') {
      onOpenTaskModal?.()
    }
  }

  const contextAddLabel = (() => {
    if (activeNode?.nodeType === NODE_TYPES.PHASE) return 'Thêm hạng mục'
    if (activeNode?.nodeType === NODE_TYPES.ITEM) return 'Thêm công việc'
    if (activeNode?.nodeType === NODE_TYPES.TASK) return 'Thêm công việc con'
    if (access?.canEditProject) return 'Thêm giai đoạn'
    return 'Thêm công việc'
  })()

  return (
    <div className="project-mobile-workspace">
      <div className="project-mobile-toolbar">
        <div className="project-mobile-toolbar-scroll">
          {access?.canEditProject && (
            <Button
              size="small"
              icon={<PlusOutlined style={{ color: '#722ed1' }} />}
              title="Thêm giai đoạn"
              onClick={() => onOpenPhaseModal?.()}
            />
          )}
          {access?.canEditProject && (
            <Button
              size="small"
              icon={<PlusOutlined style={{ color: '#389e0d' }} />}
              title="Thêm hạng mục"
              onClick={() => {
                const firstPhase = phases?.[0]
                if (firstPhase) onOpenItemModal?.(firstPhase.id)
                else message.warning('Thêm giai đoạn trước')
              }}
            />
          )}
          {(access?.canEditProject || access?.role === 'member') && (
            <Button
              size="small"
              icon={<PlusOutlined style={{ color: '#1677ff' }} />}
              title="Thêm công việc"
              onClick={() => onOpenTaskModal?.()}
            />
          )}
          <Button size="small" icon={<ExpandAltOutlined />} title="Mở rộng" onClick={expandAll} />
          <Button size="small" icon={<ShrinkOutlined />} title="Thu gọn" onClick={collapseAll} />
          {access?.canEditProject && (
            <ScheduleModeToggle
              value={project?.schedule_mode}
              disabled={!access?.canEditProject}
              onChange={onScheduleModeChange}
              iconOnly
            />
          )}
        </div>
      </div>

      <div className="project-mobile-filter-row">
        <Input
          allowClear
          value={searchValue}
          onChange={(e) => setSearchValue(e.target.value)}
          placeholder="Tìm giai đoạn, hạng mục, công việc..."
          prefix={<SearchOutlined />}
        />
        <div className="project-mobile-filter-second-row">
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            options={STATUS_FILTER_OPTIONS}
            style={{ flex: '0 0 130px' }}
          />
          <div className="project-mobile-quick-filters">
            <Button
              size="small"
              type={quickFilters.overdue ? 'primary' : 'default'}
              onClick={() => setQuickFilters((prev) => ({ ...prev, overdue: !prev.overdue }))}
            >
              Quá hạn
            </Button>
          </div>
        </div>
      </div>

      <div className="project-mobile-summary-row">
        {project?.overall_progress != null && (
          <Tag color="gold" style={{ fontWeight: 700 }}>DA: {project.overall_progress}%</Tag>
        )}
        <Tag color="purple">GĐ: {totalStats.phase}</Tag>
        <Tag color="green">HM: {totalStats.item}</Tag>
        <Tag color="blue">CV: {totalStats.task}</Tag>
        {activeNodeTypeLabel && <Tag color="geekblue">{activeNodeTypeLabel}</Tag>}
      </div>

      <div ref={nodeListRef} className="project-mobile-node-list">
        {virtualRows.length === 0 ? (
          <Empty description="Không có dữ liệu phù hợp" />
        ) : (
          <List
            ref={listRef}
            className="project-mobile-node-list-virtual"
            height={listContainerHeight}
            width="100%"
            itemCount={virtualRows.length}
            itemSize={getItemSize}
            estimatedItemSize={172}
            itemData={virtualRows}
            itemKey={(index, data) => data[index].key}
            onScroll={handleListScroll}
            innerElementType={VirtualListInner}
          >
            {({ index, style, data }) => {
              const row = data[index]
              return (
                <div style={{ ...style, paddingBottom: 8 }}>
                  {row.kind === 'skeleton' ? (
                    <MobileNodeSkeleton depth={row.depth} />
                  ) : (
                    <MobileNodeCard
                      node={row.node}
                      depth={row.depth}
                      expandedKeys={expandedSet}
                      onToggle={toggleExpanded}
                      canEditNode={canEditNode}
                      onEditNode={onEditNode}
                      onAddChild={onAddChild}
                      onDeleteNode={handleDeleteNode}
                      onOpenProgress={openProgressEditor}
                      onSelectNode={setActiveNode}
                      onPrefetchNearby={prefetchNearbyBranches}
                      onHeightMeasured={handleHeightMeasured}
                      onOpenDrawer={handleOpenPhaseDrawer}
                    />
                  )}
                </div>
              )
            }}
          </List>
        )}
      </div>

      {(access?.canEditProject || access?.role === 'member') && (
        <FloatButton.Group
          trigger="click"
          type="primary"
          className="mobile-workspace-fab-group"
          icon={<PlusOutlined />}
        >
          <FloatButton tooltip={contextAddLabel} icon={<PlusOutlined />} onClick={handleContextAdd} />
          {activeNode && (
            <FloatButton
              tooltip="Bảng thao tác"
              icon={<PercentageOutlined />}
              onClick={() => openActionSheetForNode(activeNode)}
            />
          )}
          {access?.canEditProject && (
            <FloatButton
              tooltip="Thêm hạng mục"
              icon={<PlusOutlined />}
              onClick={() => {
                const phaseNode = activeNode?.nodeType === NODE_TYPES.PHASE ? activeNode : null
                if (phaseNode?.entityId) onOpenItemModal?.(phaseNode.entityId)
                else if (phases?.[0]?.id) onOpenItemModal?.(phases[0].id)
                else message.warning('Thêm giai đoạn trước')
              }}
            />
          )}
          {activeNode && canEditNode(activeNode) && (
            <FloatButton
              tooltip="Sửa mục đang chọn"
              icon={<EditOutlined />}
              onClick={() => onEditNode(activeNode)}
            />
          )}
        </FloatButton.Group>
      )}

      <Drawer
        title={progressModal.node ? `Cập nhật tiến độ - ${progressModal.node.name}` : 'Cập nhật tiến độ'}
        open={progressModal.open}
        onClose={() => setProgressModal({ open: false, node: null, value: 0, saving: false })}
        width="100%"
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
          onChange={(value) => setProgressModal((prev) => ({ ...prev, value }))}
        />
        <InputNumber
          min={0}
          max={100}
          style={{ width: '100%' }}
          value={progressModal.value}
          onChange={(value) => {
            const safeValue = typeof value === 'number' ? value : 0
            setProgressModal((prev) => ({ ...prev, value: safeValue }))
          }}
        />
      </Drawer>

      <Drawer
        title={actionSheet.node ? `Thao tác nhanh - ${actionSheet.node.name}` : 'Thao tác nhanh'}
        placement="bottom"
        height="70vh"
        open={actionSheet.open}
        onClose={closeActionSheet}
      >
        {!actionSheet.node ? (
          <Empty description="Chọn một mục để thao tác" />
        ) : (
          <div className="mobile-action-sheet">
            <div className="mobile-action-sheet-meta">
              <Tag>{NODE_TYPE_META[actionSheet.node.nodeType]?.label || 'Mục'}</Tag>
              <Tag color={getOptionColor(getStatusOptionsByNodeType(actionSheet.node.nodeType), actionSheet.node.status)}>
                {getOptionLabel(getStatusOptionsByNodeType(actionSheet.node.nodeType), actionSheet.node.status)}
              </Tag>
            </div>

            <Space wrap>
              {canEditNode(actionSheet.node) && (
                <Button
                  icon={<EditOutlined />}
                  onClick={() => {
                    closeActionSheet()
                    onEditNode(actionSheet.node)
                  }}
                >
                  Sửa
                </Button>
              )}

              {canEditNode(actionSheet.node) && canAddChildNode(actionSheet.node) && (
                <Button
                  icon={<PlusOutlined />}
                  onClick={() => {
                    closeActionSheet()
                    onAddChild(actionSheet.node)
                  }}
                >
                  Thêm con
                </Button>
              )}

              {canEditNode(actionSheet.node) && (
                <Popconfirm
                  title={`Xóa ${actionSheet.node.name}?`}
                  okText="Xóa"
                  cancelText="Hủy"
                  okButtonProps={{ danger: true }}
                  onConfirm={() => {
                    queueDeleteWithUndo(actionSheet.node)
                    closeActionSheet()
                  }}
                >
                  <Button danger icon={<DeleteOutlined />}>
                    Xóa
                  </Button>
                </Popconfirm>
              )}
            </Space>

            {isTaskNode(actionSheet.node) && canEditNode(actionSheet.node) && (
              <>
                <div className="mobile-action-sheet-title">Cập nhật trạng thái nhanh</div>
                <div className="mobile-action-sheet-status-row">
                  {TASK_STATUS_OPTIONS.map((option) => (
                    <Button
                      key={option.value}
                      size="small"
                      type={actionSheet.node.status === option.value ? 'primary' : 'default'}
                      onClick={() => handleQuickStatusChange(actionSheet.node, option.value)}
                    >
                      {option.label}
                    </Button>
                  ))}
                </div>

                <div className="mobile-action-sheet-title">Cập nhật tiến độ</div>
                <Slider min={0} max={100} value={sheetProgress} onChange={setSheetProgress} />
                <Space>
                  <InputNumber min={0} max={100} value={sheetProgress} onChange={(v) => setSheetProgress(typeof v === 'number' ? v : 0)} />
                  <Button
                    type="primary"
                    onClick={async () => {
                      try {
                        await onSaveTask(actionSheet.node.entityId, { progress_percent: sheetProgress })
                        message.success('Đã cập nhật tiến độ')
                      } catch {
                        message.error('Không cập nhật được tiến độ')
                      }
                    }}
                  >
                    Lưu tiến độ
                  </Button>
                </Space>
              </>
            )}
          </div>
        )}
      </Drawer>

      <PhaseDetailDrawer
        open={phaseDrawerOpen}
        phase={phaseDrawerNode}
        canEditNode={canEditNode}
        onClose={() => setPhaseDrawerOpen(false)}
        onEditNode={onEditNode}
        onAddChild={onAddChild}
        onDeleteNode={handleDeleteNode}
        onSaveTask={onSaveTask}
        onOpenItemModal={onOpenItemModal}
      />
    </div>
  )
}

export default MobileProjectWorkspace
