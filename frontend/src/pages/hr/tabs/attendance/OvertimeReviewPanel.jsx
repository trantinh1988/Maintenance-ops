import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Collapse, Empty, Form, Image, Input, Modal, Popconfirm, Segmented, Spin, message } from 'antd'
import { CheckOutlined, CloseOutlined, EditOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../../../utils/api'
import { BulkBar, DateTimeField, PageToolbar, ReloadButton, StatusTag } from '../../../../components/ui'
import useIsMobile from '../../../../hooks/useIsMobile'
import { OT_CONFIRM_LABELS, OT_REVIEW_LABELS, OT_SUMMARY_TONE, sourceMeta } from '../../../tasks/constants'
import { otHours } from '../../../tasks/components/OvertimePanel'
import './overtimeReview.css'

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

const clock = (iso, baseDay) => {
  if (!iso) return '—'
  const at = dayjs(iso)
  return baseDay && at.format('YYYY-MM-DD') !== baseDay ? at.format('HH:mm DD/MM') : at.format('HH:mm')
}

const EVENT_DETAIL = {
  adjust: (data) => `${clock(data?.before?.started_at)}–${clock(data?.before?.ended_at)} → ${clock(data?.after?.started_at)}–${clock(data?.after?.ended_at)} · ${data?.reason || ''}`,
  review: (data) => [data?.approve ? 'Duyệt' : 'Từ chối', data?.auto ? '(tự động)' : '', data?.note || ''].filter(Boolean).join(' '),
  dispute: (data) => data?.note || '',
  confirm: (data) => (data?.auto ? 'Tự đồng ý (quá hạn xác nhận)' : ''),
  cancel: (data) => data?.reason || '',
  approve: (data) => [data?.approve ? 'Duyệt phiếu' : 'Từ chối phiếu', data?.note || ''].filter(Boolean).join(' · '),
}

// Phiếu chưa được duyệt (Chờ duyệt / Duyệt sau) → duyệt cả phiếu một lần; còn lại duyệt từng người.
const ticketUndecided = (row) => row.approval === 'pending' || row.approval === 'post'

/** Dòng duyệt hàng loạt được: phiếu chưa duyệt (chưa hủy), hoặc giờ đã xong của người còn chờ duyệt. */
export const bulkApprovable = (row) => row.session_status !== 'open' && row.summary !== 'cancelled' && (
  ticketUndecided(row)
  || (row.session_status !== 'planned' && !['approved', 'auto_approved', 'rejected'].includes(row.review_status))
)

/** Ảnh Bắt đầu / Kết thúc OT (đã in giờ máy chủ). Tải qua API của Chấm công, bấm để xem lớn. */
function OtPhoto({ photoId, label }) {
  const [thumb, setThumb] = useState('')
  const [full, setFull] = useState('')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!photoId) return undefined
    let alive = true
    let url = ''
    api.get(`/hr/overtime-review/photos/${photoId}/`, { params: { variant: 'thumb' }, responseType: 'blob' })
      .then((response) => {
        url = URL.createObjectURL(response.data)
        if (alive) setThumb(url)
        else URL.revokeObjectURL(url)
      })
      .catch(() => {})
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [photoId])

  useEffect(() => () => {
    if (full) URL.revokeObjectURL(full)
  }, [full])

  const show = async () => {
    if (!full) {
      try {
        const response = await api.get(`/hr/overtime-review/photos/${photoId}/`, { responseType: 'blob' })
        setFull(URL.createObjectURL(response.data))
      } catch {
        message.error('Không mở được ảnh')
        return
      }
    }
    setOpen(true)
  }

  if (!photoId) return <div className="ot-review__photo is-empty">{label}: chưa có ảnh</div>
  return (
    <figure className="ot-review__photo">
      <button type="button" onClick={show} aria-label={`Xem ảnh ${label}`}>
        {thumb ? <img src={thumb} alt={label} /> : <Spin size="small" />}
      </button>
      <figcaption>{label}</figcaption>
      {full ? (
        <Image
          src={full}
          style={{ display: 'none' }}
          preview={{ visible: open, onVisibleChange: setOpen }}
        />
      ) : null}
    </figure>
  )
}

