import { Button, Popconfirm, Select } from 'antd'
import { DeleteOutlined, HomeOutlined, ToolOutlined, UserOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import './historyTimeline.css'

const STATUS_META = {
  on_time: { tag: 'success', label: 'Đúng hạn' },
  late: { tag: 'error', label: 'Trễ' },
  early: { tag: 'warning', label: 'Sớm' },
}

const dotValue = (value) => {
  if (value === null || value === undefined || value === '') return Number.POSITIVE_INFINITY
  const n = Number(value)
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY
}

const timeValue = (value) => {
  if (!value) return Number.POSITIVE_INFINITY
  const t = dayjs(value).valueOf()
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY
}

export const groupHistoryBySystem = (records = []) => {
  const map = new Map()
  records.forEach((record) => {
    const rawName = (record.system_type_name || '').trim()
    const key = record.system_type_id != null ? `id:${record.system_type_id}` : `name:${rawName || '__none__'}`
    if (!map.has(key)) {
      map.set(key, {
        key,
        systemTypeName: rawName,
        items: [],
      })
    }
    map.get(key).items.push(record)
  })

  const groups = Array.from(map.values())
  groups.sort((a, b) => {
    const aNamed = Boolean(a.systemTypeName)
    const bNamed = Boolean(b.systemTypeName)
    if (aNamed !== bNamed) return aNamed ? -1 : 1
    return a.systemTypeName.localeCompare(b.systemTypeName, 'vi')
  })
  groups.forEach((group) => {
    group.items.sort((a, b) => {
      const byDot = dotValue(a.so_thu_tu_dot) - dotValue(b.so_thu_tu_dot)
      if (byDot !== 0) return byDot
      const byDate = timeValue(a.ngay_thuc_hien) - timeValue(b.ngay_thuc_hien)
      if (byDate !== 0) return byDate
      return (Number(a.id) || 0) - (Number(b.id) || 0)
    })
  })
  return groups
}

const formatDate = (value) => (value ? dayjs(value).format('DD/MM/YYYY') : '')

const statusPresentation = (item) => {
  const meta = STATUS_META[item.trang_thai]
  if (!meta) return null
  const days = Number(item.thoi_gian_tre)
  if (item.trang_thai === 'late' && Number.isFinite(days) && days > 0) {
    return { ...meta, label: `Trễ ${days} ngày` }
  }
  if (item.trang_thai === 'early' && Number.isFinite(days) && days < 0) {
    return { ...meta, label: `Sớm ${Math.abs(days)} ngày` }
  }
  return meta
}

const dateRange = (item) => {
  const start = formatDate(item.ngay_thuc_hien)
  const end = formatDate(item.ngay_ket_thuc)
  if (!start) return '—'
  if (end && end !== start) return `${start} → ${end}`
  return start
}

const HistoryMarker = ({ item, showConnector, canDelete, onView, onDelete }) => {
  const status = statusPresentation(item)
  const tone = item.trang_thai || 'none'
  const openDetail = () => onView?.(item)
  const roundLabel = item.so_thu_tu_dot != null && item.so_thu_tu_dot !== ''
    ? `Đợt ${item.so_thu_tu_dot}`
    : 'Chưa gắn đợt'
  return (
    <div className={`history-tl-node history-tl-node--${tone}`}>
      <div className="history-tl-rail" aria-hidden="true">
        <span className={`history-tl-dot history-tl-dot--${tone}`} />
        {showConnector ? <span className="history-tl-connector" /> : null}
      </div>
      <div className={`history-tl-card history-tl-card--${tone}`}>
        {canDelete ? (
          <div className="history-tl-card-actions">
            <Popconfirm
              title="Xác nhận xóa"
              description="Xóa công việc bảo trì này? Đợt tương ứng trong kế hoạch sẽ trở về «Chưa làm»."
              onConfirm={() => onDelete?.(item.id)}
              okText="Xóa"
              okType="danger"
              cancelText="Hủy"
            >
              <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xóa" />
            </Popconfirm>
          </div>
        ) : null}
        <div
          className="history-tl-card-body"
          role="button"
          tabIndex={0}
          onClick={openDetail}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              openDetail()
            }
          }}
        >
          <div className="history-tl-card-top">
            <span className="history-tl-round">{roundLabel}</span>
            {status ? <span className={`history-tl-status history-tl-status--${tone}`}>{status.label}</span> : null}
          </div>
          <div className="history-tl-card-date">{dateRange(item)}</div>
          {item.han_dot_den ? (
            <div className="history-tl-card-window" title="Khung đợt chuẩn theo hợp đồng">
              Khung đợt {formatDate(item.han_dot_tu)} – {formatDate(item.han_dot_den)}
            </div>
          ) : null}
          {item.leader_name ? (
            <div className="history-tl-card-leader">
              <UserOutlined />
              <span>{item.leader_name}</span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

const HistoryBuildingTimeline = ({
  systems = [],
  buildingName,
  zoneName,
  taskCount = 0,
  systemCount = 0,
  layout = 'horizontal',
  canDelete = false,
  onView,
  onDelete,
}) => (
  <div className={`history-tl${layout === 'vertical' ? ' history-tl--vertical' : ''}`}>
    <div className="history-tl-summary">
      <div className="history-tl-summary-main">
        <span className="history-tl-summary-title">
          <HomeOutlined />
          {buildingName || 'Công trình'}
        </span>
        {zoneName ? <span className="history-tl-chip">{zoneName}</span> : null}
        <span className="history-tl-chip">{taskCount} mốc</span>
        <span className="history-tl-chip">{systemCount} hệ</span>
      </div>
      <div className="history-tl-legend">
        <span className="history-tl-legend-item">
          <i className="history-tl-dot history-tl-dot--on_time" /> Đúng hạn
        </span>
        <span className="history-tl-legend-item">
          <i className="history-tl-dot history-tl-dot--late" /> Trễ
        </span>
        <span className="history-tl-legend-item">
          <i className="history-tl-dot history-tl-dot--early" /> Sớm
        </span>
      </div>
    </div>
    {systems.map((system) => (
      <div className="history-tl-row" key={system.key}>
        <div className="history-tl-system">
          <span className="history-tl-system-icon">
            <ToolOutlined />
          </span>
          <span className="history-tl-system-name">{system.systemTypeName || 'Chưa gắn hệ'}</span>
          <span className="history-tl-system-count">{system.items.length} mốc</span>
        </div>
        <div className="history-tl-track">
          {system.items.map((item, index) => (
            <HistoryMarker
              key={item.id}
              item={item}
              showConnector={index < system.items.length - 1}
              canDelete={canDelete}
              onView={onView}
              onDelete={onDelete}
            />
          ))}
        </div>
      </div>
    ))}
  </div>
)

export const HistorySystemPager = ({
  current,
  pageSize,
  total,
  compact = false,
  onPageChange,
  onPageSizeChange,
}) => {
  if (!total) return null
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const start = (current - 1) * pageSize + 1
  const end = Math.min(current * pageSize, total)
  return (
    <div className={`history-tl-pager${compact ? ' history-tl-pager--compact' : ''}`}>
      <span style={{ color: 'rgba(0,0,0,0.65)', fontSize: compact ? 13 : 14 }}>
        {`${start}-${end} của ${total} hệ`}
      </span>
      <span style={{ color: 'rgba(0,0,0,0.45)', fontSize: 14 }}>Hiển thị:</span>
      <Select
        value={pageSize}
        onChange={(size) => onPageSizeChange(Number(size))}
        getPopupContainer={(node) => node?.parentElement || document.body}
        options={[5, 10, 20].map((n) => ({ value: n, label: compact ? `${n}/trang` : `${n} hệ / trang` }))}
        style={{ width: compact ? 90 : 130 }}
        size="small"
      />
      <Button size="small" disabled={current <= 1} onClick={() => onPageChange(current - 1)}>
        Trước
      </Button>
      {!compact ? (
        <span style={{ fontSize: 14 }}>
          Trang {current} / {pageCount}
        </span>
      ) : null}
      <Button size="small" disabled={current >= pageCount} onClick={() => onPageChange(current + 1)}>
        Sau
      </Button>
    </div>
  )
}

export default HistoryBuildingTimeline
