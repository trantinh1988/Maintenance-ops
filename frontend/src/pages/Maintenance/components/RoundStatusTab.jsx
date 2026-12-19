import { useEffect, useMemo, useState } from 'react'
import { Card, Col, Empty, Input, Row, Select, Table, Tag, Tooltip, message } from 'antd'
import {
  CalendarOutlined,
  ClockCircleOutlined,
  ExclamationCircleOutlined,
  EyeOutlined,
  FieldTimeOutlined,
  MergeCellsOutlined,
  SendOutlined,
  UserDeleteOutlined,
} from '@ant-design/icons'
import { ExportMenu, ReloadButton, RowActions, StatCards } from '../../../components/ui'
import FilterBar from '../../../components/filters/FilterBar'
import { buildPlaceTreeData, placePatch, placeValue } from '../../../components/filters/filterBarModel'
import { useModulePermission } from '../../../hooks/useModulePermission'
import useIsMobile from '../../../hooks/useIsMobile'
import { exportStyledListExcel, openStyledListReportPrint } from '../../../utils/listReportKit'
import { STATE_META, formatDate, formatDays, toneColor } from '../../maintenanceOverview/overviewModel'
import { getBuildingsByCategory } from '../utils'
import { useMaintenancePage } from '../MaintenancePageContext'
import TabToolbar from './TabToolbar'
import TablePagination from './TablePagination'
import { PendingWaivers, ProposeWaiverModal, useRoundWaivers } from './RoundWaivers'
import { MAINTENANCE_STEP_LABELS, STEP_TAG_COLOR, planRowStep, planStepText } from '../../../constants/maintenanceSteps'

/**
 * Tab "Bảo trì tới hạn" / "Bảo trì quá hạn" — dữ liệu GET /maintenance-overview/states/
 * (services/maintenance_overview.py: Ngày bắt đầu đợt = ngày đến hạn; cùng số với Tổng quan).
 * Mỗi dòng = một công trình + hệ thống; thẻ thống kê đếm theo công trình.
 * mode="owed": HĐ đã hết hạn còn đợt chưa làm (schedule_debts) — làm bù trên Điều phối hoặc đề xuất bỏ / gộp.
 */
const BUCKETS = {
  due: [
    { key: 'due', label: 'Tới hạn ≤ 20 ngày', tone: 'warning', icon: <ClockCircleOutlined />, match: (r) => r.state === 'due' },
    { key: 'in7', label: 'Còn ≤ 7 ngày', tone: 'danger', icon: <FieldTimeOutlined />, match: (r) => r.state === 'due' && r.days <= 7 },
    { key: 'in14', label: 'Còn 8–14 ngày', tone: 'warning', match: (r) => r.state === 'due' && r.days > 7 && r.days <= 14 },
    { key: 'in20', label: 'Còn 15–20 ngày', tone: 'warning', match: (r) => r.state === 'due' && r.days > 14 },
  ],
  overdue: [
    { key: 'all', label: 'Quá hạn', tone: 'danger', icon: <ExclamationCircleOutlined />, match: () => true },
    { key: 'unplanned', label: 'Chưa điều phối', tone: 'danger', icon: <UserDeleteOutlined />, match: (r) => !r.scheduled, hint: 'Cần lên lịch ngay' },
    { key: 'scheduled', label: 'Đã lên lịch (trễ)', tone: 'warning', icon: <CalendarOutlined />, match: (r) => r.scheduled, hint: 'Ngày làm sau ngày đến hạn' },
    { key: 'under7', label: 'Quá ≤ 7 ngày', tone: 'warning', match: (r) => r.days >= -7 },
    { key: 'between7and30', label: 'Quá 8–30 ngày', tone: 'danger', match: (r) => r.days < -7 && r.days >= -30 },
    { key: 'over30', label: 'Quá > 30 ngày', tone: 'danger', match: (r) => r.days < -30 },
  ],
  owed: [
    { key: 'all', label: 'Nợ đợt', tone: 'danger', icon: <ExclamationCircleOutlined />, match: () => true, hint: 'HĐ hết hạn còn đợt chưa làm' },
    { key: 'unplanned', label: 'Chưa làm bù', tone: 'danger', icon: <UserDeleteOutlined />, match: (r) => !r.scheduled, hint: 'Điều phối làm bù hoặc đề xuất bỏ / gộp' },
    { key: 'scheduled', label: 'Đang làm bù', tone: 'info', icon: <CalendarOutlined />, match: (r) => r.scheduled, hint: 'Đã có việc trên Điều phối' },
    { key: 'renewed', label: 'HĐ đã gia hạn', tone: 'warning', match: (r) => r.renewed, hint: 'Có thể gộp vào đợt 1 HĐ mới' },
    { key: 'not_renewed', label: 'HĐ chưa gia hạn', tone: 'warning', match: (r) => !r.renewed },
  ],
}

