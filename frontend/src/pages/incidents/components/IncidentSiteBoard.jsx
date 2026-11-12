import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Empty, Input, Popconfirm, Popover, Segmented, Space, Tag, Tooltip } from 'antd'
import {
  CheckOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  ExclamationCircleFilled,
  EyeOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PlayCircleFilled,
  RightOutlined,
} from '@ant-design/icons'
import { TONE } from '../../../theme'
import useIsMobile from '../../../hooks/useIsMobile'
import { colorIncidentPriority, labelIncidentPriority } from '../../../constants/incidentRepairLabels'
import {
  assigneeNames,
  buildIncidentSiteMatrix,
  describeIncidentDeadline,
  formatIncidentRange,
  groupIncidentBoard,
  incidentToneLabel,
  incidentToneOf,
  isIncidentActive,
  isIncidentOpen,
  leaderName,
  shortIncidentDate,
  systemIncidentTone,
} from '../incidentBoardModel'
// Cùng bố cục với "Theo công trình" của Điều phối bảo trì (msb-*): danh sách trái + ma trận phải
import { MobileDetailBar, MobileSheet, MobileSystemCards, readScroll, restoreScroll } from '../../../components/siteBoard/SiteBoardMobile'
import '../../assignments/components/maintenanceSiteBoard.css'
import './incidentSiteBoard.css'

/**
 * Tab "Theo công trình" của Sự cố — Danh sách công trình (trái) + chi tiết (phải): khối sự cố đang mở
 * và ma trận Hệ thống × Tháng (theo ngày báo). Dữ liệu = groupIncidentBoard (tông theo trạng thái sự cố,
 * "Hoàn thành trước" = phiếu xong cũ hơn); Xem / Sửa / Xong / Xóa / Xuất gọi đúng handler của trang.
 */
const TONE_OF = {
  open: TONE.danger,
  pending: TONE.warning,
  in_progress: TONE.info,
  resolved: TONE.success,
  past: TONE.accent,
  closed: TONE.neutral,
}
const TAG_COLOR = {
  open: 'error', pending: 'warning', in_progress: 'processing', resolved: 'success', past: 'purple', closed: 'default',
}
const DEADLINE_COLOR = { danger: 'error', warning: 'warning', success: 'success', neutral: 'default' }
const LEGEND = [
  ['open', 'Ghi nhận'],
  ['pending', 'Chờ thực hiện'],
  ['in_progress', 'Đang làm'],
  ['past', 'Hoàn thành trước'],
  ['resolved', 'Hoàn thành gần nhất'],
]
const CELL_SHOWN = 3

const fold = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const toneStyle = (tone) => ({
  '--msb-tone': (TONE_OF[tone] || TONE.neutral).color,
  '--msb-tone-bg': (TONE_OF[tone] || TONE.neutral).bg,
})

const ToneIcon = ({ tone }) => {
  if (tone === 'open') return <ExclamationCircleFilled />
  if (tone === 'in_progress') return <PlayCircleFilled />
  if (tone === 'pending') return <ClockCircleOutlined />
  return <CheckOutlined />
}

