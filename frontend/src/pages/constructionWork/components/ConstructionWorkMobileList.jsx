import { useMemo } from 'react'
import {
  Button,
  Card,
  Progress,
  Popconfirm,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd'
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  HomeOutlined,
  PaperClipOutlined,
  PlayCircleOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import {
  CONSTRUCTION_STATUS_BORDER_COLORS,
  canAdvanceConstructionStatus,
  canMutateConstructionWork,
  collectEmployeeNames,
  formatEmployeeCountLabel,
  getConstructionStatusAdvanceMeta,
  getConstructionStatusColor,
  getConstructionStatusLabel,
  getConstructionTimelineColor,
  getConstructionTimelineProgress,
  getConstructionTimelineTooltip,
  getConstructionDueInfo,
} from '../../../utils/constructionWorkDisplayUtils'
import { StatusTag } from '../../../components/ui'

/** Nhãn quá hạn / trễ bắt đầu / hết hạn hôm nay cho hạng mục đang mở */
const DueBadge = ({ work }) => {
  const due = getConstructionDueInfo(work)
  if (!due || !['overdue', 'late_start', 'due_today'].includes(due.kind)) return null
  return <StatusTag tone={due.tone}>{due.label}</StatusTag>
}
import { useModulePermission } from '../../../hooks/useModulePermission'
import { isProjectManagerRole } from '../../../utils/permissions'
import ListPaginationBar from '../../../components/incidentsRepairs/ListPaginationBar'

const { Text } = Typography
const DATE_SHORT = 'DD/MM'
const DATE_FULL = 'DD/MM/YYYY'

const formatMetaDate = (value, full = false) => {
  if (!value || !dayjs(value).isValid()) return null
  return dayjs(value).format(full ? DATE_FULL : DATE_SHORT)
}

const AdvanceStatusButton = ({ work, onComplete, compact = false }) => {
  const meta = getConstructionStatusAdvanceMeta(work?.status)
  if (!meta) return null
  const icon = work.status === 'pending' ? <PlayCircleOutlined /> : <CheckOutlined />
  return (
    <Popconfirm
      title={meta.title}
      description={meta.description}
      onConfirm={() => onComplete?.(work)}
      okText={meta.okText}
      cancelText="Hủy"
    >
      {compact ? (
        <Tooltip title={meta.tooltip}>
          <Button type="text" size="small" icon={icon} style={{ color: meta.color }} />
        </Tooltip>
      ) : (
        <Button type="text" size="small" icon={icon} style={{ color: meta.color, fontWeight: 600 }}>
          {meta.okText}
        </Button>
      )}
    </Popconfirm>
  )
}

const MobileActions = ({
  work,
  canDelete,
  canAdvance,
  canMutate,
  onEdit,
  onDelete,
  onComplete,
  onConvertToWarranty,
  onOpenDocuments,
  compact = false,
}) => {
  if (compact) {
    return (
      <div className="cw-mobile-row-actions">
        {canAdvance && <AdvanceStatusButton work={work} onComplete={onComplete} compact />}
        {canMutate && (
          <Tooltip title="Chỉnh sửa">
            <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit(work)} />
          </Tooltip>
        )}
        {work.file_count > 0 && (
          <Tooltip title="Tài liệu đính kèm">
            <Button
              type="text"
              size="small"
              icon={<PaperClipOutlined />}
              onClick={() => onOpenDocuments?.(work)}
            />
          </Tooltip>
        )}
      </div>
    )
  }

  return (
    <div className="cw-mobile-card-actions">
      {canAdvance && <AdvanceStatusButton work={work} onComplete={onComplete} />}
      {work.file_count > 0 && (
        <Button
          type="text"
          size="small"
          icon={<PaperClipOutlined />}
          onClick={() => onOpenDocuments?.(work)}
        >
          Tài liệu
        </Button>
      )}
      {canMutate && work.status === 'completed' && !work.converted_to_warranty && (
        <Button
          type="text"
          size="small"
          icon={<SafetyCertificateOutlined />}
          style={{ color: '#1677ff' }}
          onClick={() => onConvertToWarranty?.(work)}
        >
          Bảo hành
        </Button>
      )}
      {canMutate && (
        <Button type="text" size="small" icon={<EditOutlined />} onClick={() => onEdit(work)} />
      )}
      {canDelete && (
        <Popconfirm
          title="Xóa công việc thi công"
          description="Bạn có chắc chắn muốn xóa công việc thi công này?"
          onConfirm={() => onDelete(work.id)}
          okText="Xóa"
          cancelText="Hủy"
        >
          <Button type="text" danger size="small" icon={<DeleteOutlined />} />
        </Popconfirm>
      )}
    </div>
  )
}

