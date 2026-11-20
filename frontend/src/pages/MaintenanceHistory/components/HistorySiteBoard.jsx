import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Empty, Input, Popconfirm, Popover, Segmented, Select, Space, Spin, Tag } from 'antd'
import {
  AppstoreOutlined,
  CheckOutlined,
  DeleteOutlined,
  EyeOutlined,
  FieldTimeOutlined,
  MinusOutlined,
  PlayCircleFilled,
  RightOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons'
import { TONE } from '../../../theme'
import useIsMobile from '../../../hooks/useIsMobile'
import {
  buildHistoryMatrix,
  formatHistoryDate,
  historyDateRange,
  historySummary,
  historyTone,
  historyToneLabel,
  shortHistoryDate,
} from '../historyMatrixModel'
// Cùng bố cục với "Theo công trình" của Điều phối bảo trì (msb-*): danh sách trái + ma trận phải
import { MobileDetailBar, MobileSheet, MobileSystemCards, readScroll, restoreScroll } from '../../../components/siteBoard/SiteBoardMobile'
import '../../assignments/components/maintenanceSiteBoard.css'
import './historySiteBoard.css'

/**
 * Lịch sử bảo trì dạng ma trận — Danh sách công trình có lịch sử trong năm (trái) + bên phải:
 * chưa chọn = Tổng quan năm (prop `overview`); đã chọn = ma trận Hệ thống × Đợt của kỳ hợp đồng.
 * Đúng hạn / Trễ / Sớm theo khung đợt chuẩn của HĐ (API trả sẵn).
 */
const TONE_OF = {
  on_time: TONE.success,
  late: TONE.danger,
  early: TONE.warning,
  in_progress: TONE.info,
  none: TONE.neutral,
}
const TAG_COLOR = { on_time: 'success', late: 'error', early: 'warning', in_progress: 'processing', none: 'default' }
const LEGEND = [
  ['on_time', 'Đúng hạn'],
  ['late', 'Trễ'],
  ['early', 'Sớm'],
  ['in_progress', 'Đang làm'],
  ['none', 'Không có khung HĐ'],
]

const fold = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const toneStyle = (tone) => ({
  '--msb-tone': (TONE_OF[tone] || TONE.neutral).color,
  '--msb-tone-bg': (TONE_OF[tone] || TONE.neutral).bg,
})

const ToneIcon = ({ tone }) => {
  if (tone === 'late') return <FieldTimeOutlined />
  if (tone === 'early') return <ThunderboltOutlined />
  if (tone === 'in_progress') return <PlayCircleFilled />
  if (tone === 'none') return <MinusOutlined />
  return <CheckOutlined />
}

const HistoryPopover = ({ record, canDelete, onView, onDelete, onDone }) => {
  const tone = historyTone(record)
  const people = (record.personnel_list || []).map((p) => p.user_name).filter(Boolean).join(', ')
  return (
    <div className="msb-pop">
      <div className="msb-pop-head">
        <strong>{record.so_thu_tu_dot ? `Đợt ${record.so_thu_tu_dot}` : 'Chưa gắn đợt'}</strong>
        <Tag color={TAG_COLOR[tone]} style={{ margin: 0 }}>{historyToneLabel(record)}</Tag>
      </div>
      <div className="msb-pop-line">{record.system_type_name || 'Chưa gắn hệ'}</div>
      <div className="msb-pop-line"><span className="wqp-muted">Ngày làm: </span>{historyDateRange(record)}</div>
      {record.han_dot_den && (
        <div className="msb-pop-line">
          <span className="wqp-muted">Khung đợt HĐ: </span>
          {`${formatHistoryDate(record.han_dot_tu)} – ${formatHistoryDate(record.han_dot_den)}`}
        </div>
      )}
      <div className="msb-pop-line"><span className="wqp-muted">Phụ trách: </span>{record.leader_name || '—'}</div>
      <div className="msb-pop-line"><span className="wqp-muted">Nhân viên: </span>{people || '—'}</div>
      <Space wrap size={6} className="msb-pop-actions">
        <Button size="small" icon={<EyeOutlined />} onClick={() => { onDone(); onView?.(record) }}>Xem</Button>
        {canDelete && (
          <Popconfirm
            title="Xác nhận xóa"
            description="Xóa công việc bảo trì này? Đợt tương ứng trong kế hoạch sẽ trở về «Chưa làm»."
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
      className={`msb-site${selected ? ' is-selected' : ''}`}
      aria-current={selected ? 'true' : undefined}
      onClick={onSelect}
    >
      <span className="msb-site-main">
        <span className="msb-site-name">{building.building_name || `Công trình #${building.building_id}`}</span>
        <span className="wqp-muted">
          {[building.zone_name, building.systems ? `${building.systems} hệ` : null, `${building.rounds || 0} đợt`]
            .filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className="msb-site-side">
        {building.late > 0 ? (
          <span className="msb-site-status hsb-status" style={toneStyle('late')}>{`Trễ · ${building.late}`}</span>
        ) : building.rounds > 0 ? (
          <span className="msb-site-status hsb-status" style={toneStyle('on_time')}>Đúng khung</span>
        ) : (
          <span className="msb-site-status">Chưa có đợt</span>
        )}
        {building.last_date && <span className="msb-site-status">{`Gần nhất ${formatHistoryDate(building.last_date)}`}</span>}
      </span>
      {mobile && <RightOutlined className="msb-site-chevron" />}
    </button>
  </li>
)

const SiteDetail = ({
  records,
  loading,
  buildingName,
  zoneName,
  contractPeriods,
  selectedContractKey,
  onContractChange,
  emptyText,
  canDelete,
  onView,
  onDelete,
  onBack,
  isMobile,
}) => {
  const [openCell, setOpenCell] = useState(null)
  const [sheetRecord, setSheetRecord] = useState(null)
  const matrix = useMemo(() => buildHistoryMatrix(records), [records])
  const summary = useMemo(() => historySummary(records), [records])
  const stats = [
    ['on_time', 'Đúng hạn', summary.on_time],
    ['late', 'Trễ', summary.late],
    ['early', 'Sớm', summary.early],
    ['in_progress', 'Đang làm', summary.in_progress],
  ].filter(([, , n]) => n > 0)

  const contractSelect = contractPeriods.length > 0 && (
    <Select
      className="hsb-contract"
      value={selectedContractKey || undefined}
      onChange={onContractChange}
      aria-label="Kỳ hợp đồng"
      options={contractPeriods.map((period) => ({
        value: period.key,
        label: `HĐ ${period.label}${period.isCurrent ? ' (Hiện tại)' : ''}`,
      }))}
    />
  )
  const statChips = stats.length > 0 && (
    <div className="hsb-stats">
      {stats.map(([tone, label, n]) => (
        <span key={tone} className="hsb-stat" style={toneStyle(tone)}>
          <ToneIcon tone={tone} />
          <strong>{n}</strong>
          {label}
        </span>
      ))}
    </div>
  )

  if (isMobile) {
    return (
      <section className="msb-detail" aria-label={`Lịch sử ${buildingName}`}>
        <MobileDetailBar
          title={buildingName}
          subtitle={[zoneName, `${matrix.rows.length} hệ · ${summary.total} mốc`].filter(Boolean).join(' · ')}
          onBack={onBack}
        />
        {contractSelect}
        <Spin spinning={loading}>
          {!records.length ? (
            loading ? <div className="msb-empty" /> : (
              <Empty className="msb-empty" image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
            )
          ) : (
            <div className="hsb-body">
              {statChips}
              <MobileSystemCards
                matrix={matrix}
                showEmpty
                rowTone={(row) => (row.counts.late ? 'late' : null)}
                rowMeta={(row) => (row.counts.late ? `${row.total} mốc · ${row.counts.late} trễ` : `${row.total} mốc`)}
                renderChip={(record, col) => {
                  const tone = historyTone(record)
                  return (
                    <button
                      type="button"
                      className={`sbm-chip is-${tone}`}
                      style={toneStyle(tone)}
                      onClick={() => setSheetRecord(record)}
                    >
                      <span className="sbm-chip-label">{col.label}</span>
                      <span className="sbm-chip-date">
                        <ToneIcon tone={tone} />
                        {shortHistoryDate(record)}
                        {tone === 'late' && Number(record.thoi_gian_tre) > 0 && (
                          <span className="hsb-days">{`+${record.thoi_gian_tre}n`}</span>
                        )}
                      </span>
                    </button>
                  )
                }}
              />
              <div className="msb-legend hsb-legend" aria-hidden="true">
                {LEGEND.map(([tone, label]) => (
                  <span key={tone}><i className="msb-dot" style={toneStyle(tone)} />{label}</span>
                ))}
              </div>
              <p className="wqp-muted sbm-note">
                So ngày làm với khung đợt theo hợp đồng (đợt trước trễ thì tính lại từ ngày làm đợt trước); "+5n" = trễ 5 ngày. Chạm một đợt để xem người làm và thao tác.
              </p>
            </div>
          )}
        </Spin>
        <MobileSheet open={Boolean(sheetRecord)} onClose={() => setSheetRecord(null)}>
          {sheetRecord && (
            <HistoryPopover
              record={sheetRecord}
              canDelete={canDelete}
              onView={onView}
              onDelete={onDelete}
              onDone={() => setSheetRecord(null)}
            />
          )}
        </MobileSheet>
      </section>
    )
  }

  return (
    <section className="msb-detail" aria-label={`Lịch sử ${buildingName}`}>
      <div className="msb-detail-head">
        <div className="msb-detail-title">
          <strong>{buildingName}</strong>
          <span className="wqp-muted">
            {[zoneName, `${matrix.rows.length} hệ thống`, `${summary.total} mốc`].filter(Boolean).join(' · ')}
          </span>
        </div>
        <Space wrap size={6}>
          {contractSelect}
          <Button icon={<AppstoreOutlined />} onClick={onBack}>Tổng quan</Button>
        </Space>
      </div>

      <Spin spinning={loading}>
        {!records.length ? (
          loading ? <div className="msb-empty" /> : (
            <Empty className="msb-empty" image={Empty.PRESENTED_IMAGE_SIMPLE} description={emptyText} />
          )
        ) : (
          <div className="hsb-body">
            {statChips}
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
                    <tr key={row.key} className={row.counts.late ? 'hsb-row-late' : undefined}>
                      <th scope="row" className="msb-sys-col">
                        {row.systemName}
                        <span className="hsb-sys-count wqp-muted">
                          {row.counts.late ? `${row.total} mốc · ${row.counts.late} trễ` : `${row.total} mốc`}
                        </span>
                      </th>
                      {matrix.columns.map((col) => {
                        const cell = row.cells[col.key] || []
                        return (
                          <td key={col.key}>
                            <div className="msb-cell">
                              {cell.map((record) => {
                                const tone = historyTone(record)
                                const cellKey = `${row.key}:${record.id}`
                                return (
                                  <Popover
                                    key={record.id}
                                    trigger="click"
                                    placement="bottom"
                                    open={openCell === cellKey}
                                    onOpenChange={(v) => setOpenCell(v ? cellKey : null)}
                                    content={(
                                      <HistoryPopover
                                        record={record}
                                        canDelete={canDelete}
                                        onView={onView}
                                        onDelete={onDelete}
                                        onDone={() => setOpenCell(null)}
                                      />
                                    )}
                                  >
                                    <button
                                      type="button"
                                      className={`msb-task is-${tone}`}
                                      style={toneStyle(tone)}
                                      title={`${historyToneLabel(record)} · ${historyDateRange(record)}`}
                                    >
                                      <ToneIcon tone={tone} />
                                      <span>{shortHistoryDate(record)}</span>
                                      {tone === 'late' && Number(record.thoi_gian_tre) > 0 && (
                                        <span className="hsb-days">{`+${record.thoi_gian_tre}n`}</span>
                                      )}
                                    </button>
                                  </Popover>
                                )
                              })}
                              {!cell.length && <span className="msb-empty-cell" title="Chưa có lịch sử đợt này">·</span>}
                            </div>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="msb-legend hsb-legend" aria-hidden="true">
              {LEGEND.map(([tone, label]) => (
                <span key={tone}><i className="msb-dot" style={toneStyle(tone)} />{label}</span>
              ))}
            </div>
            <p className="wqp-muted msb-note">
              Đúng hạn / Trễ / Sớm so ngày làm với khung đợt theo hợp đồng (bắt đầu HĐ + chu kỳ × đợt; đợt trước
              trễ thì khung tính lại từ ngày làm đợt trước — trễ không dồn sang các đợt sau);
              "+5n" = trễ 5 ngày. Ô "·" = đợt chưa có lịch sử. Bấm ô để xem người làm và thao tác.
            </p>
          </div>
        )}
      </Spin>
    </section>
  )
}

const HistorySiteBoard = ({
  // false: trang đã có ô tìm trên thanh lọc chung (FilterBar) — bỏ ô tìm trùng trong danh sách công trình
  showSearch = true,
  // Từ khóa từ thanh lọc của trang (dùng khi showSearch = false)
  keyword: externalKeyword = '',
  // false: năm chọn ở nút Thời gian của thanh lọc trang
  showYear = true,
  buildings = [],
  listLoading = false,
  year,
  yearOptions = [],
  onYearChange,
  selectedId = null,
  selectedFallback = null,
  onSelect,
  overview = null,
  detail,
}) => {
  const isMobile = useIsMobile()
  const [keyword, setKeyword] = useState('')
  const [scope, setScope] = useState('all')
  const detailRef = useRef(null)

  const list = useMemo(() => {
    if (selectedId == null || buildings.some((b) => b.building_id === selectedId)) return buildings
    // Công trình đang chọn không có đợt trong năm đang xem (vd. mở từ link) — vẫn giữ trên danh sách
    return [{ building_id: selectedId, building_name: selectedFallback?.name, zone_name: selectedFallback?.zone, rounds: 0, late: 0 }, ...buildings]
  }, [buildings, selectedId, selectedFallback])
  const lateTotal = buildings.filter((b) => b.late > 0).length
  const visible = useMemo(() => {
    const q = fold((showSearch ? keyword : externalKeyword).trim())
    return list.filter((b) => (scope !== 'late' || b.late > 0 || b.building_id === selectedId) && (
      !q || fold(`${b.building_name} ${b.zone_name}`).includes(q)
    ))
  }, [list, keyword, externalKeyword, showSearch, scope, selectedId])

  // Mobile: màn danh sách ↔ màn chi tiết (công trình đang chọn hoặc Tổng quan năm)
  const [mobileOverview, setMobileOverview] = useState(false)
  const mobileDetail = isMobile && (selectedId != null || mobileOverview)
  const listScrollRef = useRef(0)
  const prevDetailRef = useRef(mobileDetail)

  useEffect(() => {
    const changed = prevDetailRef.current !== mobileDetail
    prevDetailRef.current = mobileDetail
    if (!isMobile || !changed) return
    if (mobileDetail) detailRef.current?.scrollIntoView({ block: 'start' })
    else restoreScroll(detailRef.current, listScrollRef.current)
  }, [isMobile, mobileDetail])

  const rememberScroll = () => {
    if (isMobile && !mobileDetail) listScrollRef.current = readScroll(detailRef.current)
  }
  const openSite = (id) => {
    rememberScroll()
    onSelect(id)
  }
  const openOverview = () => {
    if (isMobile) {
      rememberScroll()
      setMobileOverview(true)
    }
    onSelect(null)
  }
  const backToList = () => {
    setMobileOverview(false)
    onSelect(null)
  }

  if (mobileDetail) {
    return (
      <div ref={detailRef} className="msb hsb is-mobile">
        {selectedId != null ? (
          <SiteDetail key={selectedId} {...detail} isMobile onBack={backToList} />
        ) : (
          <>
            <MobileDetailBar title={`Tổng quan năm ${year}`} onBack={backToList} />
            {overview}
          </>
        )}
      </div>
    )
  }

  return (
    <div ref={detailRef} className={`msb hsb${isMobile ? ' is-mobile' : ''}`}>
      <aside className="msb-list" aria-label="Danh sách công trình">
        <div className="msb-list-tools">
          <div className="hsb-list-row">
            {showSearch && (
              <Input.Search
                allowClear
                placeholder="Tìm công trình, khu vực…"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                aria-label="Tìm công trình"
              />
            )}
            {showYear && (
              <Select
                value={year}
                onChange={onYearChange}
                options={yearOptions}
                aria-label="Năm"
                style={showSearch ? { width: 104, flex: 'none' } : { width: '100%' }}
              />
            )}
          </div>
          <Segmented
            block
            size="small"
            value={scope}
            onChange={setScope}
            options={[
              { label: `Có lịch sử · ${buildings.length}`, value: 'all' },
              { label: `Có đợt trễ · ${lateTotal}`, value: 'late' },
            ]}
          />
        </div>
        <button
          type="button"
          className={`msb-site hsb-overview-item${!isMobile && selectedId == null ? ' is-selected' : ''}`}
          onClick={openOverview}
        >
          <AppstoreOutlined />
          <span className="msb-site-name">{`Tổng quan năm ${year}`}</span>
          {isMobile && <RightOutlined className="msb-site-chevron" />}
        </button>
        {listLoading && !list.length ? (
          <div className="msb-empty"><Spin /></div>
        ) : visible.length ? (
          <ul className="msb-sites">
            {visible.map((building) => (
              <SiteListItem
                key={building.building_id}
                building={building}
                selected={!isMobile && selectedId === building.building_id}
                onSelect={() => openSite(building.building_id)}
                mobile={isMobile}
              />
            ))}
          </ul>
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={keyword || externalKeyword || scope === 'late' ? 'Không có công trình khớp' : `Chưa có đợt nào năm ${year}`}
          />
        )}
      </aside>

      {!isMobile && (
        <div className="msb-detail-wrap">
          {selectedId == null ? overview : <SiteDetail key={selectedId} {...detail} onBack={() => onSelect(null)} />}
        </div>
      )}
    </div>
  )
}

export default HistorySiteBoard