function ReviewCard({ row, canReview, busy, onApprove, onReject, onAdjust, onTicket, selected, onSelect }) {
  const source = sourceMeta(row.source_type)
  const confirm = OT_CONFIRM_LABELS[row.confirm_status]
  const review = OT_REVIEW_LABELS[row.review_status]
  const isOpen = row.session_status === 'open'
  const isPlanned = row.session_status === 'planned'
  const parts = [
    row.weekday_minutes ? `ngày thường ${otHours(row.weekday_minutes)}` : '',
    row.rest_day_minutes ? `ngày nghỉ ${otHours(row.rest_day_minutes)}` : '',
    row.holiday_minutes ? `ngày lễ ${otHours(row.holiday_minutes)}` : '',
    row.night_minutes ? `trong đó đêm ${otHours(row.night_minutes)}` : '',
    row.bonus_minutes ? `bù tối thiểu gọi ra ${otHours(row.bonus_minutes)}` : '',
    row.break_minutes ? `không tính ${row.break_minutes} phút trong giờ hành chính / nghỉ trưa` : '',
  ].filter(Boolean)
  return (
    <article className="ot-review__card">
      <header className="ot-review__head">
        <div>
          {onSelect && canReview && bulkApprovable(row) ? (
            <Checkbox className="ot-review__pick" checked={selected} onChange={(event) => onSelect(row.id, event.target.checked)} />
          ) : null}
          <strong>{row.name}</strong>
          <span className="cov-muted"> · {dayjs(row.work_date).format('DD/MM/YYYY')}</span>
          <div className="cov-muted">
            {row.label || source.label} · Phụ trách: {row.lead_name}
            {row.channel === 'web' ? ' · nhập trên web' : ' · qua Telegram'}
          </div>
          <div className="cov-muted">
            Nguồn: {row.ot_source_label} · {row.approval_label}
            {row.reason ? ` · Lý do: ${row.reason}` : ''}
          </div>
        </div>
        <div className="ot-review__tags">
          {row.member_summary_label ? (
            <StatusTag tone={OT_SUMMARY_TONE[row.member_summary] || 'neutral'}>{row.member_summary_label}</StatusTag>
          ) : null}
          {!isOpen && !isPlanned && confirm ? <StatusTag tone={confirm.tone}>{confirm.label}</StatusTag> : null}
          {!isOpen && !isPlanned && review ? <StatusTag tone={review.tone}>{review.label}</StatusTag> : null}
          {row.flag_labels.map((label) => <StatusTag key={label} tone="warning">{label}</StatusTag>)}
        </div>
      </header>

      <div className="ot-review__body">
        <div className="ot-review__time">
          {isPlanned ? (
            <b>Dự kiến {row.planned_start ? clock(row.planned_start) : 'chưa rõ giờ'}{row.planned_end ? ` → ${clock(row.planned_end, row.work_date)}` : ''}</b>
          ) : (
            <b>{clock(row.started_at)} → {isOpen ? 'đang làm' : clock(row.ended_at, row.work_date)}</b>
          )}
          {!isOpen && !isPlanned ? <span> = <b>{otHours(row.ot_minutes)} giờ OT</b></span> : null}
          {parts.length ? <div className="cov-muted">{parts.join(' · ')}</div> : null}
          {row.left_at ? <div className="cov-muted">Về sớm lúc {clock(row.left_at, row.work_date)} (phiên đến {clock(row.session_ended_at, row.work_date)})</div> : null}
        </div>
        <div className="ot-review__photos">
          <OtPhoto photoId={row.start_photo_id} label="Bắt đầu" />
          <OtPhoto photoId={row.end_photo_id} label="Kết thúc" />
        </div>
      </div>

      {row.dispute_note ? <Alert type="warning" showIcon message={`Nhân viên báo: ${row.dispute_note}`} /> : null}
      {row.review_note ? (
        <div className="cov-muted">Ghi chú duyệt: {row.review_note}{row.reviewed_by_name ? ` — ${row.reviewed_by_name}` : ''}</div>
      ) : null}

      {row.events?.length ? (
        <Collapse
          ghost
          size="small"
          items={[{
            key: 'log',
            label: `Nhật ký (${row.events.length})`,
            children: (
              <ol className="ot-review__log">
                {row.events.map((event, index) => (
                  <li key={`${event.kind}-${index}`}>
                    <span>{dayjs(event.at).format('DD/MM HH:mm')}</span>
                    <b>{event.kind_label}</b>
                    <span>{event.actor_name}</span>
                    {EVENT_DETAIL[event.kind]?.(event.data) ? <span className="cov-muted">{EVENT_DETAIL[event.kind](event.data)}</span> : null}
                  </li>
                ))}
              </ol>
            ),
          }]}
        />
      ) : null}

      {canReview && ticketUndecided(row) && row.summary !== 'cancelled' ? (
        <footer className="ot-review__actions">
          <Button type="primary" icon={<CheckOutlined />} loading={busy === `ticket:${row.session_id}`} disabled={Boolean(busy)}
            onClick={() => onTicket(row, true)}>
            Duyệt phiếu
          </Button>
          <Button danger icon={<CloseOutlined />} disabled={Boolean(busy)} onClick={() => onTicket(row, false)}>Từ chối phiếu</Button>
          {!isOpen && !isPlanned ? (
            <Button icon={<EditOutlined />} disabled={Boolean(busy)} onClick={() => onAdjust(row)}>Chỉnh giờ</Button>
          ) : null}
        </footer>
      ) : null}
      {canReview && !isOpen && !isPlanned && !ticketUndecided(row) ? (
        <footer className="ot-review__actions">
          {row.review_status !== 'approved' && row.review_status !== 'auto_approved' ? (
            <Button type="primary" icon={<CheckOutlined />} loading={busy === `approve:${row.id}`} disabled={Boolean(busy)} onClick={() => onApprove(row)}>
              Duyệt
            </Button>
          ) : null}
          {row.review_status !== 'rejected' ? (
            <Button danger icon={<CloseOutlined />} disabled={Boolean(busy)} onClick={() => onReject(row)}>Từ chối</Button>
          ) : null}
          <Button icon={<EditOutlined />} disabled={Boolean(busy)} onClick={() => onAdjust(row)}>Chỉnh giờ</Button>
        </footer>
      ) : null}
    </article>
  )
}