const MobileConstructionWorkCard = ({
  work,
  users,
  canDelete,
  canAdvance,
  canMutate,
  onView,
  onEdit,
  onDelete,
  onComplete,
  onConvertToWarranty,
  onOpenDocuments,
}) => {
  const statusColor = CONSTRUCTION_STATUS_BORDER_COLORS[work.status] || '#d9d9d9'
  const percent = getConstructionTimelineProgress(
    work.start_date,
    work.end_date,
    work.status,
    work.excluded_dates,
    work.daily_staffing
  )
  const strokeColor = getConstructionTimelineColor(work.start_date, work.end_date, work.status)
  const timelineTip = getConstructionTimelineTooltip(
    work.start_date,
    work.end_date,
    work.status,
    work.excluded_dates,
    work.daily_staffing
  )
  const employeeNames = collectEmployeeNames(work, users)
  const startLabel = formatMetaDate(work.start_date)
  const endLabel = formatMetaDate(work.end_date, true)

  return (
    <div className="cw-mobile-card" style={{ borderLeftColor: statusColor }}>
      <div className="cw-mobile-card-header">
        <Space size={4} wrap style={{ minWidth: 0, flex: 1 }}>
          {work.file_count > 0 && (
            <PaperClipOutlined style={{ color: '#1677ff', fontSize: 12 }} />
          )}
          <Text
            type="secondary"
            ellipsis
            style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.3, maxWidth: '100%' }}
          >
            {work.name || '—'}
          </Text>
        </Space>
        <Tag
          color={getConstructionStatusColor(work.status)}
          style={{ margin: 0, fontSize: 11, fontWeight: 600, borderRadius: 999, padding: '1px 8px', flexShrink: 0 }}
        >
          {getConstructionStatusLabel(work.status)}
        </Tag>
        <DueBadge work={work} />
      </div>

      <Tooltip
        title={
          (work.description || '').trim() ? (
            <div style={{ whiteSpace: 'pre-wrap', maxWidth: 280 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                {work.building_name || 'Chưa có công trình'}
              </div>
              <div>{work.description.trim()}</div>
            </div>
          ) : (
            work.building_name || 'Chưa có công trình'
          )
        }
      >
        <div className="cw-mobile-card-title" onClick={() => onView(work)}>
          {work.building_name || 'Chưa có công trình'}
        </div>
      </Tooltip>

      <Tooltip title={timelineTip}>
        <div className="cw-mobile-card-progress">
          <div className="cw-mobile-card-progress-meta">
            <Text type="secondary" style={{ fontSize: 11 }}>
              {startLabel || '—'} → {endLabel || '—'}
            </Text>
            <Text style={{ fontSize: 12, fontWeight: 700, color: strokeColor }}>{percent}%</Text>
          </div>
          <Progress percent={percent} size="small" showInfo={false} strokeColor={strokeColor} />
        </div>
      </Tooltip>

      <div className="cw-mobile-card-meta">
        {work.system && (
          <div className="cw-mobile-card-meta-item">
            <ToolOutlined style={{ color: '#722ed1' }} />
            <span className="cw-mobile-ellipsis">{work.system}</span>
          </div>
        )}
        {work.leader_name && (
          <div className="cw-mobile-card-meta-item">
            <UserOutlined style={{ color: '#13c2c2' }} />
            <span className="cw-mobile-ellipsis">{work.leader_name}</span>
          </div>
        )}
        {employeeNames.length > 0 && (
          <div className="cw-mobile-card-meta-item">
            <TeamOutlined style={{ color: '#1677ff' }} />
            <span>{formatEmployeeCountLabel(employeeNames.length)}</span>
          </div>
        )}
      </div>

      <MobileActions
        work={work}
        canDelete={canDelete}
        canAdvance={canAdvance}
        canMutate={canMutate}
        onEdit={onEdit}
        onDelete={onDelete}
        onComplete={onComplete}
        onConvertToWarranty={onConvertToWarranty}
        onOpenDocuments={onOpenDocuments}
      />
    </div>
  )
}

