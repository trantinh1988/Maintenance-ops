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
import {
  executorNames,
  formatPeople,
  formatTaskRange,
  groupMaintenanceBoard,
  isTaskActive,
  roundToneLabel,
  taskStatusKey,
} from '../maintenanceBoardModel'
import './maintenanceWorkBoard.css'

const STATUS_COLOR = {
  in_progress: 'processing',
  completed: 'success',
  pending: 'warning',
  past: 'purple',
}

export function MaintenanceViewSwitch({ value, onChange }) {
  return (
    <Segmented
      value={value}
      onChange={onChange}
      options={[
        { label: 'Theo công trình', value: 'board' },
        { label: 'Danh sách', value: 'table' },
      ]}
    />
  )
}

const stop = (event) => {
  event.stopPropagation()
}

const PeopleLine = ({ label, value }) => (
  <span className="mwb-line">
    <span className="mwb-k">{label}: </span>
    {value || 'Chưa ghi'}
  </span>
)

const TaskActions = ({
  record,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onComplete,
  onDelete,
}) => {
  const active = isTaskActive(record.status)
  return (
    <div className="mwb-task-actions" onClick={stop}>
      <Button
        type="text"
        size="small"
        icon={<EyeOutlined />}
        aria-label="Chi tiết"
        title="Chi tiết"
        onClick={() => onView?.(record)}
      />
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
          title="Xác nhận xóa"
          description="Bạn có chắc chắn muốn xóa phân công này?"
          onConfirm={() => onDelete?.(record.id)}
          okText="Xóa"
          okType="danger"
          cancelText="Hủy"
        >
          <Button
            type="text"
            size="small"
            danger
            icon={<DeleteOutlined />}
            aria-label="Xóa"
            title="Xóa"
          />
        </Popconfirm>
      )}
      {active && canEdit && (
        <span className="mwb-task-done">
          <Popconfirm
            title="Xác nhận hoàn thành"
            description="Đánh dấu công việc bảo trì này là hoàn thành?"
            onConfirm={() => onComplete?.(record)}
            okText="Hoàn thành"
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
        </span>
      )}
    </div>
  )
}