// Nhãn trạng thái dòng (owed không nằm trong STATE_META vì STATE_META sinh phần biểu đồ Tổng quan)
const ROW_META = { ...STATE_META, owed: { label: 'Nợ đợt', tone: 'danger' } }

const BUCKET_PARAM = { due: 'due_bucket', overdue: 'overdue_bucket', owed: 'owed_bucket' }

// Bộ lọc nhanh từ Tổng quan (?due_bucket= / ?overdue_bucket=)
const URL_BUCKET = { in7: 'in7', in14: 'in14', in20: 'in20', over30: 'over30', under7: 'under7', between7and30: 'between7and30', unplanned: 'unplanned', scheduled: 'scheduled', renewed: 'renewed', not_renewed: 'not_renewed' }

const EMPTY_FILTERS = { category: null, zone: null, building: null, system_type: null, search: '' }

function roundLabel(r) {
  const of = r.total_dots ? `/${r.total_dots}` : ''
  if (r.state === 'owed' && r.owed_dots?.length > 1) return `Đợt ${r.owed_dots.join(', ')}${of}`
  return r.dot ? `Đợt ${r.dot}${of}` : '—'
}

function contractLabel(r) {
  return `HĐ ${formatDate(r.start_date_hd)} – ${formatDate(r.end_date_hd)}`
}

function windowLabel(r) {
  return r.dot_start || r.due_date ? `${formatDate(r.dot_start)} – ${formatDate(r.due_date)}` : '—'
}

/** Lịch trên Điều phối: chưa có / đã lên lịch ngày nào / đang làm */
function scheduleText(r) {
  if (!r.scheduled) return r.state === 'owed' ? 'Chưa làm bù' : 'Chưa điều phối'
  const who = r.dot_leader ? ` · ${r.dot_leader}` : ''
  return `${planStepText(r)}${who}`
}

const ScheduleCell = ({ row }) => {
  if (!row.scheduled) return <Tag color="error">{row.state === 'owed' ? 'Chưa làm bù' : 'Chưa điều phối'}</Tag>
  return (
    <div className="mnt-round-name">
      <span className="is-main">
        <Tag color={STEP_TAG_COLOR[planRowStep(row)] || 'blue'} style={{ marginInlineEnd: 0 }}>
          {row.state === 'owed' ? 'Làm bù · ' : ''}{MAINTENANCE_STEP_LABELS[planRowStep(row)]} {formatDate(row.task_start)}
        </Tag>
      </span>
      {row.dot_leader && <span>{row.dot_leader}</span>}
    </div>
  )
}