/**
 * Duyệt giờ OT từ phiên vào / ra ca (ảnh có dấu giờ máy chủ). Mặc định chỉ phiên cần xem
 * (có cờ hoặc nhân viên báo sai). Không tự duyệt: phiếu chỉ vào Bảng OT khi người duyệt (hoặc phiếu duyệt trước + nhân viên đồng ý).
 */
export default function OvertimeReviewPanel({ year, month, onChanged, onCounts, selectable = false, initialMode = 'flagged' }) {
  const isMobile = useIsMobile()
  const [mode, setMode] = useState(initialMode)
  const [selected, setSelected] = useState([])
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState('')
  const [rejecting, setRejecting] = useState(null)
  const [adjusting, setAdjusting] = useState(null)
  const [rejectForm] = Form.useForm()
  const [adjustForm] = Form.useForm()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/hr/overtime-review/', { params: { year, month, filter: mode } })
      setData(response.data)
      setSelected([])
      onCounts?.(response.data?.counts)
    } catch (err) {
      message.error(errorText(err, 'Không tải được danh sách duyệt OT'))
    } finally {
      setLoading(false)
    }
  }, [year, month, mode, onCounts])

  useEffect(() => { load() }, [load])

  const act = async (key, request, success) => {
    setBusy(key)
    try {
      await request()
      message.success(success)
      await load()
      onChanged?.()
      return true
    } catch (err) {
      message.error(errorText(err, 'Không lưu được'))
      return false
    } finally {
      setBusy('')
    }
  }

  const approve = (row) => act(`approve:${row.id}`, () => api.post(`/hr/overtime-review/${row.id}/approve/`, {}), `Đã duyệt OT của ${row.name}`)

  const ticket = (row, approveIt) => {
    if (!approveIt) {
      rejectForm.resetFields()
      setRejecting({ ...row, ticket: true })
      return
    }
    act(`ticket:${row.session_id}`, () => api.post(`/hr/overtime-review/tickets/${row.session_id}/approve/`, {}),
      'Đã duyệt phiếu OT')
  }

  const submitReject = async () => {
    const { note } = await rejectForm.validateFields()
    const url = rejecting.ticket
      ? `/hr/overtime-review/tickets/${rejecting.session_id}/reject/`
      : `/hr/overtime-review/${rejecting.id}/reject/`
    const ok = await act(`reject:${rejecting.id}`, () => api.post(url, { note }), 'Đã từ chối')
    if (ok) setRejecting(null)
  }

  const openAdjust = (row) => {
    setAdjusting(row)
    adjustForm.setFieldsValue({ started_at: dayjs(row.started_at), ended_at: row.ended_at ? dayjs(row.ended_at) : null, reason: '' })
  }

  const submitAdjust = async () => {
    const values = await adjustForm.validateFields()
    const ok = await act(`adjust:${adjusting.id}`, () => api.post(`/hr/overtime-review/${adjusting.id}/adjust/`, {
      started_at: values.started_at.format('YYYY-MM-DDTHH:mm:ss'),
      ended_at: values.ended_at.format('YYYY-MM-DDTHH:mm:ss'),
      reason: values.reason,
    }), 'Đã chỉnh giờ — dòng chuyển về Chờ duyệt')
    if (ok) setAdjusting(null)
  }

  const counts = data?.counts || {}
  const rows = data?.results || []
  const canReview = Boolean(data?.can_review)
  const approvable = rows.filter(bulkApprovable)

  const toggle = (id, on) => setSelected((prev) => (on ? [...new Set([...prev, id])] : prev.filter((pk) => pk !== id)))

  const bulkApprove = async () => {
    setBusy('bulk')
    try {
      const response = await api.post('/hr/overtime-review/bulk-approve/', { ids: selected })
      const { approved = [], skipped = [] } = response.data || {}
      if (approved.length) message.success(`Đã duyệt ${approved.length} dòng`)
      if (skipped.length) {
        const names = Object.fromEntries(rows.map((row) => [row.id, row.name]))
        Modal.warning({
          title: `${skipped.length} dòng chưa duyệt được`,
          content: (
            <ul style={{ paddingLeft: 18, margin: 0 }}>
              {skipped.map((item) => <li key={item.id}><b>{names[item.id] || `#${item.id}`}</b>: {item.reason}</li>)}
            </ul>
          ),
        })
      }
      await load()
      onChanged?.()
    } catch (err) {
      message.error(errorText(err, 'Không duyệt được'))
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="ot-review">
      <PageToolbar
        left={(
          <>
            <Segmented
              value={mode}
              onChange={setMode}
              options={[
                { value: 'flagged', label: `Quản lý xem lại (${counts.flagged ?? 0})` },
                { value: 'awaiting', label: `Xin OT chờ duyệt (${counts.awaiting ?? 0})` },
                { value: 'pending', label: `Chưa duyệt (${counts.pending ?? 0})` },
                { value: 'all', label: `Tất cả (${counts.all ?? 0})` },
              ]}
            />
            {!isMobile ? (
              <span className="cov-muted">
                Không tự duyệt: nhắc lại sau {data?.review_remind_hours ?? 24} giờ, chuyển cấp trên sau {data?.escalate_hours ?? 48} giờ.
                {counts.open ? ` · ${counts.open} người đang trong phiên OT` : ''}
              </span>
            ) : null}
          </>
        )}
        right={(
          <>
            {selectable && canReview && approvable.length ? (
              <Button onClick={() => setSelected(approvable.map((row) => row.id))}>
                Chọn tất cả có thể duyệt ({approvable.length})
              </Button>
            ) : null}
            <ReloadButton onClick={load} loading={loading} />
          </>
        )}
      />
      {selectable ? (
        <BulkBar count={selected.length} onClear={() => setSelected([])}>
          <Popconfirm
            title={`Duyệt ${selected.length} dòng đã chọn?`}
            description="Phiếu chưa duyệt được duyệt cả phiếu; giờ của từng người đã xong được duyệt. Dòng không duyệt được sẽ báo lý do."
            okText="Duyệt"
            cancelText="Hủy"
            onConfirm={bulkApprove}
          >
            <Button type="primary" icon={<CheckOutlined />} loading={busy === 'bulk'}>Duyệt đã chọn</Button>
          </Popconfirm>
        </BulkBar>
      ) : null}
      {!canReview && data ? (
        <Alert type="info" showIcon message="Bạn chỉ xem được. Duyệt / chỉnh giờ OT cần quyền Duyệt OT (hoặc Sửa Chấm công)." />
      ) : null}
      <Spin spinning={loading && !rows.length}>
        {rows.length ? (
          <div className="ot-review__list">
            {rows.map((row) => (
              <ReviewCard
                key={row.id}
                row={row}
                canReview={canReview}
                busy={busy}
                onApprove={approve}
                onReject={(item) => { rejectForm.resetFields(); setRejecting(item) }}
                onAdjust={openAdjust}
                onTicket={ticket}
                selected={selected.includes(row.id)}
                onSelect={selectable ? toggle : null}
              />
            ))}
          </div>
        ) : (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={mode === 'flagged' ? 'Không có giờ OT nào cần xem trong tháng này' : 'Không có phiên OT nào'}
          />
        )}
      </Spin>

      <Modal
        title={rejecting ? `${rejecting.ticket ? 'Từ chối phiếu OT' : 'Từ chối OT'} — ${rejecting.ticket ? rejecting.label : rejecting.name}` : 'Từ chối OT'}
        open={Boolean(rejecting)}
        onCancel={() => setRejecting(null)}
        onOk={submitReject}
        okText="Từ chối"
        okButtonProps={{ danger: true }}
        cancelText="Hủy"
        confirmLoading={Boolean(rejecting) && busy === `reject:${rejecting?.id}`}
        destroyOnClose
      >
        <Form form={rejectForm} layout="vertical">
          <Form.Item name="note" label="Lý do" rules={[{ required: true, whitespace: true, message: 'Nhập lý do từ chối' }]}>
            <Input.TextArea rows={3} maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={adjusting ? `Chỉnh giờ OT — ${adjusting.name}` : 'Chỉnh giờ OT'}
        open={Boolean(adjusting)}
        onCancel={() => setAdjusting(null)}
        onOk={submitAdjust}
        okText="Lưu"
        cancelText="Hủy"
        confirmLoading={Boolean(adjusting) && busy === `adjust:${adjusting?.id}`}
        destroyOnClose
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="Giờ gốc (theo ảnh) vẫn giữ trong nhật ký. Sau khi chỉnh, dòng về Chờ duyệt."
        />
        <Form form={adjustForm} layout="vertical">
          <Form.Item name="started_at" label="Bắt đầu" rules={[{ required: true, message: 'Chọn giờ bắt đầu' }]}>
            <DateTimeField showTime={{ format: 'HH:mm', minuteStep: 5 }} format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item
            name="ended_at"
            label="Kết thúc"
            dependencies={['started_at']}
            rules={[
              { required: true, message: 'Chọn giờ kết thúc' },
              ({ getFieldValue }) => ({
                validator: (_, value) => (!value || !getFieldValue('started_at') || value.isAfter(getFieldValue('started_at'))
                  ? Promise.resolve()
                  : Promise.reject(new Error('Kết thúc phải sau bắt đầu'))),
              }),
            ]}
          >
            <DateTimeField showTime={{ format: 'HH:mm', minuteStep: 5 }} format="DD/MM/YYYY HH:mm" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="reason" label="Lý do chỉnh" rules={[{ required: true, whitespace: true, message: 'Nhập lý do chỉnh giờ' }]}>
            <Input.TextArea rows={2} maxLength={500} placeholder="Ví dụ: camera cho thấy về lúc 20:00" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  )
}
