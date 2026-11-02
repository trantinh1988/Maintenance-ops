import { useMemo, useState } from 'react'
import { Button, Empty, Pagination, Popconfirm, Segmented, Tag, Tooltip } from 'antd'
import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  HomeOutlined,
  RightOutlined,
  ToolOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { colorIncidentPriority, labelIncidentPriority } from '../../../constants/incidentRepairLabels'
import {
  assigneeNames,
  formatIncidentRange,
  groupIncidentBoard,
  incidentStatusKey,
  incidentToneLabel,
  isIncidentActive,
  leaderName,
} from '../incidentBoardModel'
import './incidentWorkBoard.css'

const TONE_COLOR = {
  in_progress: 'processing',
  past: 'purple',
  open: 'error',
  pending: 'warning',
  resolved: 'success',
  closed: 'default',
}

export function IncidentViewSwitch({ value, onChange }) {
  return (
    <Segmented
      value={value}
      onChange={onChange}
      options={[
        { label: 'Hàng đợi', value: 'queue' },
        { label: 'Theo công trình', value: 'board' },
        { label: 'Danh sách', value: 'table' },
      ]}
    />
  )
}

const stop = (event) => event.stopPropagation()

const IncidentCard = ({
  record,
  showConnector,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onDelete,
  onResolve,
}) => {
  const tone = record.tone || incidentStatusKey(record.status)
  const active = isIncidentActive(record.status)
  const names = assigneeNames(record).join(', ')
  return (
    <div className="iwb-node">
      <div className="iwb-rail" aria-hidden="true">
        <span className={`iwb-dot iwb-dot--${tone}`} />
        {showConnector ? <span className="iwb-connector" /> : null}
      </div>
      <div className={`iwb-task iwb-task--${tone}`}>
        <div className="iwb-task-top">
          <span className="iwb-code">{record.title || 'Sự cố'}</span>
          <Tag color={TONE_COLOR[tone] || 'default'} style={{ margin: 0 }}>
            {incidentToneLabel(tone)}
          </Tag>
        </div>
        <div className="iwb-when">{formatIncidentRange(record)}</div>
        {record.priority ? (
          <div className="iwb-line">
            <Tag color={colorIncidentPriority(record.priority)} style={{ margin: 0 }}>
              {labelIncidentPriority(record.priority)}
            </Tag>
          </div>
        ) : null}
        {record.error_description ? (
          <div className="iwb-error">{record.error_description}</div>
        ) : null}
        <div className="iwb-line">
          <span className="iwb-k">Phụ trách: </span>
          {leaderName(record) || 'Chưa ghi'}
        </div>
        <div className="iwb-line">
          <span className="iwb-k">Nhân viên: </span>
          {names || 'Chưa ghi'}
        </div>
        <div className="iwb-actions" onClick={stop}>
          <Button
            type="text"
            size="small"
            icon={<EyeOutlined />}
            aria-label="Chi tiết"
            title="Chi tiết"
            onClick={() => onView?.(record)}
          />
          {active && canEdit && (
            <Popconfirm
              title="Xác nhận hoàn thành?"
              description="Trạng thái → Hoàn thành. Thời gian kết thúc = lúc xác nhận."
              onConfirm={() => onResolve?.(record)}
              okText="Xác nhận"
              cancelText="Hủy"
            >
              <Button
                type="text"
                size="small"
                icon={<CheckOutlined />}
                aria-label="Xong"
                title="Xong"
                style={{ color: '#52c41a' }}
              />
            </Popconfirm>
          )}
          {canEdit && (
            <Button
              type="text"
              size="small"
              icon={<EditOutlined />}
              aria-label="Sửa"
              title="Sửa"
              onClick={() => onEdit?.(record)}
            />
          )}
          {canDelete && (
            <Popconfirm
              title="Xóa sự cố"
              description="Bạn có chắc chắn muốn xóa sự cố này?"
              onConfirm={() => onDelete?.(record.id)}
              okText="Xóa"
              cancelText="Hủy"
              okButtonProps={{ danger: true }}
            >
              <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xóa" title="Xóa" />
            </Popconfirm>
          )}
        </div>
      </div>
    </div>
  )
}