export default function RoundStatusTab({ mode }) {
  const isMobile = useIsMobile()
  const {
    buildingsTree,
    systemTypes,
    navigate,
    searchParams,
    roundStates,
    roundStatesLoading,
    reloadRoundStates,
    openRoundInPlan,
  } = useMaintenancePage()
  const { canCreate: canDispatch } = useModulePermission('assignments_maintenance')
  const buckets = BUCKETS[mode]
  const [bucket, setBucket] = useState(() => {
    const fromUrl = URL_BUCKET[searchParams.get(BUCKET_PARAM[mode])]
    return fromUrl && buckets.some((b) => b.key === fromUrl) ? fromUrl : buckets[0].key
  })
  const [filters, setFilters] = useState(() => ({
    ...EMPTY_FILTERS,
    building: Number(searchParams.get('building')) || null,
  }))
  const [pagination, setPagination] = useState({ current: 1, pageSize: 20 })
  const [exporting, setExporting] = useState(false)
  const waivers = useRoundWaivers()
  const [waiverRow, setWaiverRow] = useState(null)
  const pendingWaiverKeys = useMemo(
    () => new Set((waivers.results || []).map((w) => `${w.schedule_id}-${w.dot}`)),
    [waivers.results]
  )

  useEffect(() => setPagination((p) => ({ ...p, current: 1 })), [bucket, filters])

  const baseRows = useMemo(() => {
    const all = roundStates?.rows || []
    const wanted = [mode]
    let rows = all.filter((r) => wanted.includes(r.state))
    if (filters.category) {
      const ids = new Set(getBuildingsByCategory(buildingsTree, filters.category).map((b) => b.id))
      rows = rows.filter((r) => ids.has(r.building_id) || r.category_id === filters.category)
    }
    if (filters.zone) rows = rows.filter((r) => r.zone_id === filters.zone)
    if (filters.building) rows = rows.filter((r) => r.building_id === filters.building)
    if (filters.system_type) rows = rows.filter((r) => r.system_type_id === filters.system_type)
    const q = filters.search.trim().toLowerCase()
    if (q) {
      rows = rows.filter((r) =>
        [r.building_name, r.zone_name, r.category_name, r.system_type_name, r.dot_leader]
          .filter(Boolean)
          .some((v) => v.toLowerCase().includes(q))
      )
    }
    return rows
  }, [roundStates, mode, filters, buildingsTree])

  const counts = useMemo(() => {
    const out = {}
    buckets.forEach((b) => {
      const rows = baseRows.filter(b.match)
      out[b.key] = { buildings: new Set(rows.map((r) => r.building_id)).size, systems: rows.length }
    })
    return out
  }, [baseRows, buckets])

  const activeBucket = buckets.find((b) => b.key === bucket) || buckets[0]
  const rows = useMemo(() => {
    const list = baseRows.filter(activeBucket.match)
    return [...list].sort((a, b) => (a.days ?? 0) - (b.days ?? 0) || a.building_name.localeCompare(b.building_name, 'vi'))
  }, [baseRows, activeBucket])
  const buildingCount = useMemo(() => new Set(rows.map((r) => r.building_id)).size, [rows])

  const statItems = buckets.map((b) => ({
    key: b.key,
    label: b.label,
    value: counts[b.key]?.buildings ?? 0,
    suffix: 'CT',
    tone: counts[b.key]?.buildings ? b.tone : 'neutral',
    icon: b.icon,
    hint: b.hint || `${counts[b.key]?.systems ?? 0} hệ thống`,
  }))

  const setFilter = (key, value) =>
    setFilters((prev) => {
      const next = { ...prev, [key]: value ?? null }
      if (key === 'category') {
        next.zone = null
        next.building = null
      }
      if (key === 'zone') next.building = null
      return next
    })

  const dispatchRound = (r) => {
    const params = new URLSearchParams({ create: '1', building: String(r.building_id), system_type: String(r.system_type_id) })
    if (r.dot) params.set('dot', String(r.dot))
    // Làm bù đợt nợ: việc gắn về đúng HĐ cũ (services/round_debts.py)
    if (r.state === 'owed') params.set('makeup', String(r.schedule_id))
    navigate(`/assignments/add?${params.toString()}`)
  }

  const actionsFor = (r) => [
    { key: 'rounds', label: 'Xem các đợt của hệ thống', icon: <EyeOutlined />, onClick: () => openRoundInPlan(r) },
    r.dot_task_id
      ? { key: 'task', label: 'Mở việc trên Điều phối', icon: <SendOutlined />, onClick: () => navigate(`/assignments/add?id=${r.dot_task_id}`) }
      : { key: 'dispatch', label: mode === 'owed' ? 'Điều phối làm bù' : 'Lên lịch điều phối', icon: <SendOutlined />, tone: 'warning', hidden: !canDispatch, onClick: () => dispatchRound(r) },
    {
      key: 'waive',
      label: pendingWaiverKeys.has(`${r.schedule_id}-${r.dot}`) ? 'Đã đề xuất bỏ / gộp (chờ duyệt)' : 'Đề xuất bỏ / gộp đợt',
      icon: <MergeCellsOutlined />,
      hidden: mode === 'due' || r.scheduled || !r.dot || !waivers.can_propose || !waivers.ready,
      disabled: pendingWaiverKeys.has(`${r.schedule_id}-${r.dot}`),
      onClick: () => setWaiverRow(r),
    },
  ]

  const daysCell = (r) => {
    const late = r.state === 'overdue' || r.state === 'owed'
    const tone = late ? 'danger' : r.days <= 7 ? 'danger' : r.state === 'due' ? 'warning' : 'neutral'
    const text = formatDays(r.days)
    return (
      <span style={{ color: toneColor(tone), fontWeight: 600 }}>
        {text}
        {pendingWaiverKeys.has(`${r.schedule_id}-${r.dot}`) && (
          <Tag color="warning" style={{ marginInlineStart: 6 }}>Chờ duyệt bỏ / gộp</Tag>
        )}
        {r.state === 'overdue' && r.missed > 1 && (
          <Tooltip title={`${r.missed} đợt đã qua ngày bắt đầu mà chưa làm`}>
            <Tag color="error" style={{ marginInlineStart: 6 }}>{r.missed} đợt chưa làm</Tag>
          </Tooltip>
        )}
        {r.state === 'owed' && r.missed > 1 && (
          <Tooltip title={`Các đợt nợ: ${(r.owed_dots || []).join(', ')}`}>
            <Tag color="error" style={{ marginInlineStart: 6 }}>Nợ {r.missed} đợt</Tag>
          </Tooltip>
        )}
      </span>
    )
  }

  const columns = [
    {
      title: 'Công trình',
      key: 'building',
      render: (_, r) => (
        <div className="mnt-round-name">
          <strong>{r.building_name}</strong>
          <span>{[r.zone_name, r.category_name].filter(Boolean).join(' · ')}</span>
        </div>
      ),
    },
    { title: 'Hệ thống', dataIndex: 'system_type_name', key: 'system', width: 150 },
    {
      title: 'Đợt',
      key: 'dot',
      width: 110,
      render: (_, r) => (
        <div className="mnt-round-name">
          <span className="is-main">{roundLabel(r)}</span>
          <span>Chu kỳ {r.cycle_months} tháng</span>
        </div>
      ),
    },
    ...(mode === 'owed'
      ? [{
          title: 'Hợp đồng',
          key: 'contract',
          width: 210,
          render: (_, r) => (
            <div className="mnt-round-name">
              <span className="is-main">{contractLabel(r)}</span>
              <span>{r.renewed ? <Tag color="blue" style={{ marginInlineEnd: 0 }}>Đã gia hạn</Tag> : 'Chưa gia hạn'}</span>
            </div>
          ),
        }]
      : []),
    { title: 'Ngày đến hạn', key: 'window', width: 130, render: (_, r) => formatDate(r.due_date) },
    {
      title: mode === 'due' ? 'Còn lại' : 'Quá hạn',
      key: 'days',
      width: 170,
      sorter: (a, b) => (a.days ?? 0) - (b.days ?? 0),
      render: (_, r) => daysCell(r),
    },
    {
      title: 'Làm gần nhất',
      key: 'last',
      width: 120,
      render: (_, r) => (r.last_done_date ? formatDate(r.last_done_date) : <span className="mnt-muted">Chưa có</span>),
    },
    {
      title: 'Lịch / phụ trách',
      key: 'leader',
      width: 190,
      render: (_, r) => <ScheduleCell row={r} />,
    },
    { title: 'Thao tác', key: 'actions', width: 96, fixed: 'right', render: (_, r) => <RowActions actions={actionsFor(r)} /> },
  ]

  const exportRows = () =>
    rows.map((r, i) => ({
      stt: i + 1,
      category: r.category_name || '',
      zone: r.zone_name || '',
      building: r.building_name,
      system: r.system_type_name,
      dot: roundLabel(r),
      window: formatDate(r.due_date),
      days: r.state === 'due' ? `Còn ${r.days} ngày` : `Quá ${Math.abs(r.days)} ngày`,
      contract: r.state === 'owed' ? `${contractLabel(r)}${r.renewed ? ' (đã gia hạn)' : ''}` : '',
      state: ROW_META[r.state]?.label || r.state,
      last: r.last_done_date ? formatDate(r.last_done_date) : '',
      leader: scheduleText(r),
    }))

  const exportColumns = [
    { key: 'stt', label: 'STT', width: 6, align: 'center' },
    { key: 'category', label: 'Danh mục', width: 20 },
    { key: 'zone', label: 'Khu vực', width: 18 },
    { key: 'building', label: 'Công trình', width: 30 },
    { key: 'system', label: 'Hệ thống', width: 16 },
    { key: 'dot', label: 'Đợt', width: 10 },
    ...(mode === 'owed' ? [{ key: 'contract', label: 'Hợp đồng', width: 30 }] : []),
    { key: 'window', label: 'Ngày đến hạn', width: 14 },
    { key: 'days', label: mode === 'due' ? 'Còn lại' : 'Quá hạn', width: 14 },
    { key: 'state', label: 'Trạng thái', width: 14 },
    { key: 'last', label: 'Làm gần nhất', width: 14 },
    { key: 'leader', label: 'Lịch / phụ trách', width: 30 },
  ]
  const reportTitle = {
    overdue: 'DANH SÁCH BẢO TRÌ QUÁ HẠN',
    due: 'DANH SÁCH BẢO TRÌ TỚI HẠN',
    owed: 'DANH SÁCH HỢP ĐỒNG HẾT HẠN CÒN NỢ ĐỢT',
  }[mode]
  const metaItems = [
    { label: 'Nhóm', value: activeBucket.label },
    { label: 'Số công trình', value: String(buildingCount) },
    { label: 'Số hệ thống', value: String(rows.length) },
  ]

  const runExport = async (kind) => {
    if (!rows.length) {
      message.warning('Không có dòng nào để xuất')
      return
    }
    setExporting(true)
    try {
      if (kind === 'excel') {
        await exportStyledListExcel({
          title: reportTitle,
          filenamePrefix: { overdue: 'BaoTri_QuaHan', due: 'BaoTri_ToiHan', owed: 'BaoTri_NoDot' }[mode],
          metaItems,
          columns: exportColumns,
          rows: exportRows(),
        })
      } else {
        const res = await openStyledListReportPrint({
          title: reportTitle,
          metaItems,
          columns: exportColumns,
          rows: exportRows(),
          mode: kind,
        })
        if (res?.reason === 'popup_blocked') message.warning('Trình duyệt đã chặn cửa sổ in')
      }
    } finally {
      setExporting(false)
    }
  }

  // Thanh lọc chung (thay ô tìm + nút Bộ lọc + khung 4 ô lọc cũ)
  const filterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: filters.search,
        options: [],
        placeholder: 'Công trình, khu vực, hệ thống, người phụ trách',
        onChange: (v) => setFilter('search', v || ''),
      }}
      fields={[
        {
          key: 'place',
          label: 'Nơi',
          type: 'tree',
          width: 170,
          treeData: buildPlaceTreeData(buildingsTree),
          value: placeValue(filters),
          onChange: (v) => setFilters((prev) => ({ ...prev, ...placePatch(v) })),
        },
        {
          key: 'system_type',
          label: 'Hệ thống',
          value: filters.system_type,
          options: systemTypes.map((st) => ({ value: st.id, label: st.name })),
          onChange: (v) => setFilter('system_type', v),
        },
      ]}
      onReset={() => setFilters({ ...EMPTY_FILTERS })}
      summary={`${rows.length.toLocaleString('vi-VN')} dòng`}
    />
  )

  return (
    <>
      <StatCards
        loading={roundStatesLoading && !roundStates}
        items={statItems}
        activeKey={bucket}
        onItemClick={(key) => setBucket((prev) => (prev === key && key !== buckets[0].key ? buckets[0].key : key))}
      />

      <TabToolbar
        right={
          <>
            <ReloadButton onClick={reloadRoundStates} loading={roundStatesLoading} />
            <ExportMenu
              loading={exporting}
              iconOnly={isMobile}
              items={[
                { key: 'excel', label: 'Xuất Excel', onClick: () => runExport('excel') },
                { key: 'pdf', label: 'Xuất PDF', onClick: () => runExport('pdf') },
                { key: 'print', label: 'In', onClick: () => runExport('print') },
              ]}
            />
          </>
        }
      />

      {filterBar}

      {mode !== 'due' && (
        <PendingWaivers
          waivers={waivers}
          onChanged={(approved) => {
            waivers.reload()
            if (approved) reloadRoundStates()
          }}
        />
      )}
      <ProposeWaiverModal row={waiverRow} open={!!waiverRow} onClose={() => setWaiverRow(null)} onDone={waivers.reload} />

      <div className="mnt-round-rule">
        {mode === 'overdue'
          ? 'Quá hạn = đã qua Ngày bắt đầu đợt (ngày đến hạn) mà chưa làm. Ngày bắt đầu đợt = ngày làm đợt trước + chu kỳ. Đợt đã duyệt bỏ / gộp không còn tính quá hạn.'
          : mode === 'owed'
            ? 'Nợ đợt = hợp đồng đã hết hạn mà còn đợt thuộc thời hạn HĐ chưa làm. Theo dõi tới khi làm bù xong (Điều phối làm bù — việc gắn về đúng HĐ cũ) hoặc được duyệt bỏ / gộp. Không tính vào Quá hạn.'
            : 'Tới hạn = còn ≤ 20 ngày tới Ngày bắt đầu đợt (ngày đến hạn). Ngày bắt đầu đợt = ngày làm đợt trước + chu kỳ.'}
      </div>

      {isMobile ? (
        rows.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có công trình nào" />
        ) : (
          <div className="mnt-round-cards">
            {rows.slice((pagination.current - 1) * pagination.pageSize, pagination.current * pagination.pageSize).map((r) => (
              <div key={`${r.schedule_id}-${r.system_type_id}`} className="mnt-round-card" style={{ '--tone': toneColor(ROW_META[r.state]?.tone) }}>
                <div className="mnt-round-card-head">
                  <strong>{r.building_name}</strong>
                  {daysCell(r)}
                </div>
                <div className="mnt-round-card-sub">
                  {r.system_type_name} · {roundLabel(r)} · đến hạn {formatDate(r.due_date)}
                </div>
                {r.state === 'owed' && (
                  <div className="mnt-round-card-sub">
                    {contractLabel(r)}{r.renewed ? ' · đã gia hạn' : ''}
                  </div>
                )}
                <div className="mnt-round-card-sub">
                  {r.zone_name} · {scheduleText(r)}
                </div>
                <div className="mnt-round-card-actions">
                  <RowActions actions={actionsFor(r)} />
                </div>
              </div>
            ))}
            <TablePagination
              total={rows.length}
              current={pagination.current}
              pageSize={pagination.pageSize}
              onChange={setPagination}
              unitLabel="hệ thống"
            />
          </div>
        )
      ) : (
        <Table
          size="middle"
          rowKey={(r) => `${r.schedule_id}-${r.system_type_id}`}
          columns={columns}
          dataSource={rows}
          loading={roundStatesLoading}
          scroll={{ x: 1100 }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có công trình nào" /> }}
          pagination={{
            ...pagination,
            total: rows.length,
            showSizeChanger: true,
            pageSizeOptions: ['20', '50', '100'],
            showTotal: (total) => `${buildingCount} công trình · ${total} hệ thống`,
            onChange: (current, pageSize) => setPagination({ current, pageSize }),
          }}
        />
      )}
    </>
  )
}
