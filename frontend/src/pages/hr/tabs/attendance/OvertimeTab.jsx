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
import { EditOutlined, SettingOutlined, SyncOutlined, UnlockOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import useIsMobile from '../../../../hooks/useIsMobile'
import { ExportMenu, PageToolbar, ReloadButton, StatCards, StatusTag } from '../../../../components/ui'
import {
  formatOtPreviewLabel,
  OVERNIGHT_RANGE_HINT,
  previewOtHours,
  toTimeRangeValue,
} from '../../../../utils/sundayOvertimeUtils'
import { OT_WORK_TYPE_COLOR } from './constants'
import { Link, useNavigate } from 'react-router-dom'
import {
  DAY_KIND,
  ORIGIN,
  WORK_TYPE_LABEL,
  breakText,
  dayText,
  hoursText,
  periodText,
  viewBoard,
} from './overtimeBoardModel'
import { exportBoardExcel, printBoard } from './overtimeBoardExport'
import './overtimeReview.css'

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/** Dòng từ Lịch công tác (kể cả chỉnh tay) mới sửa / bỏ khóa được ở đây; phiên OT chỉnh ở «Duyệt giờ OT». */
const editableRow = (row) => row.origin === 'schedule' || row.origin === 'manual'

function OriginTag({ row }) {
  const origin = ORIGIN[row.origin] || ORIGIN.schedule
  return (
    <Tooltip title={origin.hint}>
      <StatusTag tone={row.flagged ? 'danger' : origin.tone}>{row.flagged ? 'Cần xem' : origin.label}</StatusTag>
    </Tooltip>
  )
}

function DetailRows({ rows, actions, isMobile }) {
  if (isMobile) {
    return (
      <ul className="ot-board__rows">
        {rows.map((row) => (
          <li key={row.id} className={row.origin === 'pending' ? 'is-pending' : ''}>
            <div className="ot-board__row-head">
              <b>{dayText(row.work_date)}</b>
              <StatusTag tone={DAY_KIND[row.day_kind]?.tone}>{DAY_KIND[row.day_kind]?.short}</StatusTag>
              <OriginTag row={row} />
              <span className="ot-board__row-hours">{hoursText(row.ot_minutes, '0')} giờ</span>
            </div>
            <div className="cov-muted">
              {WORK_TYPE_LABEL[row.work_type] || row.work_type_display} · {row.building_name || '—'}
            </div>
            <div className="cov-muted">
              {periodText(row)}
              {row.break_minutes ? ` · nghỉ ${breakText(row.break_minutes)}` : ''}
              {row.night_minutes ? ` · đêm ${hoursText(row.night_minutes)}` : ''}
            </div>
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
      render: (_, row) => <b className={row.origin === 'pending' ? 'cov-muted' : ''}>{hoursText(row.ot_minutes, '0')}</b>,
    },
    { title: 'Đêm', key: 'night', width: 60, align: 'right', render: (_, row) => hoursText(row.night_minutes) },
    {
      title: <span title="Giờ bù lên mức tối thiểu gọi ra (B1, B3 phải đến công trình khác) — đã gồm trong Giờ OT">Bù</span>,
      key: 'bonus', width: 56, align: 'right', render: (_, row) => hoursText(row.bonus_minutes),
    },
    { title: 'Nguồn', key: 'origin', width: 110, render: (_, row) => <OriginTag row={row} /> },
    { title: 'Ghi chú', dataIndex: 'note', key: 'note', ellipsis: true, render: (text) => text || '–' },
    { title: '', key: 'actions', width: 72, align: 'center', render: (_, row) => actions(row) },
  ]
  return (
    <Table
      rowKey="id"
      size="small"
      pagination={false}
      dataSource={rows}
      columns={columns}
      rowClassName={(row) => (row.origin === 'pending' ? 'ot-board__pending' : '')}
      scroll={{ x: 1000 }}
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
const OvertimeTab = ({ year, month, canEdit = true, onChanged }) => {
  const isMobile = useIsMobile()
  const navigate = useNavigate()
  const reviewPath = `/hr/ot-review?year=${year}&month=${month}`
  const [board, setBoard] = useState(null)
  const [reviewCounts, setReviewCounts] = useState(null)
  const [employeeId, setEmployeeId] = useState(null)
  const [expanded, setExpanded] = useState([])
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [editing, setEditing] = useState(null)
  const [saving, setSaving] = useState(false)
  const [form] = Form.useForm()
  const autoSyncedRef = useRef({})
  const onChangedRef = useRef(onChanged)
  onChangedRef.current = onChanged
  const monthPad = String(month).padStart(2, '0')
  const monthLabel = `${monthPad}/${year}`

  const watchRange = Form.useWatch('overtimeTimeRange', form)
  const watchBreak = Form.useWatch('breakMinutes', form)
  const preview = useMemo(() => {
    const [from, to] = watchRange || []
    if (!from || !to) return null
    const result = previewOtHours({ timeFrom: from, timeTo: to, breakMode: 'manual', breakMinutes: watchBreak, isOffDay: false })
    return result.grossHours ? result : null
  }, [watchRange, watchBreak])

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

  const fetchCounts = useCallback(() => {
    api.get('/hr/overtime-review/', { params: { year, month, filter: 'flagged' } })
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

  const rowActions = (row) => {
    if (row.origin === 'pending') {
      return <Button type="link" size="small" onClick={() => navigate(reviewPath)}>Duyệt</Button>
    }
    if (!canEdit || !editableRow(row)) return null
    return (
      <Space size={0}>
        <Tooltip title="Chỉnh khoản OT"><Button type="link" size="small" icon={<EditOutlined />} onClick={() => openEdit(row)} aria-label="Sửa OT" /></Tooltip>
        {row.manual_override ? (
          <Tooltip title="Bỏ khóa — lấy lại từ Lịch công tác"><Button type="link" size="small" icon={<UnlockOutlined />} onClick={() => unlock(row)} aria-label="Bỏ khóa OT" /></Tooltip>
        ) : null}
      </Space>
    )
  }

  const exportExcel = async () => {
    try {
      await exportBoardExcel({ ...visible, monthLabel, fileName: `NgoaiGio_OT_T${monthPad}_${year}.xlsx` })
      message.success('Đã xuất Excel')
    } catch (err) {
      console.error(err)
      message.error('Không xuất được Excel')
    }
  }

  const exportPdf = () => {
    if (!printBoard({ ...visible, monthLabel })) message.error('Trình duyệt chặn cửa sổ in')
  }

  const flagged = reviewCounts?.flagged || 0
  const viewSwitch = (
    <div className="ot-board__switch">
      <Link to={reviewPath}><Button type={flagged ? 'primary' : 'default'}>{flagged ? `Duyệt OT (${flagged} cần xem)` : 'Duyệt OT'}</Button></Link>
      <Link to="/hr/ot-settings"><Button icon={<SettingOutlined />}>Cài đặt OT</Button></Link>
    </div>
  )

  const { employees, totals, pending } = visible
  const cards = [
    { key: 'ot', label: 'Tổng giờ OT', value: hoursText(totals.ot, '0'), suffix: 'giờ', tone: 'info', hint: `${employees.filter((e) => e.totals.ot).length} người · ${totals.count} lượt` },
    { key: 'weekday', label: 'Ngày thường', value: hoursText(totals.weekday, '0'), suffix: 'giờ', tone: 'neutral' },
    { key: 'rest_day', label: 'Ngày nghỉ', value: hoursText(totals.rest_day, '0'), suffix: 'giờ', tone: 'warning' },
    { key: 'holiday', label: 'Ngày lễ', value: hoursText(totals.holiday, '0'), suffix: 'giờ', tone: 'danger' },
    { key: 'night', label: 'Trong đó đêm', value: hoursText(totals.night, '0'), suffix: 'giờ', tone: 'accent', hint: '22:00–06:00' },
    { key: 'pending', label: 'Chờ duyệt', value: hoursText(pending.ot, '0'), suffix: 'giờ', tone: 'warning', hint: `${pending.count} lượt · chưa cộng` },
  ]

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
    { title: 'Tổng giờ OT', key: 'ot', width: 104, align: 'right', render: (_, item) => <b>{hoursText(item.totals.ot, '0')}</b> },
    { title: 'Trong đó đêm', key: 'night', width: 104, align: 'right', render: (_, item) => hoursText(item.totals.night) },
    {
      title: <span title="Giờ bù lên mức tối thiểu gọi ra — đã gồm trong Tổng giờ OT">Giờ bù tối thiểu</span>,
      key: 'bonus', width: 120, align: 'right', render: (_, item) => hoursText(item.totals.bonus),
    },
    { title: 'Lượt', key: 'count', width: 64, align: 'right', render: (_, item) => item.totals.count || '–' },
    {
      title: 'Chờ duyệt', key: 'pending', width: 100, align: 'right',
      render: (_, item) => (item.pending.count
        ? <StatusTag tone="warning">{hoursText(item.pending.ot, '0')} giờ</StatusTag>
        : '–'),
    },
  ]

  return (
    <>
      {viewSwitch}
      <StatCards
        items={cards}
        loading={loading && !board}
        onItemClick={(key) => { if (key === 'pending') navigate(reviewPath) }}
      />
      <PageToolbar
        left={(
          <>
            <Tooltip title="Quét lại Lịch công tác của tháng theo luật mới — phiên OT và dòng chỉnh tay giữ nguyên">
              <Button icon={<SyncOutlined />} loading={syncing} onClick={() => handleSync()}>
                {isMobile ? null : 'Đồng bộ từ Lịch công tác'}
              </Button>
            </Tooltip>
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
          </>
        )}
        right={(
          <>
            <ReloadButton onClick={fetchBoard} loading={loading} />
            <ExportMenu
              iconOnly={isMobile}
              items={[
                { key: 'excel', label: 'Excel (.xlsx)', onClick: exportExcel },
                { key: 'pdf', label: 'In / PDF', onClick: exportPdf },
              ]}
            />
          </>
        )}
      />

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
                    {item.totals.night ? ` · Đêm ${hoursText(item.totals.night)}` : ''}
                    {item.pending.count ? ` · Chờ duyệt ${hoursText(item.pending.ot)}` : ''}
                  </div>
                  {open ? <DetailRows rows={item.rows} actions={rowActions} isMobile /> : null}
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
            expandedRowRender: (item) => <DetailRows rows={item.rows} actions={rowActions} isMobile={false} />,
            expandRowByClick: true,
          }}
          scroll={{ x: 960 }}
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
          message="Lưu sẽ khóa dòng này — đồng bộ từ Lịch công tác không ghi đè. Dùng «Bỏ khóa» để lấy lại theo lịch."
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
            extra="Không tính vào số giờ OT."
          >
            <InputNumber min={0} max={24 * 60} step={15} style={{ width: '100%' }} addonAfter="phút" />
          </Form.Item>
          <Form.Item label="Ghi chú" name="note">
            <Input.TextArea rows={2} maxLength={500} showCount />
          </Form.Item>
          {preview ? <Alert type="success" showIcon message={formatOtPreviewLabel(preview, { prefix: 'Số giờ OT', fractionDigits: 1 })} /> : null}
        </Form>
      </Modal>
    </>
  )
}

export default OvertimeTab