const BuildingBlock = ({
  building,
  open,
  onToggle,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onDelete,
  onResolve,
  onResolveAll,
  exportingKey,
  onExport,
}) => {
  const headline = building.headline
  const activeRecords = headline?.jobs?.map((job) => job.record) || []
  const buildingRecords = building.systems.flatMap((system) => system.items)
  return (
    <section className={`iwb-building iwb-building--${building.statusBadges?.[0]?.key || 'idle'}`}>
      <div className="iwb-head">
        <button type="button" className="iwb-toggle" aria-expanded={open} onClick={onToggle}>
          <RightOutlined className={`iwb-caret${open ? ' iwb-caret--open' : ''}`} />
          <span>
            <span className="iwb-title">
              <HomeOutlined />
              {building.buildingName}
              <span className="iwb-meta">
                {`- ${building.systems.length} hệ, ${building.taskCount} sự cố`}
              </span>
            </span>
          </span>
        </button>
        <div className="iwb-head-side" onClick={stop}>
          {(building.statusBadges || []).filter((badge) => badge.key !== 'resolved').map((badge) => (
            <Tag key={badge.key} color={badge.color} style={{ margin: 0 }}>
              {badge.count > 0 ? `${badge.label} · ${badge.count}` : badge.label}
            </Tag>
          ))}
          {open ? (
            <>
              <Tooltip title="Xuất Excel">
                <Button
                  size="small"
                  icon={<FileExcelOutlined />}
                  className="iwb-export-btn iwb-export-btn--excel"
                  aria-label="Xuất Excel"
                  loading={exportingKey === `${building.key}:excel`}
                  disabled={Boolean(exportingKey)}
                  onClick={() => onExport?.('excel', buildingRecords, building.buildingName)}
                />
              </Tooltip>
              <Tooltip title="Xuất PDF">
                <Button
                  size="small"
                  icon={<FilePdfOutlined />}
                  className="iwb-export-btn iwb-export-btn--pdf"
                  aria-label="Xuất PDF"
                  loading={exportingKey === `${building.key}:pdf`}
                  disabled={Boolean(exportingKey)}
                  onClick={() => onExport?.('pdf', buildingRecords, building.buildingName)}
                />
              </Tooltip>
            </>
          ) : null}
          {activeRecords.length > 0 && canEdit ? (
            <Tooltip title="Xác nhận hoàn thành các công việc đang xử lý">
              <span className="iwb-complete-tip">
                <Popconfirm
                  title="Xác nhận hoàn thành"
                  description={
                    activeRecords.length > 1
                      ? `Đánh dấu đã xử lý ${activeRecords.length} sự cố đang xử lý của công trình này?`
                      : 'Trạng thái → Hoàn thành. Thời gian kết thúc = lúc xác nhận.'
                  }
                  onConfirm={() => onResolveAll?.(activeRecords)}
                  okText="Xác nhận"
                  cancelText="Hủy"
                >
                  <Button
                    size="small"
                    type="primary"
                    icon={<CheckOutlined />}
                    aria-label="Xác nhận hoàn thành các công việc đang xử lý"
                  />
                </Popconfirm>
              </span>
            </Tooltip>
          ) : null}
        </div>
        {headline ? (
          <div className="iwb-spotlight">
            <div className="iwb-spotlight-main">
              <ToolOutlined />
              <strong>{headline.systems}</strong>
              <span className="iwb-sep">|</span>
              <span>{headline.range}</span>
            </div>
            <div className="iwb-spotlight-people">
              <UserOutlined />
              <span><span className="iwb-k">Phụ trách </span>{headline.leader}</span>
              <span><span className="iwb-k">Nhân viên </span>{headline.executors}</span>
            </div>
          </div>
        ) : null}
      </div>
      {open ? (
        <div className="iwb-systems">
          {building.systems.map((system) => (
            <div className="iwb-system" key={system.key}>
              <div className="iwb-system-label">
                <ToolOutlined />
                <span>{system.systemName}</span>
                <span className="iwb-system-count">
                  {system.activeCount > 0 ? `${system.activeCount} đang xử lý · ` : ''}
                  {system.items.length} phiếu
                </span>
              </div>
              <div className="iwb-track">
                {system.items.map((item, index) => (
                  <IncidentCard
                    key={item.id}
                    record={item}
                    showConnector={index < system.items.length - 1}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    onView={onView}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onResolve={onResolve}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}

const IncidentWorkBoard = ({
  items = [],
  rounds = [],
  loading = false,
  page = 1,
  pageSize = 6,
  onPageChange,
  compact = false,
  canEdit = false,
  canDelete = false,
  onView,
  onEdit,
  onDelete,
  onResolve,
  onResolveAll,
  onExportBuilding,
}) => {
  const [openKeys, setOpenKeys] = useState(() => new Set())
  const [exportingKey, setExportingKey] = useState(null)
  const buildings = useMemo(() => groupIncidentBoard(items, rounds), [items, rounds])
  const total = buildings.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize) || 1)
  const current = Math.min(Math.max(page, 1), pageCount)
  const visible = buildings.slice((current - 1) * pageSize, current * pageSize)

  const exportBuilding = async (type, records, buildingName, buildingKey) => {
    if (exportingKey || !onExportBuilding) return
    const key = `${buildingKey}:${type}`
    setExportingKey(key)
    try {
      await onExportBuilding(type, records, buildingName)
    } finally {
      setExportingKey(null)
    }
  }

  const toggle = (key) => {
    setOpenKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  if (!total) {
    if (loading) return <div className="iwb-empty" />
    return (
      <Empty
        className="iwb-empty"
        description="Chưa có sự cố phù hợp bộ lọc"
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
    )
  }

  return (
    <div className={`iwb${compact ? ' iwb--vertical' : ''}`}>
      <div className="iwb-legend" aria-hidden="true">
        <span><i className="iwb-dot iwb-dot--in_progress" /> Đang làm</span>
        <span><i className="iwb-dot iwb-dot--past" /> Hoàn thành trước</span>
        <span><i className="iwb-dot iwb-dot--open" /> Ghi nhận</span>
        <span><i className="iwb-dot iwb-dot--pending" /> Chờ thực hiện</span>
        <span><i className="iwb-dot iwb-dot--resolved" /> Hoàn thành</span>
      </div>
      <div className="iwb-list">
        {visible.map((building) => (
          <BuildingBlock
            key={building.key}
            building={building}
            open={openKeys.has(building.key)}
            onToggle={() => toggle(building.key)}
            canEdit={canEdit}
            canDelete={canDelete}
            onView={onView}
            onEdit={onEdit}
            onDelete={onDelete}
            onResolve={onResolve}
            onResolveAll={onResolveAll}
            exportingKey={exportingKey}
            onExport={(type, records, buildingName) => exportBuilding(type, records, buildingName, building.key)}
          />
        ))}
      </div>
      <div className="iwb-pager">
        <Pagination
          size="small"
          current={current}
          pageSize={pageSize}
          total={total}
          showSizeChanger
          pageSizeOptions={[4, 6, 8, 12]}
          showTotal={(count, range) => `${range[0]}-${range[1]} của ${count} công trình`}
          onChange={(nextPage, nextSize) => {
            const sizeChanged = nextSize && nextSize !== pageSize
            onPageChange?.(sizeChanged ? 1 : nextPage, nextSize)
          }}
          locale={{ items_per_page: 'công trình / trang' }}
        />
      </div>
    </div>
  )
}

export default IncidentWorkBoard
