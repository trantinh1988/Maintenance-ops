import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Empty, Input, Popconfirm, Popover, Segmented, Space, Tag, Tooltip } from 'antd'
import {
  CheckOutlined,
  ClockCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FilePdfOutlined,
  PlayCircleFilled,
  RightOutlined,
  UserAddOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { TONE } from '../../../theme'
import useIsMobile from '../../../hooks/useIsMobile'
import {
  buildSiteMatrix,
  executorNames,
  formatPeople,
  formatRoundLabel,
  formatTaskRange,
  groupMaintenanceBoard,
  isTaskActive,
  roundToneLabel,
  shortTaskDate,
  stepToneOf,
  systemCurrentTone,
} from '../maintenanceBoardModel'
import { MobileDetailBar, MobileSheet, MobileSystemCards, readScroll, restoreScroll } from '../../../components/siteBoard/SiteBoardMobile'
import './maintenanceSiteBoard.css'

/**
 * Tab "Theo công trình" của Điều phối bảo trì — Danh sách công trình (trái) + chi tiết công trình (phải):
 * khối Đang làm và ma trận Hệ thống × Đợt. Dữ liệu = groupMaintenanceBoard (kỳ hợp đồng hiện tại, cùng luật
 * tông "Hoàn thành trước"); nút Xem / Sửa / Xóa / Hoàn thành / Xuất gọi đúng handler của trang.
 */
// 4 bước (cùng cột Bước của Danh sách): Lên lịch = cam (cần xếp người) · Có người làm = xám · Đang làm = xanh
const TONE_OF = {
  scheduled: TONE.warning,
  staffed: TONE.neutral,
  in_progress: TONE.info,
  pending: TONE.warning,
  completed: TONE.success,
  past: TONE.accent,
}
const TAG_COLOR = { scheduled: 'warning', staffed: 'default', in_progress: 'processing', completed: 'success', pending: 'warning', past: 'purple' }
const LEGEND = [
  ['scheduled', 'Lên lịch'],
  ['staffed', 'Có người làm'],
  ['in_progress', 'Đang làm'],
  ['past', 'Hoàn thành trước'],
  ['completed', 'Hoàn thành gần nhất'],
]

const fold = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const toneOf = (record) => record.roundTone || stepToneOf(record)
const toneStyle = (tone) => ({ '--msb-tone': (TONE_OF[tone] || TONE.neutral).color, '--msb-tone-bg': (TONE_OF[tone] || TONE.neutral).bg })

const ToneIcon = ({ tone }) => {
  if (tone === 'in_progress') return <PlayCircleFilled />
  if (tone === 'staffed') return <UserOutlined />
  if (tone === 'scheduled' || tone === 'pending') return <ClockCircleOutlined />
  return <CheckOutlined />
}

/** Nội dung popover của một ô: chi tiết việc + thao tác */
const TaskPopover = ({ record, canEdit, canDelete, onView, onEdit, onComplete, onDelete, onDone }) => {
  const tone = toneOf(record)
  const names = formatPeople(executorNames(record))
  const run = (fn) => () => { onDone(); fn?.(record) }
  return (
    <div className="msb-pop">
      <div className="msb-pop-head">
        <strong>{formatRoundLabel(record)}</strong>
        <Tag color={TAG_COLOR[tone] || 'default'} style={{ margin: 0 }}>{roundToneLabel(tone)}</Tag>
      </div>
      <div className="msb-pop-line">{formatTaskRange(record)}</div>
      <div className="msb-pop-line"><span className="wqp-muted">Phụ trách: </span>{record.leader_name || '—'}</div>
      <div className="msb-pop-line"><span className="wqp-muted">Thực hiện: </span>{names || '—'}</div>
      <Space wrap size={6} className="msb-pop-actions">
        <Button size="small" icon={<EyeOutlined />} onClick={run(onView)}>Xem</Button>
        {canEdit && (tone === 'scheduled'
          ? <Button size="small" type="primary" icon={<UserAddOutlined />} onClick={run(onEdit)}>Xếp người</Button>
          : <Button size="small" icon={<EditOutlined />} onClick={run(onEdit)}>Sửa</Button>)}
        {canEdit && tone === 'in_progress' && (
          <Button size="small" type="primary" icon={<CheckOutlined />} onClick={run(onComplete)}>Xác nhận hoàn thành</Button>
        )}
        {canDelete && (
          <Popconfirm
            title="Xác nhận xóa"
            description="Bạn có chắc chắn muốn xóa phân công này?"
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

const SiteListItem = ({ building, selected, onSelect, mobile }) => (
  <li>
    <button
      type="button"
      className={`msb-site${selected ? ' is-selected' : ''}${building.hasActive ? ' has-active' : ''}`}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
    >
      <span className="msb-site-main">
        <span className="msb-site-name">{building.buildingName}</span>
        <span className="wqp-muted">{[building.zoneName, `${building.systems.length} hệ`].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="msb-site-side">
        <span className="msb-site-dots" aria-hidden="true">
          {building.systems.slice(0, 6).map((system) => (
            <i key={system.key} className="msb-dot" style={toneStyle(systemCurrentTone(system))} title={system.systemName} />
          ))}
          {building.systems.length > 6 && <span className="wqp-muted">+{building.systems.length - 6}</span>}
        </span>
        <span
          className={`msb-site-status${building.hasActive ? ' is-active' : ''}`}
          style={building.stepTone ? { color: (TONE_OF[building.stepTone] || TONE.info).color } : undefined}
        >
          {building.hasActive ? building.stepLabel : building.idleLabel}
        </span>
      </span>
      {mobile && <RightOutlined className="msb-site-chevron" />}
    </button>
  </li>
)

const SiteDetail = ({
  building,
  canEdit,
  canDelete,
  onView,
  onEdit,
  onComplete,
  onDelete,
  exportingKey,
  onExport,
  isMobile,
  onBack,
}) => {
  const [openCell, setOpenCell] = useState(null)
  const [sheetRecord, setSheetRecord] = useState(null)
  const matrix = useMemo(() => buildSiteMatrix(building), [building])
  const records = building.systems.flatMap((system) => system.items)
  // Xác nhận hoàn thành chỉ cho việc ở bước Đang làm; việc Lên lịch (lưới trống) → Xếp người
  const activeRecords = records.filter((item) => toneOf(item) === 'in_progress')
  const toStaff = records.filter((item) => isTaskActive(item.status) && toneOf(item) === 'scheduled')
  const headline = building.headline
  const staffButton = canEdit && activeRecords.length === 0 && toStaff.length > 0 ? (
    <Button type="primary" icon={<UserAddOutlined />} onClick={() => onEdit?.(toStaff[0])}>
      {toStaff.length > 1 ? `Xếp người (${toStaff.length} hệ)` : 'Xếp người'}
    </Button>
  ) : null
  const exportButtons = (
    <>
      <Tooltip title="Xuất Excel">
        <Button
          size={isMobile ? 'middle' : 'small'}
          icon={<FileExcelOutlined />}
          aria-label="Xuất Excel"
          loading={exportingKey === `${building.key}:excel`}
          disabled={Boolean(exportingKey)}
          onClick={() => onExport('excel', records, building.buildingName)}
        />
      </Tooltip>
      <Tooltip title="Xuất PDF">
        <Button
          size={isMobile ? 'middle' : 'small'}
          icon={<FilePdfOutlined />}
          aria-label="Xuất PDF"
          loading={exportingKey === `${building.key}:pdf`}
          disabled={Boolean(exportingKey)}
          onClick={() => onExport('pdf', records, building.buildingName)}
        />
      </Tooltip>
    </>
  )

  if (isMobile) {
    return (
      <section className="msb-detail" aria-label={`Chi tiết ${building.buildingName}`}>
        <MobileDetailBar
          title={building.buildingName}
          subtitle={[building.zoneName, `${building.systems.length} hệ · ${building.taskCount} việc`].filter(Boolean).join(' · ')}
          onBack={onBack}
          extra={exportButtons}
        />
        {headline ? (
          <div className="msb-active" style={toneStyle(headline.tone)}>
            <div className="msb-active-main">
              <span className="msb-active-label">{headline.label}</span>
              <span className="msb-active-chips">
                {headline.chips.map((chip) => <span className="msb-chip" key={chip.key}>{chip.label}</span>)}
              </span>
              {headline.meta && <span className="wqp-muted">{headline.meta}</span>}
            </div>
            {canEdit && activeRecords.length > 0 && (
              <Popconfirm
                title="Xác nhận hoàn thành"
                description={activeRecords.length > 1
                  ? `Đánh dấu hoàn thành ${activeRecords.length} hệ đang bảo trì của công trình này?`
                  : 'Đánh dấu công việc bảo trì này là hoàn thành?'}
                okText="Xác nhận hoàn thành"
                cancelText="Hủy"
                onConfirm={() => onComplete?.(activeRecords)}
              >
                <Button type="primary" icon={<CheckOutlined />}>
                  {activeRecords.length > 1 ? `Xác nhận hoàn thành ${activeRecords.length} hệ` : 'Xác nhận hoàn thành'}
                </Button>
              </Popconfirm>
            )}
            {staffButton}
          </div>
        ) : (
          <div className="msb-idle wqp-muted">{building.idleLabel}</div>
        )}
        <MobileSystemCards
          matrix={matrix}
          showEmpty
          rowTone={(row) => (row.activeCount ? 'active' : null)}
          rowMeta={(row) => (row.activeCount ? row.stepLabel : null)}
          renderChip={(record, col) => {
            const tone = toneOf(record)
            return (
              <button
                type="button"
                className={`sbm-chip is-${tone}`}
                style={toneStyle(tone)}
                onClick={() => setSheetRecord(record)}
              >
                <span className="sbm-chip-label">{col.label}</span>
                <span className="sbm-chip-date"><ToneIcon tone={tone} />{shortTaskDate(record)}</span>
              </button>
            )
          }}
        />
        <div className="msb-legend" aria-hidden="true">
          {LEGEND.map(([tone, label]) => (
            <span key={tone}><i className="msb-dot" style={toneStyle(tone)} />{label}</span>
          ))}
        </div>
        <p className="wqp-muted sbm-note">Chạm một đợt để xem người làm và thao tác. Chỉ hiện kỳ hợp đồng hiện tại.</p>
        <MobileSheet open={Boolean(sheetRecord)} onClose={() => setSheetRecord(null)}>
          {sheetRecord && (
            <TaskPopover
              record={sheetRecord}
              canEdit={canEdit}
              canDelete={canDelete}
              onView={onView}
              onEdit={onEdit}
              onComplete={onComplete}
              onDelete={onDelete}
              onDone={() => setSheetRecord(null)}
            />
          )}
        </MobileSheet>
      </section>
    )
  }

  return (
    <section className="msb-detail" aria-label={`Chi tiết ${building.buildingName}`}>
      <div className="msb-detail-head">
        <div className="msb-detail-title">
          <strong>{building.buildingName}</strong>
          <span className="wqp-muted">
            {[building.categoryName, building.zoneName, `${building.systems.length} hệ thống`, `${building.taskCount} việc`].filter(Boolean).join(' · ')}
          </span>
        </div>
        <Space wrap size={6}>{exportButtons}</Space>
      </div>

      {headline ? (
        <div className="msb-active" style={toneStyle(headline.tone)}>
          <div className="msb-active-main">
            <span className="msb-active-label">{headline.label}</span>
            <span className="msb-active-chips">
              {headline.chips.map((chip) => <span className="msb-chip" key={chip.key}>{chip.label}</span>)}
            </span>
            {headline.meta && <span className="wqp-muted">{headline.meta}</span>}
          </div>
          {canEdit && activeRecords.length > 0 && (
            <Popconfirm
              title="Xác nhận hoàn thành"
              description={activeRecords.length > 1
                ? `Đánh dấu hoàn thành ${activeRecords.length} hệ đang bảo trì của công trình này?`
                : 'Đánh dấu công việc bảo trì này là hoàn thành?'}
              okText="Xác nhận hoàn thành"
              cancelText="Hủy"
              onConfirm={() => onComplete?.(activeRecords)}
            >
              <Button type="primary" icon={<CheckOutlined />}>
                {activeRecords.length > 1 ? `Xác nhận hoàn thành ${activeRecords.length} hệ` : 'Xác nhận hoàn thành'}
              </Button>
            </Popconfirm>
          )}
          {staffButton}
        </div>
      ) : (
        <div className="msb-idle wqp-muted">{building.idleLabel}</div>
      )}

      <div className="msb-matrix-scroll">
        <table className="msb-matrix">
          <thead>
            <tr>
              <th scope="col" className="msb-sys-col">Hệ thống</th>
              {matrix.columns.map((col) => <th key={col.key} scope="col">{col.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {matrix.rows.map((row) => (
              <tr key={row.key} className={row.activeCount ? 'is-active' : undefined}>
                <th scope="row" className="msb-sys-col">{row.systemName}</th>
                {matrix.columns.map((col) => (
                  <td key={col.key}>
                    <div className="msb-cell">
                      {(row.cells[col.key] || []).map((record) => {
                        const tone = toneOf(record)
                        const cellKey = `${row.key}:${record.id}`
                        return (
                          <Popover
                            key={record.id}
                            trigger="click"
                            placement="bottom"
                            open={openCell === cellKey}
                            onOpenChange={(v) => setOpenCell(v ? cellKey : null)}
                            content={(
                              <TaskPopover
                                record={record}
                                canEdit={canEdit}
                                canDelete={canDelete}
                                onView={onView}
                                onEdit={onEdit}
                                onComplete={onComplete}
                                onDelete={onDelete}
                                onDone={() => setOpenCell(null)}
                              />
                            )}
                          >
                            <button
                              type="button"
                              className={`msb-task is-${tone}`}
                              style={toneStyle(tone)}
                              title={`${roundToneLabel(tone)} · ${formatTaskRange(record)}`}
                            >
                              <ToneIcon tone={tone} />
                              <span>{shortTaskDate(record)}</span>
                            </button>
                          </Popover>
                        )
                      })}
                      {!(row.cells[col.key] || []).length && <span className="msb-empty-cell" aria-hidden="true">·</span>}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="wqp-muted msb-note">Bấm ô để xem ngày giờ, người làm và thao tác. Chỉ hiện kỳ hợp đồng hiện tại — hợp đồng cũ xem ở Lịch sử bảo trì.</p>
    </section>
  )
}

const MaintenanceSiteBoard = ({
  // false: trang đã có ô tìm trên thanh lọc chung (FilterBar) — bỏ ô tìm trùng trong danh sách công trình
  showSearch = true,
  items = [],
  rounds = [],
  loading = false,
  canEdit = false,
  canDelete = false,
  onView,
  onEdit,
  onComplete,
  onDelete,
  onExportBuilding,
}) => {
  const isMobile = useIsMobile()
  const buildings = useMemo(() => groupMaintenanceBoard(items, rounds), [items, rounds])
  const [keyword, setKeyword] = useState('')
  const [scope, setScope] = useState('all')
  const [selectedKey, setSelectedKey] = useState(null)
  const [exportingKey, setExportingKey] = useState(null)
  const detailRef = useRef(null)

  const activeTotal = buildings.filter((b) => b.hasActive).length
  const visible = useMemo(() => {
    const q = fold(keyword.trim())
    return buildings.filter((b) => (scope !== 'active' || b.hasActive) && (
      !q || fold(`${b.buildingName} ${b.zoneName} ${b.categoryName} ${b.systems.map((s) => s.systemName).join(' ')}`).includes(q)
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
      <Empty
        className="msb-empty"
        description="Chưa có công việc bảo trì phù hợp bộ lọc"
        image={Empty.PRESENTED_IMAGE_SIMPLE}
      />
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
          onComplete={onComplete}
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
          {showSearch && (
            <Input.Search
              allowClear
              placeholder="Tìm công trình, khu vực, hệ thống…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              aria-label="Tìm công trình"
            />
          )}
          <Segmented
            block
            size="small"
            value={scope}
            onChange={setScope}
            options={[
              { label: `Tất cả · ${buildings.length}`, value: 'all' },
              { label: `Chưa xong · ${activeTotal}`, value: 'active' },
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
            onComplete={onComplete}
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

export default MaintenanceSiteBoard