const TimelineCard = ({
  record,
  showConnector,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onComplete,
  onDelete,
}) => {
  const tone = record.roundTone || taskStatusKey(record.status)
  const names = formatPeople(executorNames(record))
  const round = record.so_thu_tu_dot != null && record.so_thu_tu_dot !== ''
    ? `Đợt ${record.so_thu_tu_dot}`
    : 'Chưa gắn đợt'
  return (
    <div className="mwb-node">
      <div className="mwb-rail" aria-hidden="true">
        <span className={`mwb-dot mwb-dot--${tone}`} />
        {showConnector ? <span className="mwb-connector" /> : null}
      </div>
      <div className={`mwb-task mwb-task--${tone}`}>
        <div className="mwb-task-top">
          <span className="mwb-round">{round}</span>
          <Tag color={STATUS_COLOR[tone] || 'default'} style={{ margin: 0 }}>
            {roundToneLabel(tone)}
          </Tag>
        </div>
        <div className="mwb-when">{formatTaskRange(record)}</div>
        <PeopleLine label="Phụ trách" value={record.leader_name} />
        <PeopleLine label="Thực hiện" value={names} />
        <TaskActions
          record={record}
          canEdit={canEdit}
          canDelete={canDelete}
          onView={onView}
          onEdit={onEdit}
          onComplete={onComplete}
          onDelete={onDelete}
        />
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
  onComplete,
  onDelete,
  exportingKey,
  onExport,
}) => {
  const headline = building.headline
  const activeRecords = headline?.jobs?.map((job) => job.record) || []
  const buildingRecords = building.systems.flatMap((system) => system.items)
  const metaParts = [
    building.categoryName,
    building.zoneName,
    `${building.systems.length} hệ`,
    `${building.taskCount} việc`,
  ].filter(Boolean)
  return (
    <section className={`mwb-building${building.hasActive ? ' mwb-building--active' : ''}`}>
      <div className="mwb-head">
        <button
          type="button"
          className="mwb-toggle"
          aria-expanded={open}
          onClick={onToggle}
        >
          <RightOutlined className={`mwb-caret${open ? ' mwb-caret--open' : ''}`} />
          <span>
            <span className="mwb-title">
              <HomeOutlined />
              {building.buildingName}
              <span className="mwb-meta">{` - ${metaParts.join(', ')}`}</span>
            </span>
          </span>
        </button>
        <div className="mwb-head-side" onClick={stop}>
          <Tag
            className="mwb-status"
            color={building.hasActive ? 'processing' : 'default'}
            style={{ margin: 0 }}
          >
            {building.hasActive ? `Đang bảo trì · ${building.activeCount}` : building.idleLabel}
          </Tag>
          {open ? (
            <>
              <Tooltip title="Xuất Excel">
                <Button
                  size="small"
                  icon={<FileExcelOutlined />}
                  className="mwb-export-btn mwb-export-btn--excel"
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
                  className="mwb-export-btn mwb-export-btn--pdf"
                  aria-label="Xuất PDF"
                  loading={exportingKey === `${building.key}:pdf`}
                  disabled={Boolean(exportingKey)}
                  onClick={() => onExport?.('pdf', buildingRecords, building.buildingName)}
                />
              </Tooltip>
            </>
          ) : null}
          {activeRecords.length > 0 && canEdit ? (
            <Tooltip title="Xác nhận hoàn thành các công việc đang bảo trì">
              <span className="mwb-complete-tip">
                <Popconfirm
                  title="Xác nhận hoàn thành"
                  description={
                    activeRecords.length > 1
                      ? `Đánh dấu hoàn thành ${activeRecords.length} hệ đang bảo trì của công trình này?`
                      : 'Đánh dấu công việc bảo trì này là hoàn thành?'
                  }
                  onConfirm={() => onComplete?.(activeRecords)}
                  okText="Hoàn thành"
                  cancelText="Hủy"
                >
                  <Button
                    size="small"
                    type="primary"
                    icon={<CheckOutlined />}
                    aria-label="Xác nhận hoàn thành các công việc đang bảo trì"
                  />
                </Popconfirm>
              </span>
            </Tooltip>
          ) : null}
        </div>
        {headline ? (
          <div className="mwb-spotlight">
            <div className="mwb-spotlight-main">
              <ToolOutlined />
              <strong>{headline.systems}</strong>
              <span className="mwb-spotlight-sep">|</span>
              <span>{headline.range}</span>
            </div>
            <div className="mwb-spotlight-people">
              <UserOutlined />
              <span>
                <span className="mwb-k">Phụ trách </span>
                {headline.leader}
              </span>
              <span>
                <span className="mwb-k">Thực hiện </span>
                {headline.executors}
              </span>
            </div>
          </div>
        ) : null}
      </div>
      {open ? (
        <div className="mwb-systems">
          {building.systems.map((system) => (
            <div className="mwb-system" key={system.key}>
              <div className="mwb-system-label">
                <ToolOutlined />
                <span>{system.systemName}</span>
                <span className="mwb-system-count">
                  {system.activeCount > 0 ? `${system.activeCount} đang bảo trì · ` : ''}
                  {system.items.length} mốc
                </span>
              </div>
              <div className="mwb-track">
                {system.items.map((item, index) => (
                  <TimelineCard
                    key={item.id}
                    record={item}
                    showConnector={index < system.items.length - 1}
                    canEdit={canEdit}
                    canDelete={canDelete}
                    onView={onView}
                    onEdit={onEdit}
                    onComplete={onComplete}
                    onDelete={onDelete}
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

const MaintenanceWorkBoard = ({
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
  onComplete,
  onDelete,
  onExportBuilding,
}) => {
  const [openKeys, setOpenKeys] = useState(() => new Set())
  const [exportingKey, setExportingKey] = useState(null)
  const buildings = useMemo(() => groupMaintenanceBoard(items, rounds), [items, rounds])
  const total = buildings.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize) || 1)
  const current = Math.min(Math.max(page, 1), pageCount)
  const visible = buildings.slice((current - 1) * pageSize, current * pageSize)

  const exportBuilding = async (type, records, buildingName, buildingKey) => {
    if (exportingKey || !onExportBuilding) return
    setExportingKey(`${buildingKey}:${type}`)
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
    if (loading) return <div className="mwb-empty" />
    return (
      <Empty
        className="mwb-empty"
        description="Chưa có công việc bảo trì phù hợp bộ lọc"
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
    )
  }

  return (
    <div className={`mwb${compact ? ' mwb--vertical' : ''}`}>
      <div className="mwb-legend" aria-hidden="true">
        <span><i className="mwb-dot mwb-dot--in_progress" /> Đang bảo trì</span>
        <span><i className="mwb-dot mwb-dot--past" /> Đã bảo trì trước</span>
        <span><i className="mwb-dot mwb-dot--pending" /> Chưa làm</span>
        <span><i className="mwb-dot mwb-dot--completed" /> Hoàn thành gần nhất</span>
      </div>
      <div className="mwb-list">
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
            onComplete={onComplete}
            onDelete={onDelete}
            exportingKey={exportingKey}
            onExport={(type, records, buildingName) => exportBuilding(type, records, buildingName, building.key)}
          />
        ))}
      </div>
      <div className="mwb-pager">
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

export default MaintenanceWorkBoard
