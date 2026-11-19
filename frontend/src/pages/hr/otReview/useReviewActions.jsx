import { useState } from 'react'
import { Alert, Form, Input, Modal, message } from 'antd'
import dayjs from 'dayjs'
import api from '../../../utils/api'
import { DateTimeField } from '../../../components/ui'
import { dayText } from './otReviewModel'

const errorText = (err, fallback) => err?.response?.data?.detail || fallback

const REJECT_TICKET_HINT = {
  planned: 'Phiếu chưa bắt đầu: từ chối = hủy phiếu (bỏ cả ô Tăng ca trên lưới), nhân viên không bắt đầu OT được.',
  open: 'Phiếu đang OT: chỉ gắn cờ «Bị từ chối khi đã bắt đầu» — xử lý giờ từng người sau khi kết thúc.',
}

/**
 * Thao tác của trang Duyệt OT + 3 hộp thoại (Từ chối · Chỉnh giờ · Hủy phiếu). API giữ nguyên như trang cũ:
 *   tickets/<id>/approve|reject|adjust|cancel/ · <member>/approve|reject|adjust/ · bulk-approve/ {ids}
 * onDone(ticketId) chạy sau mỗi lần lưu thành công (trang tải lại + mở phiếu kế tiếp nếu cần).
 */
export default function useReviewActions({ onDone }) {
  const [busy, setBusy] = useState('')
  const [rejecting, setRejecting] = useState(null)   // { ticket, member? }
  const [adjusting, setAdjusting] = useState(null)   // { ticket, member? }
  const [cancelling, setCancelling] = useState(null) // ticket
  const [rejectForm] = Form.useForm()
  const [adjustForm] = Form.useForm()
  const [cancelForm] = Form.useForm()

  const run = async (key, request, success, ticketId) => {
    setBusy(key)
    try {
      const response = await request()
      if (success) message.success(success)
      await onDone?.(ticketId, response)
      return true
    } catch (err) {
      message.error(errorText(err, 'Không lưu được'))
      return false
    } finally {
      setBusy('')
    }
  }

  /** Duyệt hàng loạt theo id người (phiếu chưa duyệt được duyệt cả phiếu). Dòng không duyệt được → báo lý do. */
  const approveIds = async (ids, names, ticketId) => {
    setBusy(ticketId ? `approve:${ticketId}` : 'bulk')
    try {
      const response = await api.post('/hr/overtime-review/bulk-approve/', { ids })
      const { approved = [], skipped = [] } = response.data || {}
      if (approved.length) message.success(`Đã duyệt ${approved.length} người`)
      if (skipped.length) {
        Modal.warning({
          title: `${skipped.length} người chưa duyệt được`,
          content: (
            <ul style={{ paddingLeft: 18, margin: 0 }}>
              {skipped.map((item) => <li key={item.id}><b>{names[item.id] || `#${item.id}`}</b>: {item.reason}</li>)}
            </ul>
          ),
        })
      }
      await onDone?.(ticketId, response, { advance: !skipped.length })
      return !skipped.length
    } catch (err) {
      message.error(errorText(err, 'Không duyệt được'))
      return false
    } finally {
      setBusy('')
    }
  }

  const fillAdjust = (start, end) => adjustForm.setFieldsValue({
    started_at: start ? dayjs(start) : null, ended_at: end ? dayjs(end) : null, reason: '',
  })

  const actions = {
    approveTicket: (ticket) => run(`approve:${ticket.id}`, () => api.post(`/hr/overtime-review/tickets/${ticket.id}/approve/`, {}),
      'Đã đồng ý phiếu OT', ticket.id),
    approve: (ticket, ids) => approveIds(ids, Object.fromEntries(ticket.members.map((row) => [row.id, row.name])), ticket.id),
    bulk: (ids, names) => approveIds(ids, names, null),
    approveMember: (ticket, row) => run(`member:${row.id}`, () => api.post(`/hr/overtime-review/${row.id}/approve/`, {}),
      `Đã duyệt OT của ${row.name}`, ticket.id),
    rejectTicket: (ticket) => { rejectForm.resetFields(); setRejecting({ ticket }) },
    rejectMember: (ticket, member) => { rejectForm.resetFields(); setRejecting({ ticket, member }) },
    adjustMember: (ticket, member) => {
      setAdjusting({ ticket, member })
      // Quên Bắt đầu / Xong việc: điền sẵn giờ dự kiến của phiếu
      fillAdjust(member.started_at || ticket.planned_start, member.ended_at || ticket.planned_end)
    },
    adjustTicket: (ticket) => {
      setAdjusting({ ticket })
      fillAdjust(ticket.started_at || ticket.planned_start, ticket.ended_at || ticket.planned_end)
    },
    cancel: (ticket) => { cancelForm.resetFields(); setCancelling(ticket) },
  }

  const submitReject = async () => {
    const { note } = await rejectForm.validateFields()
    const { ticket, member } = rejecting
    const url = member ? `/hr/overtime-review/${member.id}/reject/` : `/hr/overtime-review/tickets/${ticket.id}/reject/`
    if (await run('reject', () => api.post(url, { note }), 'Đã từ chối', ticket.id)) setRejecting(null)
  }

  const submitAdjust = async () => {
    const values = await adjustForm.validateFields()
    const { ticket, member } = adjusting
    const url = member ? `/hr/overtime-review/${member.id}/adjust/` : `/hr/overtime-review/tickets/${ticket.id}/adjust/`
    const ok = await run('adjust', () => api.post(url, {
      started_at: values.started_at.format('YYYY-MM-DDTHH:mm:ss'),
      ended_at: values.ended_at.format('YYYY-MM-DDTHH:mm:ss'),
      reason: values.reason,
    }), 'Đã ghi giờ — bấm Duyệt để vào Bảng OT', null)
    if (ok) setAdjusting(null)
  }

  const submitCancel = async () => {
    const { reason } = await cancelForm.validateFields()
    const ticket = cancelling
    if (await run('cancel', () => api.post(`/hr/overtime-review/tickets/${ticket.id}/cancel/`, { reason }), 'Đã hủy phiếu OT', ticket.id)) {
      setCancelling(null)
    }
  }

  const cancelStarted = cancelling && cancelling.status !== 'planned'
  const cancelApproved = cancelling?.members.some((row) => ['approved', 'auto_approved'].includes(row.review_status))

  const modals = (
    <>
      <Modal
        title={rejecting ? `${rejecting.member ? 'Từ chối OT' : 'Từ chối phiếu OT'} — ${rejecting.member ? rejecting.member.name : rejecting.ticket.label}` : 'Từ chối OT'}
        open={Boolean(rejecting)}
        onCancel={() => setRejecting(null)}
        onOk={submitReject}
        okText="Từ chối"
        okButtonProps={{ danger: true }}
        cancelText="Đóng"
        confirmLoading={busy === 'reject'}
        destroyOnClose
      >
        {rejecting && !rejecting.member ? (
          <Alert type="info" showIcon style={{ marginBottom: 12 }}
            message={REJECT_TICKET_HINT[rejecting.ticket.status]
              || 'Phiếu đã làm xong: giờ của mọi người còn chờ duyệt bị từ chối (người đã duyệt giữ nguyên).'} />
        ) : null}
        <Form form={rejectForm} layout="vertical">
          <Form.Item name="note" label="Lý do" rules={[{ required: true, whitespace: true, message: 'Nhập lý do từ chối' }]}>
            <Input.TextArea rows={3} maxLength={500} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={cancelling ? `Hủy phiếu OT — ${cancelling.label || ''} · ${dayText(cancelling.work_date)}` : 'Hủy phiếu OT'}
        open={Boolean(cancelling)}
        onCancel={() => setCancelling(null)}
        onOk={submitCancel}
        okText="Hủy phiếu"
        okButtonProps={{ danger: true }}
        cancelText="Đóng"
        confirmLoading={busy === 'cancel'}
        destroyOnClose
      >
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={cancelStarted
            ? `Phiếu bị hủy cho cả ${cancelling.members.length} người${cancelApproved ? ', giờ đã duyệt bị gỡ khỏi Bảng OT' : ''}. Phiếu và nhật ký vẫn lưu để tra soát.`
            : 'Phiếu chưa bắt đầu: bỏ cả ô Tăng ca trên lưới (nếu có) và báo Telegram cho người liên quan.'}
        />
        <Form form={cancelForm} layout="vertical">
          <Form.Item name="reason" label="Lý do hủy" rules={[{ required: true, whitespace: true, message: 'Nhập lý do hủy' }]}>
            <Input.TextArea rows={2} maxLength={255} placeholder="Ví dụ: xin nhầm việc, trùng phiếu, không cần ở lại" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={adjusting ? `Chỉnh giờ OT — ${adjusting.member ? adjusting.member.name : `cả phiếu (${adjusting.ticket.members.length} người)`}` : 'Chỉnh giờ OT'}
        open={Boolean(adjusting)}
        onCancel={() => setAdjusting(null)}
        onOk={submitAdjust}
        okText="Lưu"
        cancelText="Đóng"
        confirmLoading={busy === 'adjust'}
        destroyOnClose
      >
        <Alert type="info" showIcon style={{ marginBottom: 12 }}
          message={adjusting && !adjusting.member
            ? 'Ghi cùng giờ cho mọi người chưa duyệt trong phiếu (người về sớm thì chỉnh riêng từng dòng). Sau khi lưu, bấm Duyệt để vào Bảng OT.'
            : 'Giờ gốc (theo ảnh) vẫn giữ trong nhật ký. Sau khi chỉnh, dòng về Chờ duyệt.'} />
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
    </>
  )

  return { actions, modals, busy }
}