const MobileConstructionWorkListRow = ({
  work,
  users,
  canDelete,
  canAdvance,
  canMutate,
  onView,
  onEdit,
  onDelete,
  onComplete,
  onConvertToWarranty,
  onOpenDocuments,
}) => {
  const statusColor = CONSTRUCTION_STATUS_BORDER_COLORS[work.status] || '#d9d9d9'
  const percent = getConstructionTimelineProgress(
    work.start_date,
    work.end_date,
    work.status,
    work.excluded_dates,
    work.daily_staffing
  )
  const strokeColor = getConstructionTimelineColor(work.start_date, work.end_date, work.status)
  const startShort = formatMetaDate(work.start_date)
  const endShort = formatMetaDate(work.end_date, true)
  const employeeNames = collectEmployeeNames(work, users)

  return (
    <div className="cw-mobile-row" style={{ borderLeftColor: statusColor }}>
      <div className="cw-mobile-row-body">
        <div className="cw-mobile-row-top">
          <Text type="secondary" style={{ fontSize: 10, flexShrink: 0 }}>
            {work.name || '—'}
          </Text>
          <Tag
            color={getConstructionStatusColor(work.status)}
            style={{ margin: 0, fontSize: 10, borderRadius: 999, padding: '0 5px', flexShrink: 0 }}
          >
            {getConstructionStatusLabel(work.status)}
          </Tag>
          <DueBadge work={work} />
        </div>
        <div className="cw-mobile-row-title" onClick={() => onView(work)}>
          <HomeOutlined style={{ color: '#1677ff', marginRight: 4, fontSize: 12 }} />
          {work.building_name || 'Chưa có công trình'}
        </div>
        <div className="cw-mobile-row-progress">
          <div style={{ flex: 1 }}>
            <Progress percent={percent} size="small" showInfo={false} strokeColor={strokeColor} />
          </div>
          <Text style={{ fontSize: 11, fontWeight: 700, color: strokeColor, flexShrink: 0 }}>
            {percent}%
          </Text>
        </div>
        <div className="cw-mobile-row-meta">
          <span>
            {startShort || '—'} → {endShort || '—'}
          </span>
          {work.leader_name && <span>{work.leader_name}</span>}
          {employeeNames.length > 0 && (
            <span>{formatEmployeeCountLabel(employeeNames.length)}</span>
          )}
        </div>
      </div>
      <MobileActions
        work={work}
        canDelete={canDelete}
        canAdvance={canAdvance}
        canMutate={canMutate}
        onEdit={onEdit}
        onDelete={onDelete}
        onComplete={onComplete}
        onConvertToWarranty={onConvertToWarranty}
        onOpenDocuments={onOpenDocuments}
        compact
      />
    </div>
  )
}

const ConstructionWorkMobileList = ({
  data,
  users,
  loading,
  pagination,
  listView = false,
  isProjectManager = false,
  onPaginationChange,
  onView,
  onEdit,
  onDelete,
  onComplete,
  onConvertToWarranty,
  onOpenDocuments,
}) => {
  const { canEdit, canDelete, user } = useModulePermission('assignments_construction')
  // Tự xác định PM từ auth (không chỉ dựa prop) để tránh lệch sau deploy/cache
  const isPm = isProjectManager || isProjectManagerRole(user)

  const pageData = useMemo(() => {
    const start = (pagination.current - 1) * pagination.pageSize
    return (data || []).slice(start, start + pagination.pageSize)
  }, [data, pagination.current, pagination.pageSize])

  const totalCount = data?.length || 0
  const totalPages = Math.max(1, Math.ceil(totalCount / pagination.pageSize))

  if (loading) {
    return (
      <div className="cw-mobile-list">
        {[1, 2, 3].map((i) => (
          <Card
            key={i}
            loading
            style={{ borderRadius: 14, borderLeft: '5px solid #d9d9d9' }}
          />
        ))}
      </div>
    )
  }

  if (totalCount === 0) {
    return (
      <div className="dispatch-table-empty-state" style={{ padding: '40px 16px' }}>
        <div className="dispatch-table-empty-title">Chưa có công việc thi công phù hợp bộ lọc</div>
        <div className="dispatch-table-empty-subtitle">
          Thử thay đổi tiêu chí lọc hoặc thêm công việc mới.
        </div>
      </div>
    )
  }

  const Item = listView ? MobileConstructionWorkListRow : MobileConstructionWorkCard

  return (
    <>
      <div className={listView ? 'cw-mobile-list cw-mobile-list-compact' : 'cw-mobile-list'}>
        {pageData.map((work) => (
          <Item
            key={work.id}
            work={work}
            users={users}
            canDelete={canDelete}
            canAdvance={canAdvanceConstructionStatus(work, { canEdit })}
            canMutate={canMutateConstructionWork(work, {
              canEdit,
              canDelete,
              isProjectManager: isPm,
            })}
            onView={onView}
            onEdit={onEdit}
            onDelete={onDelete}
            onComplete={onComplete}
            onConvertToWarranty={onConvertToWarranty}
            onOpenDocuments={onOpenDocuments}
          />
        ))}
      </div>
      <ListPaginationBar
        totalCount={totalCount}
        current={pagination.current}
        pageSize={pagination.pageSize}
        totalPages={totalPages}
        noun="công việc thi công"
        emptyLabel="Không có công việc thi công nào"
        pageSizeOptions={[10, 20, 50, 100]}
        onPageSizeChange={(size) => onPaginationChange({ current: 1, pageSize: size })}
        onPrev={() =>
          onPaginationChange({
            current: Math.max(1, pagination.current - 1),
            pageSize: pagination.pageSize,
          })
        }
        onNext={() =>
          onPaginationChange({
            current: Math.min(totalPages, pagination.current + 1),
            pageSize: pagination.pageSize,
          })
        }
      />
    </>
  )
}

export default ConstructionWorkMobileList
