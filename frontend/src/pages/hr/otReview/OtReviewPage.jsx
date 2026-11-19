import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Grid, Popconfirm, message } from 'antd'
import { CheckOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { useSearchParams } from 'react-router-dom'
import api from '../../../utils/api'
import { BulkBar, PageToolbar, ReloadButton, StatCards } from '../../../components/ui'
import FilterBar from '../../../components/filters/FilterBar'
import useIsMobile from '../../../hooks/useIsMobile'
import { SOURCE_META } from '../../tasks/constants'
import TicketDetail from './components/TicketDetail'
import TicketList from './components/TicketList'
import useReviewActions from './useReviewActions'
import {
  BUCKETS,
  EMPTY_TEXT,
  STATUS_OPTIONS,
  applyFilters,
  approvableIds,
  bucketFromParam,
  countBuckets,
  defaultBucket,
  escalatingSoon,
  filterOptions,
  nextTicketId,
  otHours,
  pickable,
  visibleTickets,
} from './otReviewModel'
import './otReview.css'

const SOURCE_TYPE_OPTIONS = Object.entries(SOURCE_META).map(([value, meta]) => ({ value, label: meta.label }))

/**
 * Nhân sự → Duyệt OT (làm lại 2026-11-19). Danh sách phiếu (một dòng / phiếu) + khung chi tiết
 * (≥ 1200px nằm cạnh, nhỏ hơn = Drawer). Thẻ = nhóm của phiếu (backend `bucket`, mỗi phiếu một nhóm).
 * Quyền module ot_review (Xem · Duyệt); vai trò lưu trước đó lấy theo quyền Chấm công.
 * URL ?year=&month=&filter=<nhóm>&id=<phiếu>  (filter cũ flagged / awaiting / pending vẫn nhận)
 */
export default function OtReviewPage() {
  const [params, setParams] = useSearchParams()
  const isMobile = useIsMobile()
  const screens = Grid.useBreakpoint()
  const inline = Boolean(screens.xl)

  const initialMonth = (() => {
    const y = Number(params.get('year'))
    const m = Number(params.get('month'))
    return y && m >= 1 && m <= 12 ? dayjs(`${y}-${String(m).padStart(2, '0')}-01`) : dayjs().startOf('month')
  })()
  const [month, setMonth] = useState(initialMonth)
  const [bucket, setBucket] = useState(bucketFromParam(params.get('filter')))
  const [selectedId, setSelectedId] = useState(Number(params.get('id')) || null)
  const [filters, setFilters] = useState({ q: '', otSource: null, sourceType: null, lead: null, carryOver: true })
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [picked, setPicked] = useState([])
  const visibleRef = useRef([])

  const year = month.year()
  const monthNo = month.month() + 1

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/hr/overtime-review/queue/', { params: { year, month: monthNo } })
      setData(response.data)
      return response.data
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không tải được danh sách duyệt OT')
      return null
    } finally {
      setLoading(false)
    }
  }, [year, monthNo])

  useEffect(() => { load() }, [load])

  const tickets = useMemo(() => data?.tickets || [], [data])
  const canReview = Boolean(data?.can_review)
  const filtered = useMemo(() => applyFilters(tickets, filters), [tickets, filters])
  const counts = useMemo(() => countBuckets(filtered), [filtered])
  // Lần tải đầu không chỉ định nhóm → nhóm phải làm đầu tiên còn phiếu
  const activeBucket = bucket || (data ? defaultBucket(countBuckets(applyFilters(tickets, { carryOver: true }))) : 'decide')
  const visible = useMemo(() => visibleTickets(filtered, activeBucket), [filtered, activeBucket])
  visibleRef.current = visible
  const selected = tickets.find((ticket) => ticket.id === selectedId) || null
  const options = useMemo(() => filterOptions(tickets), [tickets])
  const soon = useMemo(() => escalatingSoon(filtered), [filtered])

  // Chốt nhóm mặc định sau lần tải đầu — không tự nhảy nhóm khi duyệt hết phiếu của nhóm đang xem
  useEffect(() => {
    if (!bucket && data) setBucket(activeBucket)
  }, [bucket, data, activeBucket])

  // Đồng bộ URL (giữ link mở lại đúng chỗ)
  useEffect(() => {
    const next = { year: String(year), month: String(monthNo) }
    if (bucket) next.filter = bucket
    if (selectedId) next.id = String(selectedId)
    setParams(next, { replace: true })
  }, [year, monthNo, bucket, selectedId, setParams])

  // Bỏ chọn phiếu không còn chọn được (đã duyệt / đổi lọc)
  useEffect(() => {
    const allowed = new Set(visible.filter((ticket) => pickable(ticket, canReview)).map((ticket) => ticket.id))
    setPicked((prev) => (prev.every((id) => allowed.has(id)) ? prev : prev.filter((id) => allowed.has(id))))
  }, [visible, canReview])

  /** Sau mỗi thao tác: tải lại; phiếu đang mở rời nhóm (đã duyệt / hủy) → mở phiếu kế tiếp. */
  const onDone = useCallback(async (ticketId) => {
    const before = visibleRef.current
    const fresh = await load()
    if (!ticketId || !fresh || ticketId !== selectedId) return
    const still = visibleTickets(applyFilters(fresh.tickets, filters), activeBucket).some((ticket) => ticket.id === ticketId)
    if (still) return
    const candidate = nextTicketId(before, ticketId)
    setSelectedId(candidate && fresh.tickets.some((ticket) => ticket.id === candidate) ? candidate : null)
  }, [load, selectedId, filters, activeBucket])

  const { actions, modals, busy } = useReviewActions({ onDone })

  const changeBucket = (key) => {
    setBucket(key)
    setPicked([])
  }

  const patchFilters = (patch) => setFilters((prev) => ({ ...prev, ...patch }))

  const pickedTickets = visible.filter((ticket) => picked.includes(ticket.id))
  const pickedIds = pickedTickets.flatMap(approvableIds)
  const pickedMinutes = pickedTickets.reduce((sum, ticket) => sum + ticket.members
    .filter((row) => !row.is_own && row.review_status === 'pending')
    .reduce((acc, row) => acc + (row.ot_minutes || 0), 0), 0)
  const pickableTickets = visible.filter((ticket) => pickable(ticket, canReview))
  const bulkNames = Object.fromEntries(pickedTickets.flatMap((ticket) => ticket.members.map((row) => [row.id, `${row.name} (${ticket.label})`])))

  const cards = BUCKETS.map((item) => ({
    ...item,
    value: counts[item.key] || 0,
    suffix: 'phiếu',
    // Thẻ = 0 → trung tính (không báo động giả)
    tone: counts[item.key] ? item.tone : 'neutral',
  }))

  const yearOptions = [dayjs().year() - 1, dayjs().year(), dayjs().year() + 1].map((y) => ({ value: y, label: `Năm ${y}` }))
  const filterBar = (
    <FilterBar
      isMobile={isMobile}
      search={{
        value: filters.q,
        options: options.names,
        placeholder: 'Nhân viên, công trình / việc, phụ trách, lý do',
        onChange: (v) => patchFilters({ q: v || '' }),
      }}
      period={{
        yearsOnly: true,
        allowClear: false,
        value: { start: month, end: month.endOf('month').startOf('day') },
        onChange: (p) => { if (p) { setMonth(p.start.startOf('month')); setSelectedId(null) } },
        years: { value: year, options: yearOptions, onChange: (y) => { setMonth(month.year(y)); setSelectedId(null) } },
      }}
      fields={[
        { key: 'status', label: 'Nhóm', value: activeBucket === 'all' ? null : activeBucket, options: STATUS_OPTIONS, onChange: (v) => changeBucket(v || 'all'), width: 190 },
        { key: 'otSource', label: 'Loại OT', value: filters.otSource, options: options.otSource, onChange: (v) => patchFilters({ otSource: v }) },
        { key: 'lead', label: 'Phụ trách', value: filters.lead, options: options.lead, onChange: (v) => patchFilters({ lead: v }), more: true },
        { key: 'sourceType', label: 'Loại việc', value: filters.sourceType, options: SOURCE_TYPE_OPTIONS, onChange: (v) => patchFilters({ sourceType: v }), more: true },
      ]}
      tags={[
        filters.carryOver && tickets.some((ticket) => ticket.carry_over)
          ? { key: 'carry', label: 'Gồm phiếu tồn tháng trước (chưa chốt)', onClear: () => patchFilters({ carryOver: false }) }
          : null,
      ]}
      onReset={() => {
        setFilters({ q: '', otSource: null, sourceType: null, lead: null, carryOver: true })
        changeBucket('all')
      }}
      summary={`${visible.length} phiếu`}
    />
  )

  const list = (
    <TicketList
      tickets={visible}
      isMobile={isMobile}
      compact={inline && Boolean(selected)}
      bucket={activeBucket}
      selectedId={selected ? selectedId : null}
      onOpen={setSelectedId}
      canReview={canReview}
      busy={busy}
      actions={actions}
      picked={picked}
      onPick={(id, on) => setPicked((prev) => (on ? [...new Set([...prev, id])] : prev.filter((pk) => pk !== id)))}
      emptyText={EMPTY_TEXT[activeBucket]}
      loading={loading && !data}
    />
  )

  const detail = (
    <TicketDetail
      ticket={selected}
      open={Boolean(selected)}
      inline={inline}
      onClose={() => setSelectedId(null)}
      canReview={canReview}
      busy={busy}
      actions={actions}
    />
  )

  return (
    <div className="otr-page">
      <StatCards items={cards} activeKey={activeBucket} onItemClick={changeBucket} loading={loading && !data} />
      <PageToolbar
        left={(
          <>
            {canReview && pickableTickets.length ? (
              <Button onClick={() => setPicked(pickableTickets.map((ticket) => ticket.id))}>
                Chọn mọi phiếu sẵn sàng ({pickableTickets.length})
              </Button>
            ) : null}
            {!isMobile && data ? (
              <span className="otr-muted">
                Không tự duyệt: nhắc lại sau {data.review_remind_hours} giờ, chuyển cấp trên sau {data.escalate_hours} giờ
              </span>
            ) : null}
          </>
        )}
        right={<ReloadButton onClick={load} loading={loading} />}
      />
      {filterBar}
      <BulkBar count={picked.length} onClear={() => setPicked([])}>
        <Popconfirm
          title={`Duyệt ${picked.length} phiếu?`}
          description={`${pickedIds.length} người · ${otHours(pickedMinutes)} giờ vào Bảng OT. Người không duyệt được sẽ báo lý do.`}
          okText="Duyệt"
          cancelText="Hủy"
          onConfirm={async () => { if (await actions.bulk(pickedIds, bulkNames)) setPicked([]) }}
        >
          <Button type="primary" icon={<CheckOutlined />} loading={busy === 'bulk'}>
            Duyệt {picked.length} phiếu · {otHours(pickedMinutes)}h
          </Button>
        </Popconfirm>
      </BulkBar>
      {data && !canReview ? (
        <Alert type="info" showIcon message="Bạn chỉ xem được. Duyệt / chỉnh giờ / hủy phiếu OT cần quyền Duyệt OT (hoặc Sửa Chấm công) và nằm trong danh sách Người duyệt OT." />
      ) : null}
      {data?.locked ? <Alert type="info" showIcon message={`Tháng ${monthNo}/${year} đã chốt OT — không duyệt / chỉnh / hủy được.`} /> : null}
      {soon.length ? (
        <Alert
          type="warning"
          showIcon
          message={`${soon.length} phiếu sẽ chuyển cấp trên trong 6 giờ tới`}
          action={<Button size="small" onClick={() => { changeBucket('all'); setSelectedId(soon[0].id) }}>Mở phiếu đầu</Button>}
        />
      ) : null}
      <div className={`otr-split${inline && selected ? ' has-detail' : ''}`}>
        <div className="otr-split__list">{list}</div>
        {inline ? detail : null}
      </div>
      {!inline ? detail : null}
      {modals}
    </div>
  )
}