/** Nội dung popover của một sự cố: chi tiết + thao tác */
const IncidentPopover = ({ record, canEdit, canDelete, onView, onEdit, onResolve, onDelete, onDone }) => {
  const tone = incidentToneOf(record)
  const deadline = describeIncidentDeadline(record)
  const names = assigneeNames(record).join(', ')
  const run = (fn) => () => { onDone(); fn?.(record) }
  return (
    <div className="msb-pop">
      <div className="msb-pop-head">
        <strong>{record.title || 'Sự cố'}</strong>
        <Tag color={TAG_COLOR[tone] || 'default'} style={{ margin: 0 }}>{incidentToneLabel(tone)}</Tag>
      </div>
      <Space wrap size={4}>
        {record.priority && (
          <Tag color={colorIncidentPriority(record.priority)} style={{ margin: 0 }}>
            {labelIncidentPriority(record.priority)}
          </Tag>
        )}
        {deadline && (
          <Tooltip title={deadline.title}>
            <Tag color={DEADLINE_COLOR[deadline.tone] || 'default'} style={{ margin: 0 }}>{deadline.text}</Tag>
          </Tooltip>
        )}
      </Space>
      {record.error_description && <div className="isb-pop-desc">{record.error_description}</div>}
      <div className="msb-pop-line">{formatIncidentRange(record)}</div>
      <div className="msb-pop-line"><span className="wqp-muted">Phụ trách: </span>{leaderName(record) || '—'}</div>
      <div className="msb-pop-line"><span className="wqp-muted">Thực hiện: </span>{names || '—'}</div>
      <Space wrap size={6} className="msb-pop-actions">
        <Button size="small" icon={<EyeOutlined />} onClick={run(onView)}>Xem</Button>
        {canEdit && <Button size="small" icon={<EditOutlined />} onClick={run(onEdit)}>Sửa</Button>}
        {canEdit && isIncidentActive(record.status) && (
          <Popconfirm
            title="Xác nhận hoàn thành?"
            description="Trạng thái → Hoàn thành. Thời gian kết thúc = lúc xác nhận."
            okText="Xác nhận"
            cancelText="Hủy"
            onConfirm={run(onResolve)}
          >
            <Button size="small" type="primary" icon={<CheckOutlined />}>Xong</Button>
          </Popconfirm>
        )}
        {canDelete && (
          <Popconfirm
            title="Xóa sự cố"
            description="Bạn có chắc chắn muốn xóa sự cố này?"
            okText="Xóa"
            okType="danger"
            cancelText="Hủy"
            onConfirm={() => { onDone(); onDelete?.(record.id) }}
          >
            <Button size="small" danger icon={<DeleteOutlined />}>Xóa</Button>
          </Popconfirm>
        )}
      </Space>
    </div>
  )
}

/** Nút một sự cố trong ô ma trận */
const IncidentChip = ({ record, open, onOpenChange, popoverProps }) => {
  const tone = incidentToneOf(record)
  const deadline = isIncidentOpen(record) ? describeIncidentDeadline(record) : null
  const late = deadline?.tone === 'danger'
  return (
    <Popover
      trigger="click"
      placement="bottom"
      open={open}
      onOpenChange={onOpenChange}
      content={<IncidentPopover record={record} {...popoverProps} />}
    >
      <button
        type="button"
        className={`msb-task is-${tone}${late ? ' isb-late' : ''}`}
        style={toneStyle(tone)}
        title={`${record.title || 'Sự cố'} · ${incidentToneLabel(tone)}${late ? ` · ${deadline.text}` : ''}`}
      >
        <ToneIcon tone={tone} />
        <span>{shortIncidentDate(record)}</span>
      </button>
    </Popover>
  )
}

const SiteListItem = ({ building, selected, onSelect, mobile }) => {
  const top = building.statusBadges?.[0]
  const hasOpen = building.openCount > 0
  return (
    <li>
      <button
        type="button"
        className={`msb-site${selected ? ' is-selected' : ''}${hasOpen ? ' has-active' : ''}`}
        aria-current={selected ? 'true' : undefined}
        onClick={onSelect}
      >
        <span className="msb-site-main">
          <span className="msb-site-name">{building.buildingName}</span>
          <span className="wqp-muted">{`${building.systems.length} hệ · ${building.taskCount} sự cố`}</span>
        </span>
        <span className="msb-site-side">
          <span className="msb-site-dots" aria-hidden="true">
            {building.systems.slice(0, 6).map((system) => (
              <i key={system.key} className="msb-dot" style={toneStyle(systemIncidentTone(system))} title={system.systemName} />
            ))}
            {building.systems.length > 6 && <span className="wqp-muted">+{building.systems.length - 6}</span>}
          </span>
          <span
            className={`msb-site-status${hasOpen ? ' isb-site-open' : ''}`}
            style={hasOpen ? toneStyle(top?.key) : undefined}
          >
            {hasOpen ? `${top.label} · ${top.count}` : 'Không có sự cố đang mở'}
          </span>
        </span>
        {mobile && <RightOutlined className="msb-site-chevron" />}
      </button>
    </li>
  )
}

