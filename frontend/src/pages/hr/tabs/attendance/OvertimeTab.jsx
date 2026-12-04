import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  TimePicker,
  Tooltip,
  message,
} from 'antd'
import { CheckSquareOutlined, DownOutlined, EditOutlined, InfoCircleOutlined, SettingOutlined, UnlockOutlined, UpOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import useIsMobile from '../../../../hooks/useIsMobile'
import { ExportMenu, PageToolbar, ReloadButton, StatCards, StatusTag } from '../../../../components/ui'
import {
  OVERNIGHT_RANGE_HINT,
  toTimeRangeValue,
} from '../../../../utils/sundayOvertimeUtils'
import { OT_WORK_TYPE_COLOR } from './constants'
import { Link, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../../../store/authStore'
import {
  DAY_KIND,
  ORIGIN,
  WORK_TYPE_LABEL,
  breakText,
  compCellsText,
  compOffText,
  dayText,
  daysText,
  hoursText,
  payLegend,
  periodText,
  rowMinutes,
  travelNote,
  viewBoard,
} from './overtimeBoardModel'
import { exportBoardExcel, printBoard } from './overtimeBoardExport'
import './overtimeBoard.css'

const errorText = (err, fallback) => err?.response?.data?.detail || fallback
const LEGEND_KEY = 'mo_ot_board_legend'

/** Dòng từ Lịch công tác (kể cả chỉnh tay) mới sửa / bỏ khóa được ở đây; phiên OT chỉnh ở «Duyệt giờ OT». */
const editableRow = (row) => row.origin === 'schedule' || row.origin === 'manual'

function OriginTag({ row }) {
  const origin = ORIGIN[row.origin] || ORIGIN.schedule
  return (
    <Tooltip title={origin.hint}>
      <StatusTag tone={row.flagged ? 'danger' : origin.tone}>
        {row.flagged ? 'Cần xem' : (row.review_status === 'awaiting_confirm' ? 'Chờ NV xác nhận' : origin.label)}
      </StatusTag>
    </Tooltip>
  )
}

function DetailRows({ rows, actions, isMobile, show = {} }) {
  if (isMobile) {
    return (
      <ul className="ot-board__rows">
        {rows.map((row) => (
          <li key={row.id} className={row.origin === 'pending' ? 'is-pending' : ''}>
            <div className="ot-board__row-head">
              <b>{dayText(row.work_date)}</b>
              <StatusTag tone={DAY_KIND[row.day_kind]?.tone}>{DAY_KIND[row.day_kind]?.short}</StatusTag>
              <OriginTag row={row} />
              <span className="ot-board__row-hours">
                {row.is_travel ? '🚐 ' : ''}{hoursText(rowMinutes(row), '0')} giờ{row.is_travel ? ' di chuyển' : ''}
              </span>
            </div>
            <div className="cov-muted">
              {WORK_TYPE_LABEL[row.work_type] || row.work_type_display} · {row.building_name || '—'}
            </div>
            <div className="cov-muted">
              {periodText(row)}
              {row.break_minutes ? ` · nghỉ ${breakText(row.break_minutes)}` : ''}
              {show.night && row.night_minutes ? ` · đêm ${hoursText(row.night_minutes)}` : ''}
            </div>
            {row.comp_off?.length ? <div className="cov-muted">Nghỉ bù cho: {compOffText(row.comp_off)}</div> : null}
            {row.conversion?.note ? <div className="cov-muted">Quy đổi: {row.conversion.note}</div> : null}
            {row.is_travel ? <div className="cov-muted">{travelNote(row)}</div> : null}
            {row.note ? <div className="cov-muted">{row.note}</div> : null}
            {actions(row)}
          </li>
        ))}
      </ul>
    )
  }
  const columns = [
    { title: 'Ngày', key: 'day', width: 92, render: (_, row) => dayText(row.work_date) },
    {
      title: 'Loại ngày', key: 'kind', width: 96,
      render: (_, row) => <StatusTag tone={DAY_KIND[row.day_kind]?.tone}>{DAY_KIND[row.day_kind]?.label}</StatusTag>,
    },
    {
      title: 'Việc', key: 'work', width: 260, ellipsis: true,
      render: (_, row) => (
        <Space size={6}>
          <Tag color={OT_WORK_TYPE_COLOR[row.work_type] || 'default'} style={{ margin: 0 }}>
            {WORK_TYPE_LABEL[row.work_type] || row.work_type_display || '—'}
          </Tag>
          <span>{row.building_name || '—'}</span>
        </Space>
      ),
    },
    { title: 'Khoản giờ', key: 'period', width: 104, align: 'center', render: (_, row) => periodText(row) },
    { title: 'Nghỉ', key: 'break', width: 64, align: 'center', render: (_, row) => breakText(row.break_minutes) },
    {
      title: 'Giờ OT', key: 'ot', width: 72, align: 'right',
      render: (_, row) => (row.is_travel ? '–' : <b className={row.origin === 'pending' ? 'cov-muted' : ''}>{hoursText(row.ot_minutes, '0')}</b>),
    },
    {
      title: <span title="Giờ di chuyển đi / về công trình (hệ số 1) quy về hệ số ngày thường — số lớn = giờ quy đổi, số nhỏ = giờ đi thực tế">Di chuyển (quy đổi)</span>,
      key: 'travel', width: 110, align: 'right',
      render: (_, row) => (row.is_travel ? (
        <Tooltip title={travelNote(row)}>
          <span className={row.origin === 'pending' ? 'cov-muted' : ''}>
            <b>{hoursText(row.travel_equiv_minutes, '0')}</b>
            <span className="cov-muted"> ← {hoursText(row.travel_minutes, '0')}h</span>
          </span>
        </Tooltip>
      ) : '–'),
    },
    show.night ? { title: 'Đêm', key: 'night', width: 60, align: 'right', render: (_, row) => hoursText(row.night_minutes) } : null,
    show.bonus ? {
      title: <span title="Giờ bù lên mức tối thiểu gọi ra (B1, B3 phải đến công trình khác) — đã gồm trong Giờ OT">Bù tối thiểu</span>,
      key: 'bonus', width: 64, align: 'right', render: (_, row) => hoursText(row.bonus_minutes),
    } : null,
    {
      title: <span title="Giờ OT của dòng này đã dùng cho ô nghỉ bù nào trên bảng chấm công (B / BS / BC)">Nghỉ bù cho ngày</span>,
      key: 'comp_off', width: 150,
      render: (_, row) => (row.comp_off?.length
        ? row.comp_off.map((item) => (
          <div key={`${item.day}${item.code}`}>
            <StatusTag tone="accent">{item.code} {dayjs(item.day).format('DD/MM')}</StatusTag>
            <span className="cov-muted"> {hoursText(item.minutes)}h</span>
          </div>
        ))
        : '–'),
    },
    {
      title: <span title="Giờ OT đã dùng cho nghỉ bù (B / BS / BC trên bảng chấm công) và giờ OT còn lại theo hệ số">Quy đổi</span>,
      key: 'paid', width: 120, align: 'right',
      render: (_, row) => {
        const conv = row.conversion
        if (row.is_travel) return <span className="cov-muted">×1 → {hoursText(row.travel_equiv_minutes, '0')}h tính lương</span>
        const left = conv ? conv.left.weekday + conv.left.rest_day + conv.left.holiday : 0
        return (
          <Tooltip title={conv?.note}>
            <span className={row.origin === 'pending' ? 'cov-muted' : ''}>
              {conv?.comp_days ? <b>{conv.comp_days} công · </b> : null}
              còn {hoursText(left, '0')}h
            </span>
          </Tooltip>
        )
      },
    },
    {
      title: 'Cách tính', key: 'conv', width: 260, ellipsis: true,
      render: (_, row) => {
        const note = row.is_travel ? travelNote(row) : row.conversion?.note
        return <Tooltip title={note}>{note || '–'}</Tooltip>
      },
    },
    { title: 'Nguồn', key: 'origin', width: 110, render: (_, row) => <OriginTag row={row} /> },
    { title: 'Ghi chú', dataIndex: 'note', key: 'note', ellipsis: true, render: (text) => text || '–' },
    { title: '', key: 'actions', width: 72, align: 'center', render: (_, row) => actions(row) },
  ].filter(Boolean)
  return (
    <Table
      rowKey="id"
      size="small"
      pagination={false}
      dataSource={rows}
      columns={columns}
      rowClassName={(row) => (row.origin === 'pending' ? 'ot-board__pending' : '')}
      scroll={{ x: 1500 }}
    />
  )
}

/**
 * Tab Ngoài giờ (OT) của Chấm công.
 * - Bảng OT: gom theo nhân viên (tổng ngày thường / ngày nghỉ / lễ / đêm), mở ra từng ngày. Nguồn: phiên OT đã duyệt
 *   (giờ vào / ra có ảnh) là chính; người / việc chưa dùng phiên vẫn tự tính từ Lịch công tác theo luật mới
 *   (có tên trên lưới ngày đó, không cộng chồng nhiều việc trong ngày — backend services/ot_sync_rules.py).
 * - Duyệt OT (phiếu chờ duyệt / cần xem lại, duyệt hàng loạt): trang Nhân sự → Duyệt OT. Cài đặt OT: trang Nhân sự → Cài đặt OT.
 */
const OvertimeTab = ({ year, month, canEdit = true, onChanged, periodControl = null }) => {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const reviewPath = `/hr/ot-review?year=${year}&month=${month}`
  const [board, setBoard] = useState(null)
  const [reviewCounts, setReviewCounts] = useState(null)
  const [employeeId, setEmployeeId] = useState(null)
  const [expanded, setExpanded] = useState([])
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  // Khối «Cách tính & hệ số» mặc định đóng; nhớ lựa chọn trên máy này
  const [legendOpen, setLegendOpen] = useState(() => {
    try { return localStorage.getItem(LEGEND_KEY) === '1' } catch { return false }
  })
  const toggleLegend = () => setLegendOpen((open) => {
    try { localStorage.setItem(LEGEND_KEY, open ? '0' : '1') } catch { /* bỏ qua */ }
    return !open
  })
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm()
  const autoSyncedRef = useRef({})
  const onChangedRef = useRef(onChanged)
  onChangedRef.current = onChanged
  const monthPad = String(month).padStart(2, '0')
  const monthLabel = `${monthPad}/${year}`

  const fetchBoard = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/hr/overtime/board/', { params: { year, month } })
      setBoard(res.data)
    } catch (err) {
      message.error(errorText(err, 'Không tải được Bảng OT'))
    } finally {
      setLoading(false)
    }
  }, [year, month])

  // Số phiếu cần người duyệt xử lý — cùng nhóm với trang Duyệt OT (decide + review + ready, gồm phiếu tồn tháng trước)
  const fetchCounts = useCallback(() => {
    api.get('/hr/overtime-review/queue/', { params: { year, month } })
      .then((res) => setReviewCounts(res.data?.counts || null))
      .catch(() => setReviewCounts(null))
  }, [year, month])

  const handleSync = useCallback(async ({ silent = false } = {}) => {
    setSyncing(true)
    try {
      const res = await api.post('/hr/overtime/sync/', { year, month })
      if (!silent) message.success(`Đã đồng bộ từ Lịch công tác: ${res.data?.total ?? 0} lượt (phiên OT và dòng chỉnh tay giữ nguyên)`)
      await fetchBoard()
      onChangedRef.current?.()
    } catch {
      message.error(silent ? 'Không đồng bộ được OT từ Lịch công tác' : 'Lỗi đồng bộ OT')
    } finally {
      setSyncing(false)
    }
  }, [year, month, fetchBoard])

  // Mở tab / đổi tháng: đồng bộ một lần để khớp Lịch công tác, sau đó chỉ tải lại.
  useEffect(() => {
    const key = `${year}-${month}`
    if (autoSyncedRef.current[key]) fetchBoard()
    else {
      autoSyncedRef.current[key] = true
      handleSync({ silent: true })
    }
    fetchCounts()
  }, [year, month, fetchBoard, handleSync, fetchCounts])

  const visible = useMemo(() => viewBoard(board, employeeId), [board, employeeId])
  const employeeOptions = (board?.employees || []).map((item) => ({ value: item.employee_id, label: item.name }))

  const openEdit = (row) => {
    setEditing(row)
    form.setFieldsValue({
      overtimeTimeRange: toTimeRangeValue(row.start, row.end) || [dayjs('17:00', 'HH:mm'), dayjs('19:00', 'HH:mm')],
      breakMinutes: row.break_minutes || 0,
      note: row.note || '',
    })
  }

  const closeEdit = () => {
    setEditing(null)
    form.resetFields()
  }

  const saveEdit = async () => {
    if (!editing) return
    try {
      const values = await form.validateFields()
      const [from, to] = values.overtimeTimeRange || []
      setSaving(true)
      await api.patch(`/hr/overtime/${editing.id}/`, {
        ot_start_time: from.format('HH:mm:ss'),
        ot_end_time: to.format('HH:mm:ss'),
        break_minutes: parseInt(values.breakMinutes, 10) || 0,
        note: values.note || '',
      })
      message.success('Đã cập nhật OT và khóa chống đồng bộ ghi đè')
      closeEdit()
      await fetchBoard()
      onChangedRef.current?.()
    } catch (err) {
      if (err?.errorFields) return
      const detail = err?.response?.data
      message.error(detail?.detail || detail?.ot_start_time?.[0] || detail?.ot_end_time?.[0] || 'Không lưu được OT')
    } finally {
      setSaving(false)
    }
  }

  const unlock = (row) => {
    Modal.confirm({
      title: 'Bỏ khóa chỉnh tay?',
      content: 'Dòng sẽ lấy lại khoản ngoài giờ từ Lịch công tác khi đồng bộ (theo luật mới).',
      okText: 'Bỏ khóa & đồng bộ',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await api.post(`/hr/overtime/${row.id}/unlock/`)
          message.success('Đã bỏ khóa và đồng bộ lại từ Lịch công tác')
          if (editing?.id === row.id) closeEdit()
          await fetchBoard()
          onChangedRef.current?.()
        } catch (err) {
          message.error(errorText(err, 'Không bỏ khóa được dòng OT'))
        }
      },
    })
  }

  // Chốt tháng OT (services/ot_lock.py): người duyệt OT chốt, chỉ quản trị viên mở chốt (lý do)
  const role = useAuthStore((state) => state.user?.role)
  // Phiếu OT quản lý từ ngày ot_scope.start: giờ OT ghi trên Lịch công tác chỉ còn tính cho ngày trước đó
  // (services/ot_sync_rules.managed_scope). Cả tháng do phiếu quản lý → ẩn nút đồng bộ (trang vẫn tự đồng bộ ngầm).
  const otScope = board?.ot_scope || {}
  const scopeStart = otScope.start ? dayjs(otScope.start).format('DD/MM/YYYY') : ''
  const syncHint = otScope.start
    ? `Lấy lại giờ OT ghi trên Lịch công tác cho các ngày trước ${scopeStart}${otScope.all ? '' : ' và việc ngoài phạm vi phiếu OT'}. Từ ${scopeStart} giờ OT chỉ lấy từ phiếu OT đã duyệt.`
    : 'Quét lại Lịch công tác của tháng — phiên OT và dòng chỉnh tay giữ nguyên'
  const lock = board?.lock || {}
  const locked = Boolean(lock.locked)
  const monthEnded = dayjs(`${year}-${monthPad}-01`).endOf('month').isBefore(dayjs())
  const [lockForm] = Form.useForm()
  const toggleLock = (unlock) => {
    lockForm.resetFields()
    Modal.confirm({
      title: unlock ? `Mở chốt OT tháng ${monthLabel}?` : `Chốt OT tháng ${monthLabel}?`,
      content: (
        <Form form={lockForm} layout="vertical" style={{ marginTop: 8 }}>
          <div className="cov-muted" style={{ marginBottom: 8 }}>
            {unlock
              ? 'Mở chốt cho phép đồng bộ, duyệt, chỉnh giờ, hủy phiếu của tháng này lại — số đã gửi kế toán có thể đổi.'
              : 'Sau khi chốt: không đồng bộ Lịch công tác, không duyệt / chỉnh giờ / hủy phiếu, không sửa tay dòng OT của tháng này.'}
          </div>
          <Form.Item name="note" label={unlock ? 'Lý do mở chốt' : 'Ghi chú (tùy chọn)'}
            rules={unlock ? [{ required: true, whitespace: true, message: 'Nhập lý do' }] : []}>
            <Input.TextArea rows={2} maxLength={255} />
          </Form.Item>
        </Form>
      ),
      okText: unlock ? 'Mở chốt' : 'Chốt tháng',
      okButtonProps: unlock ? { danger: true } : undefined,
      cancelText: 'Đóng',
      onOk: async () => {
        const { note } = await lockForm.validateFields()
        try {
          await api.post('/hr/overtime/month-lock/', { year, month, action: unlock ? 'unlock' : 'lock', note })
          message.success(unlock ? 'Đã mở chốt tháng' : 'Đã chốt OT tháng')
          await fetchBoard()
        } catch (err) {
          message.error(errorText(err, 'Không lưu được'))
          throw err
        }
      },
    })
  }

  const rowActions = (row) => {
    if (row.origin === 'pending') {
      return <Button type="link" size="small" onClick={() => navigate(reviewPath)}>Duyệt</Button>
    }
    if (locked || !canEdit || !editableRow(row)) return null
    return (
      <Space size={0}>
        <Tooltip title="Chỉnh khoản OT"><Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} aria-label="Sửa OT" /></Tooltip>
        {row.manual_override ? (
          <Tooltip title="Bỏ khóa — lấy lại từ Lịch công tác"><Button type="link" size="small" icon={<UnlockOutlined />} onClick={() => unlock(row)} aria-label="Bỏ khóa OT" /></Tooltip>
        ) : null}
      </Space>
    )
  }

  const boardShow = { night: Boolean(board?.show_night), bonus: Boolean(board?.show_bonus) }
  const exportExcel = async (withMethod = true) => {
    try {
      await exportBoardExcel({
        ...visible, monthLabel, payRates: board?.pay_rates, withMethod, show: boardShow, fileName: `NgoaiGio_OT_T${monthPad}_${year}.xlsx`,
      })
      message.success('Đã xuất Excel')
    } catch (err) {
      console.error(err)
      message.error('Không xuất được Excel')
    }
  }

  const exportPdf = (withMethod = true) => {
    if (!printBoard({ ...visible, monthLabel, payRates: board?.pay_rates, withMethod, show: boardShow })) message.error('Trình duyệt chặn cửa sổ in')
  }

  const toReview = reviewCounts ? ['decide', 'review', 'ready'].reduce((sum, key) => sum + (reviewCounts[key] || 0), 0) : 0
  const reviewLink = toReview
    ? `${reviewPath}&filter=${['decide', 'review', 'ready'].find((key) => reviewCounts[key]) || 'all'}`
    : reviewPath
  // Lối sang trang Duyệt OT / Cài đặt OT — cùng hàng thanh công cụ, cuối nhóm phải (sau Tháng · Làm mới · Xuất)
  const pageLinks = (
    <>
      <Link to={reviewLink}>
        <Button type={toReview ? 'primary' : 'default'} icon={<CheckSquareOutlined />}>
          {isMobile ? (toReview || null) : (toReview ? `Duyệt OT · ${toReview} phiếu` : 'Duyệt OT')}
        </Button>
      </Link>
      <Tooltip title={isMobile ? 'Cài đặt OT' : null}>
        <Link to="/hr/ot-settings"><Button icon={<SettingOutlined />} aria-label="Cài đặt OT">{isMobile ? null : 'Cài đặt OT'}</Button></Link>
      </Tooltip>
    </>
  )
  // Làm mới = đồng bộ ngầm giờ OT ghi trên Lịch công tác (ngày ngoài phạm vi phiếu OT) rồi tải lại — thay nút «Đồng bộ dữ liệu cũ»;
  // cả tháng do phiếu OT quản lý hoặc tháng đã chốt thì chỉ tải lại.
  const refresh = () => {
    fetchCounts()
    if (otScope.month_managed || locked) fetchBoard()
    else handleSync({ silent: true })
  }

  const { employees, totals, pending } = visible
  // Cột chỉ hiện khi có tác dụng (backend): đêm = tháng có bản đặt Phụ cấp giờ đêm; bù tối thiểu = có phút bù
  const show = boardShow
  // Hệ số hiện ở tiêu đề cột lấy theo bản đầu tháng (đổi giữa tháng: xem dòng Cách tính / ghi chú từng dòng)
  const rateLabel = (key) => {
    const pay = board?.pay_rates?.[0]
    const value = pay?.[key] ?? (key === 'holiday_rate' ? pay?.rest_day_rate : null)
    return value == null ? '?' : String(value).replace('.', ',')
  }

  const cards = [
    { key: 'ot', label: 'Tổng giờ OT', value: hoursText(totals.ot, '0'), suffix: 'giờ', tone: 'info', hint: `${employees.filter((e) => e.totals.ot).length} người · ${totals.count} lượt` },
    { key: 'weekday', label: 'Ngày thường', value: hoursText(totals.weekday, '0'), suffix: 'giờ', tone: 'neutral' },
    { key: 'rest_day', label: 'Ngày nghỉ', value: hoursText(totals.rest_day, '0'), suffix: 'giờ', tone: 'warning' },
    { key: 'holiday', label: 'Ngày lễ', value: hoursText(totals.holiday, '0'), suffix: 'giờ', tone: 'danger' },
    { key: 'comp_days', label: 'Công nghỉ bù', value: daysText(totals.comp_days, '0'), suffix: 'công', tone: 'success', hint: 'Ngày nghỉ bù B / BS / BC đã ghi trên bảng chấm công' },
    {
      key: 'left', label: 'OT còn lại', suffix: 'giờ', tone: 'info',
      value: hoursText(totals.left_weekday + totals.left_rest_day + totals.left_holiday, '0'),
      hint: `thường ${hoursText(totals.left_weekday, '0')} · nghỉ ${hoursText(totals.left_rest_day, '0')} · lễ ${hoursText(totals.left_holiday, '0')}`,
    },
    show.night ? { key: 'night', label: 'Trong đó đêm', value: hoursText(totals.night, '0'), suffix: 'giờ', tone: 'accent', hint: 'Giờ trong khung đêm — tính phụ cấp đêm' } : null,
    {
      key: 'travel', label: 'Giờ di chuyển', value: hoursText(totals.travel, '0'), suffix: 'giờ', tone: 'neutral',
      hint: totals.travel
        ? `${totals.travel_count} lượt · quy đổi ${hoursText(totals.travel_equiv, '0')}h ×${rateLabel('weekday_rate')}`
        : 'hệ số 1 · không cộng vào Tổng giờ OT',
    },
    {
      key: 'paid', label: `Tổng tính lương ×${rateLabel('weekday_rate')}`, value: hoursText(totals.paid_weekday, '0'), suffix: 'giờ', tone: 'success',
      hint: `OT còn lại thường ${hoursText(totals.left_weekday, '0')} + di chuyển quy đổi ${hoursText(totals.travel_equiv, '0')}`,
    },
    {
      key: 'pending', label: 'Chờ duyệt', value: hoursText(pending.ot, '0'), suffix: 'giờ', tone: 'warning',
      hint: `${pending.count} lượt · chưa cộng${pending.travel ? ` · di chuyển ${hoursText(pending.travel)}h` : ''}`,
    },
  ].filter(Boolean)


  const columns = [
    {
      title: 'Nhân viên', key: 'name', fixed: 'left', width: 200,
      render: (_, item) => (
        <div>
          <b>{item.name}</b>
          {item.employee_code ? <div className="cov-muted">{item.employee_code}</div> : null}
        </div>
      ),
    },
    { title: 'Ngày thường', key: 'weekday', width: 100, align: 'right', render: (_, item) => hoursText(item.totals.weekday) },
    { title: 'Ngày nghỉ', key: 'rest', width: 96, align: 'right', render: (_, item) => hoursText(item.totals.rest_day) },
    { title: 'Ngày lễ', key: 'holiday', width: 84, align: 'right', render: (_, item) => hoursText(item.totals.holiday) },
    {
      title: <span title="= Ngày thường + Ngày nghỉ + Ngày lễ + Giờ bù tối thiểu (chỉ giờ đã duyệt)">Tổng giờ OT</span>,
      key: 'ot', width: 104, align: 'right', render: (_, item) => <b>{hoursText(item.totals.ot, '0')}</b>,
    },
    {
      title: <span title="Số công nghỉ bù (B / BS / BC trên bảng chấm công) đã đổi từ giờ OT ngày thường — mỗi ngày nghỉ bù chỉ lấy OT của ngày liền trước, không trừ phép; bên dưới là ngày nghỉ bù">Nghỉ bù</span>,
      key: 'comp', width: 150, align: 'right',
      render: (_, item) => (
        <Tooltip title={compCellsText(item.comp?.cells) || 'Chưa ghi nghỉ bù trên bảng chấm công'}>
          <div>
            <b>{daysText(item.totals.comp_days)}</b>
            {item.comp?.pool && item.comp.pool > item.comp.left
              ? <span className="cov-muted"> · đổi {hoursText(item.comp.pool - item.comp.left)}h / {hoursText(item.comp.pool)}h OT</span> : null}
          </div>
          {(item.comp?.cells || []).map((cell) => (
            <div key={`${cell.day}${cell.code}`} className="cov-muted" style={{ fontSize: 12 }}>
              {cell.code} {dayjs(cell.day).format('DD/MM')}
            </div>
          ))}
        </Tooltip>
      ),
    },
    {
      title: <span title="Giờ OT thực làm còn lại sau khi trừ phần đã dùng cho nghỉ bù — mỗi cột giữ hệ số của loại ngày, kế toán tính tiền theo các cột này">OT còn lại (theo hệ số)</span>,
      key: 'left',
      children: [
        { title: `Thường ×${rateLabel('weekday_rate')}`, key: 'lw', width: 92, align: 'right', render: (_, item) => <b>{hoursText(item.totals.left_weekday)}</b> },
        { title: `Nghỉ ×${rateLabel('rest_day_rate')}`, key: 'lr', width: 84, align: 'right', render: (_, item) => <b>{hoursText(item.totals.left_rest_day)}</b> },
        { title: `Lễ ×${rateLabel('holiday_rate')}`, key: 'lh', width: 76, align: 'right', render: (_, item) => <b>{hoursText(item.totals.left_holiday)}</b> },
      ],
    },
    show.night ? { title: 'Trong đó đêm', key: 'night', width: 104, align: 'right', render: (_, item) => hoursText(item.totals.night) } : null,
    {
      title: (
        <span title={`Giờ di chuyển đi / về công trình đã duyệt (hệ số 1) quy về hệ số ngày thường: giờ ÷ ${rateLabel('weekday_rate')} (6h → 4h). Số nhỏ = giờ đi thực tế. Không nằm trong Tổng giờ OT, không quy đổi nghỉ bù`}>
          Di chuyển (quy ×{rateLabel('weekday_rate')})
        </span>
      ),
      key: 'travel', width: 130, align: 'right',
      render: (_, item) => (item.totals.travel ? (
        <span>
          <b>{hoursText(item.totals.travel_equiv, '0')}</b>
          <span className="cov-muted"> ← {hoursText(item.totals.travel)}h</span>
        </span>
      ) : '–'),
    },
    {
      title: (
        <span title="Số giờ trả theo hệ số ngày thường = OT còn lại ngày thường + Di chuyển quy đổi. Giờ ngày nghỉ / lễ vẫn ở cột riêng (khác hệ số)">
          Tổng tính lương ×{rateLabel('weekday_rate')}
        </span>
      ),
      key: 'paid', width: 130, align: 'right', render: (_, item) => <b>{hoursText(item.totals.paid_weekday, '0')}</b>,
    },
    show.bonus ? {
      title: <span title="Giờ bù lên mức tối thiểu gọi ra — đã gồm trong Tổng giờ OT">Giờ bù tối thiểu</span>,
      key: 'bonus', width: 120, align: 'right', render: (_, item) => hoursText(item.totals.bonus),
    } : null,
    {
      title: <span title="Số lần OT đã tính (mỗi phiếu OT / mỗi dòng từ Lịch công tác là một lượt)">Lượt</span>,
      key: 'count', width: 64, align: 'right', render: (_, item) => item.totals.count || '–',
    },
    {
      title: <span title="Phiếu đã làm xong nhưng chưa duyệt (hoặc chờ nhân viên xác nhận) — chưa cộng vào Tổng giờ OT">Chờ duyệt</span>,
      key: 'pending', width: 100, align: 'right',
      render: (_, item) => (item.pending.count ? (
        <Tooltip title={item.pending.confirm ? `${item.pending.confirm} lượt chờ nhân viên xác nhận, ${item.pending.count - item.pending.confirm} lượt chờ quản lý duyệt` : 'Chờ quản lý duyệt'}>
          <StatusTag tone="warning">
            {hoursText(item.pending.ot, '0')} giờ{item.pending.travel ? ` · DC ${hoursText(item.pending.travel)}` : ''}
          </StatusTag>
        </Tooltip>
      ) : '–'),
    },
  ].filter(Boolean)

  return (
    <>
      <StatCards
        items={cards}
        loading={loading && !board}
        onItemClick={(key) => { if (key === 'pending') navigate(reviewPath) }}
      />
      <PageToolbar
        left={(
          <>
            {locked ? (
              <Tooltip title={`Chốt bởi ${lock.locked_by || '—'}${lock.locked_at ? ` lúc ${dayjs(lock.locked_at).format('DD/MM HH:mm')}` : ''}${lock.note ? ` · ${lock.note}` : ''}`}>
                <span><StatusTag tone="success">Đã chốt tháng</StatusTag></span>
              </Tooltip>
            ) : null}
            {lock.ready && !locked && monthEnded ? (
              <Button onClick={() => toggleLock(false)}>Chốt tháng</Button>
            ) : null}
            {lock.ready && locked && role === 'admin' ? (
              <Button danger onClick={() => toggleLock(true)}>Mở chốt</Button>
            ) : null}
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Nhân viên"
              value={employeeId}
              onChange={(value) => setEmployeeId(value ?? null)}
              options={employeeOptions}
              style={{ width: isMobile ? 150 : 220 }}
            />
            {board?.pay_rates?.length ? (
              <Button
                type="text"
                icon={<InfoCircleOutlined />}
                onClick={toggleLegend}
                aria-expanded={legendOpen}
              >
                {isMobile ? null : 'Cách tính & hệ số'} {legendOpen ? <UpOutlined /> : <DownOutlined />}
              </Button>
            ) : null}
          </>
        )}
        right={(
          <>
            {periodControl}
            <Tooltip title={otScope.month_managed || locked ? null : syncHint}>
              <span><ReloadButton onClick={refresh} loading={loading || syncing} /></span>
            </Tooltip>
            <ExportMenu
              iconOnly={isMobile}
              items={[
                { key: 'excel', label: 'Excel — kèm Cách tính', onClick: () => exportExcel(true) },
                { key: 'excel-plain', label: 'Excel — không kèm Cách tính', onClick: () => exportExcel(false) },
                { key: 'pdf', label: 'In / PDF — kèm Cách tính', onClick: () => exportPdf(true) },
                { key: 'pdf-plain', label: 'In / PDF — không kèm Cách tính', onClick: () => exportPdf(false) },
              ]}
            />
            <span className="ot-board__divider" aria-hidden />
            {pageLinks}
          </>
        )}
      />
      {legendOpen && board?.pay_rates?.length ? (
        <div className="ot-board__legend cov-muted">
          {payLegend(board.pay_rates).map((line) => <div key={line}>{line}</div>)}
          <div>Giờ OT tính từ hết giờ hành chính (ngày thường 17:00, Thứ Bảy 16:00). <Link to="/hr/ot-settings?tab=pay">Sửa hệ số / quy đổi</Link></div>
        </div>
      ) : null}

      {isMobile ? (
        employees.length ? (
          <div className="ot-board__cards">
            {employees.map((item) => {
              const open = expanded.includes(item.employee_id)
              return (
                <article key={item.employee_id} className="ot-board__card">
                  <button
                    type="button"
                    className="ot-board__card-head"
                    onClick={() => setExpanded((keys) => (open ? keys.filter((k) => k !== item.employee_id) : [...keys, item.employee_id]))}
                  >
                    <b>{item.name}</b>
                    <span className="ot-board__row-hours">{hoursText(item.totals.ot, '0')} giờ</span>
                  </button>
                  <div className="cov-muted">
                    Thường {hoursText(item.totals.weekday, '0')} · Nghỉ {hoursText(item.totals.rest_day, '0')} · Lễ {hoursText(item.totals.holiday, '0')}
                    {show.night && item.totals.night ? ` · Đêm ${hoursText(item.totals.night)}` : ''}
                    {item.totals.travel ? ` · Di chuyển ${hoursText(item.totals.travel)}h → ${hoursText(item.totals.travel_equiv)}h` : ''}
                    {item.totals.comp_days ? ` · ${item.totals.comp_days} công bù` : ''}
                    {` · Còn ${hoursText(item.totals.left_weekday + item.totals.left_rest_day + item.totals.left_holiday, '0')} giờ OT`}
                    {` · Tính lương ×${rateLabel('weekday_rate')}: ${hoursText(item.totals.paid_weekday, '0')} giờ`}
                    {item.pending.count ? ` · Chờ duyệt ${hoursText(item.pending.ot)}` : ''}
                  </div>
                  {open ? <DetailRows rows={item.rows} actions={rowActions} isMobile show={show} /> : null}
                </article>
              )
            })}
          </div>
        ) : (
          <Empty description={loading ? 'Đang tải...' : 'Không có OT trong tháng'} image={Empty.PRESENTED_IMAGE_SIMPLE} />
        )
      ) : (
        <Table
          rowKey="employee_id"
          size="small"
          loading={loading}
          dataSource={employees}
          columns={columns}
          pagination={{ pageSize: 30, hideOnSinglePage: true, showTotal: (total) => `${total} nhân viên` }}
          expandable={{
            expandedRowKeys: expanded,
            onExpandedRowsChange: (keys) => setExpanded(keys),
            expandedRowRender: (item) => <DetailRows rows={item.rows} actions={rowActions} isMobile={false} show={show} />,
            expandRowByClick: true,
          }}
          scroll={{ x: 1320 }}
          locale={{ emptyText: <Empty description="Không có OT trong tháng" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
        />
      )}

      <Modal
        title={editing ? `Chỉnh OT — ${dayText(editing.work_date)} · ${editing.building_name || ''}` : 'Chỉnh OT'}
        open={Boolean(editing)}
        onCancel={closeEdit}
        onOk={saveEdit}
        okText="Lưu & khóa"
        cancelText="Hủy"
        confirmLoading={saving}
        width={520}
        destroyOnClose
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="Giờ OT tính như phiếu OT theo Cài đặt OT: ngày thường chỉ phần ngoài giờ hành chính (từ 17:00) và bỏ nghỉ trưa; ngày nghỉ / lễ tính cả khoảng. Phút nghỉ dưới đây trừ thêm. Lưu sẽ khóa dòng — đồng bộ từ Lịch công tác không ghi đè; «Bỏ khóa» để lấy lại theo lịch."
        />
        <Form form={form} layout="vertical">
          <Form.Item
            label="Khoản thời gian ngoài giờ"
            name="overtimeTimeRange"
            rules={[{ required: true, message: 'Chọn khoảng thời gian OT' }]}
            extra={OVERNIGHT_RANGE_HINT}
          >
            <TimePicker.RangePicker order={false} format="HH:mm" minuteStep={15} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            label="Thời gian nghỉ (phút)"
            name="breakMinutes"
            rules={[{ required: true, message: 'Nhập phút nghỉ (0 nếu không trừ)' }]}
            tooltip="Không tính vào số giờ OT."
          >
            <InputNumber min={0} max={24 * 60} step={15} style={{ width: '100%' }} addonAfter="phút" />
          </Form.Item>
          <Form.Item label="Ghi chú" name="note">
            <Input.TextArea rows={2} maxLength={500} showCount />
          </Form.Item>
        </Form>
      </Modal>
    </>
  )
}

export default OvertimeTab