const SiteDetail = ({
  building,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onResolve,
  onResolveAll,
  onDelete,
  exportingKey,
  onExport,
  isMobile,
  onBack,
}) => {
  const [openCell, setOpenCell] = useState(null)
  const [sheetRecord, setSheetRecord] = useState(null)
  const matrix = useMemo(() => buildIncidentSiteMatrix(building), [building])
  const records = building.systems.flatMap((system) => system.items.map((item) => ({ item, systemName: system.systemName })))
  const allRecords = records.map((r) => r.item)
  const openRecords = records.filter((r) => isIncidentOpen(r.item))
  const activeRecords = allRecords.filter((item) => isIncidentActive(item.status))
  const openTone = building.statusBadges?.[0]?.key
  const popoverProps = {
    canEdit,
    canDelete,
    onView,
    onEdit,
    onResolve,
    onDelete,
    onDone: () => setOpenCell(null),
  }
  const chip = (record, prefix) => {
    const key = `${prefix}:${record.id}`
    return (
      <IncidentChip
        key={record.id}
        record={record}
        open={openCell === key}
        onOpenChange={(v) => setOpenCell(v ? key : null)}
        popoverProps={popoverProps}
      />
    )
  }

  const exportButtons = (
    <>
      <Tooltip title="Xuất Excel">
        <Button
          size={isMobile ? 'middle' : 'small'}
          icon={<FileExcelOutlined />}
          aria-label="Xuất Excel"
          loading={exportingKey === `${building.key}:excel`}
          disabled={Boolean(exportingKey)}
          onClick={() => onExport('excel', allRecords, building.buildingName)}
        />
      </Tooltip>
      <Tooltip title="Xuất PDF">
        <Button
          size={isMobile ? 'middle' : 'small'}
          icon={<FilePdfOutlined />}
          aria-label="Xuất PDF"
          loading={exportingKey === `${building.key}:pdf`}
          disabled={Boolean(exportingKey)}
          onClick={() => onExport('pdf', allRecords, building.buildingName)}
        />
      </Tooltip>
    </>
  )

  return (
    <section className="msb-detail" aria-label={`Chi tiết ${building.buildingName}`}>
      {isMobile ? (
        <MobileDetailBar
          title={building.buildingName}
          subtitle={`${building.systems.length} hệ · ${building.taskCount} sự cố`}
          onBack={onBack}
          extra={exportButtons}
        />
      ) : (
        <div className="msb-detail-head">
          <div className="msb-detail-title">
            <strong>{building.buildingName}</strong>
            <span className="wqp-muted">
              {`${building.systems.length} hệ thống · ${building.taskCount} sự cố`}
            </span>
          </div>
          <Space wrap size={6}>{exportButtons}</Space>
        </div>
      )}

      {openRecords.length ? (
        <div className="msb-active" style={toneStyle(openTone)}>
          <div className="msb-active-main">
            <span className="msb-active-label">
              {`Đang mở · ${openRecords.length} sự cố`}
              <span className="isb-badges">
                {(building.statusBadges || []).filter((b) => b.key !== 'resolved' && b.count > 0).map((b) => (
                  <Tag key={b.key} color={b.color} style={{ margin: 0 }}>{`${b.label} · ${b.count}`}</Tag>
                ))}
              </span>
            </span>
            <span className="msb-active-chips">
              {openRecords.map(({ item, systemName }) => (
                <button
                  type="button"
                  key={item.id}
                  className="msb-chip isb-open-chip"
                  style={toneStyle(incidentToneOf(item))}
                  onClick={() => onView?.(item)}
                  title="Xem chi tiết"
                >
                  <i className="msb-dot" aria-hidden="true" />
                  <strong>{item.title || 'Sự cố'}</strong>
                  <span className="wqp-muted">{systemName}</span>
                  {(() => {
                    const d = describeIncidentDeadline(item)
                    return d?.tone === 'danger' ? <span className="isb-late-text">{d.text}</span> : null
                  })()}
                </button>
              ))}
            </span>
          </div>
          {canEdit && activeRecords.length > 0 && (
            <Popconfirm
              title="Xác nhận hoàn thành"
              description={activeRecords.length > 1
                ? `Đánh dấu đã xử lý ${activeRecords.length} sự cố đang làm của công trình này?`
                : 'Trạng thái → Hoàn thành. Thời gian kết thúc = lúc xác nhận.'}
              okText="Xác nhận"
              cancelText="Hủy"
              onConfirm={() => onResolveAll?.(activeRecords)}
            >
              <Button type="primary" icon={<CheckOutlined />}>
                {activeRecords.length > 1 ? `Xong ${activeRecords.length} sự cố đang làm` : 'Xong sự cố đang làm'}
              </Button>
            </Popconfirm>
          )}
        </div>
      ) : (
        <div className="msb-idle wqp-muted">Không có sự cố đang mở</div>
      )}

      {isMobile ? (
        <>
          <MobileSystemCards
            matrix={matrix}
            rowTone={(row) => (row.openCount ? 'active' : null)}
            rowMeta={(row) => (row.openCount ? `${row.openCount} mở / ${row.total}` : `${row.total} sự cố`)}
            renderChip={(record, col) => {
              const tone = incidentToneOf(record)
              const deadline = isIncidentOpen(record) ? describeIncidentDeadline(record) : null
              const late = deadline?.tone === 'danger'
              return (
                <button
                  type="button"
                  className={`sbm-chip is-${tone}${late ? ' is-late-deadline' : ''}`}
                  style={toneStyle(tone)}
                  onClick={() => setSheetRecord(record)}
                >
                  <span className="sbm-chip-label">{col.label}</span>
                  <span className="sbm-chip-date"><ToneIcon tone={tone} />{shortIncidentDate(record)}</span>
                </button>
              )
            }}
          />
          <div className="msb-legend" aria-hidden="true">
            {LEGEND.map(([tone, label]) => (
              <span key={tone}><i className="msb-dot" style={toneStyle(tone)} />{label}</span>
            ))}
          </div>
          <p className="wqp-muted sbm-note">Chạm một sự cố để xem hạn xử lý, người làm và thao tác; viền đỏ = quá hạn xử lý.</p>
          <MobileSheet open={Boolean(sheetRecord)} onClose={() => setSheetRecord(null)}>
            {sheetRecord && (
              <IncidentPopover record={sheetRecord} {...popoverProps} onDone={() => setSheetRecord(null)} />
            )}
          </MobileSheet>
        </>
      ) : (
      <>
      <div className="msb-matrix-scroll">
        <table className="msb-matrix">
          <thead>
            <tr>
              <th scope="col" className="msb-sys-col">Hệ thống</th>
              {matrix.columns.map((col) => (
                <th key={col.key} scope="col" className={col.isCurrent ? 'isb-current' : undefined}>{col.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.key} className={row.openCount ? 'is-active' : undefined}>
                <th scope="row" className="msb-sys-col">
                  {row.systemName}
                  <span className="isb-sys-count wqp-muted">
                    {row.openCount ? `${row.openCount} mở / ${row.total}` : row.total}
                  </span>
                </th>
                {matrix.columns.map((col) => {
                  const cell = row.cells[col.key] || []
                  const shown = cell.length > CELL_SHOWN ? cell.slice(-CELL_SHOWN) : cell
                  const hidden = cell.length - shown.length
                  return (
                    <td key={col.key} className={col.isCurrent ? 'isb-current' : undefined}>
                      <div className="msb-cell">
                        {hidden > 0 && (
                          <Popover
                            trigger="click"
                            placement="bottom"
                            title={`${row.systemName} · ${col.label} · ${cell.length} sự cố`}
                            content={(
                              <div className="isb-more">
                                {cell.map((record) => chip(record, `more:${row.key}:${col.key}`))}
                              </div>
                            )}
                          >
                            <button type="button" className="isb-more-btn">{`+${hidden} sự cố`}</button>
                          </Popover>
                        )}
                        {shown.map((record) => chip(record, row.key))}
                        {!cell.length && <span className="msb-empty-cell" aria-hidden="true">·</span>}
                      </div>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="wqp-muted msb-note">
        Cột = tháng báo sự cố (theo năm vận hành đang lọc). Bấm ô để xem hạn xử lý, người làm và thao tác; viền đỏ = đã quá hạn xử lý.
      </p>
      </>
      )}
    </section>
  )
}

const IncidentSiteBoard = ({
  items = [],
  rounds = [],
  loading = false,
  canEdit = false,
  canDelete = false,
  onView,
  onEdit,
  onDelete,
  onResolve,
  onResolveAll,
  onExportBuilding,
}) => {
  const isMobile = useIsMobile()
  const buildings = useMemo(() => groupIncidentBoard(items, rounds).map((b) => ({
    ...b,
    openCount: b.systems.reduce((n, s) => n + s.items.filter(isIncidentOpen).length, 0),
  })), [items, rounds])
  const [keyword, setKeyword] = useState('')
  const [scope, setScope] = useState('all')
  const [selectedKey, setSelectedKey] = useState(null)
  const [exportingKey, setExportingKey] = useState(null)
  const detailRef = useRef(null)

  const openTotal = buildings.filter((b) => b.openCount > 0).length
  const visible = useMemo(() => {
    const q = fold(keyword.trim())
    return buildings.filter((b) => (scope !== 'open' || b.openCount > 0) && (
      !q || fold(`${b.buildingName} ${b.systems.map((s) => s.systemName).join(' ')}`).includes(q)
    ))
  }, [buildings, keyword, scope])
  // Desktop luôn có một công trình đang mở (mặc định dòng đầu); mobile chỉ mở khi người dùng chạm
  const selected = isMobile
    ? (buildings.find((b) => b.key === selectedKey) || null)
    : (visible.find((b) => b.key === selectedKey) || visible[0] || null)
  const listScrollRef = useRef(0)
  const prevKeyRef = useRef(selectedKey)

  useEffect(() => {
    const changed = prevKeyRef.current !== selectedKey
    prevKeyRef.current = selectedKey
    if (!isMobile || !changed) return
    // Vào chi tiết: lên đầu bảng; quay lại: trả về đúng chỗ đang cuộn trong danh sách
    if (selectedKey) detailRef.current?.scrollIntoView({ block: 'start' })
    else restoreScroll(detailRef.current, listScrollRef.current)
  }, [isMobile, selectedKey])

  const openSite = (key) => {
    if (isMobile) listScrollRef.current = readScroll(detailRef.current)
    setSelectedKey(key)
  }

  const exportBuilding = async (type, records, buildingName) => {
    if (exportingKey || !onExportBuilding || !selected) return
    setExportingKey(`${selected.key}:${type}`)
    try {
      await onExportBuilding(type, records, buildingName)
    } finally {
      setExportingKey(null)
    }
  }

  if (!buildings.length) {
    if (loading) return <div className="msb-empty" />
    return (
      <Empty className="msb-empty" description="Chưa có sự cố phù hợp bộ lọc" image={Empty.PRESENTED_IMAGE_SIMPLE} />
    )
  }

  if (isMobile && selected) {
    return (
      <div ref={detailRef} className="msb is-mobile">
        <SiteDetail
          key={selected.key}
          building={selected}
          canEdit={canEdit}
          canDelete={canDelete}
          onView={onView}
          onEdit={onEdit}
          onResolve={onResolve}
          onResolveAll={onResolveAll}
          onDelete={onDelete}
          exportingKey={exportingKey}
          onExport={exportBuilding}
          isMobile
          onBack={() => setSelectedKey(null)}
        />
      </div>
    )
  }

  return (
    <div ref={detailRef} className={`msb${isMobile ? ' is-mobile' : ''}`}>
      <aside className="msb-list" aria-label="Danh sách công trình">
        <div className="msb-list-tools">
          <Input.Search
            allowClear
            placeholder="Tìm công trình, hệ thống…"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            aria-label="Tìm công trình"
          />
          <Segmented
            block
            size="small"
            value={scope}
            onChange={setScope}
            options={[
              { label: `Tất cả · ${buildings.length}`, value: 'all' },
              { label: `Đang mở · ${openTotal}`, value: 'open' },
            ]}
          />
        </div>
        {visible.length ? (
          <ul className="msb-sites">
            {visible.map((building) => (
              <SiteListItem
                key={building.key}
                building={building}
                selected={!isMobile && selected?.key === building.key}
                onSelect={() => openSite(building.key)}
                mobile={isMobile}
              />
            ))}
          </ul>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có công trình khớp" />
        )}
        <div className="msb-legend" aria-hidden="true">
          {LEGEND.map(([tone, label]) => (
            <span key={tone}><i className="msb-dot" style={toneStyle(tone)} />{label}</span>
          ))}
        </div>
      </aside>

      {!isMobile && (
      <div className="msb-detail-wrap">
        {selected ? (
          <SiteDetail
            key={selected.key}
            building={selected}
            canEdit={canEdit}
            canDelete={canDelete}
            onView={onView}
            onEdit={onEdit}
            onResolve={onResolve}
            onResolveAll={onResolveAll}
            onDelete={onDelete}
            exportingKey={exportingKey}
            onExport={exportBuilding}
          />
        ) : (
          <Empty className="msb-empty" image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chọn một công trình" />
        )}
      </div>
      )}
    </div>
  )
}

export default IncidentSiteBoard
