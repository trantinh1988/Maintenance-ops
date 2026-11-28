import { useEffect, useState } from 'react'
import { Alert, Modal, Radio, message } from 'antd'
import { getApiErrorMessage } from '../../../utils/api'
import { customerApi } from '../customerApi'
import { contactPhone } from '../customerModel'

/** Gộp các khách hàng trùng vào một: chọn bản giữ lại, các bản kia thành «tên khác» rồi bị xóa. */
export default function MergeModal({ open, customers, onClose, onDone }) {
  const [targetId, setTargetId] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !customers.length) return
    // Gợi ý giữ bản nhiều thông tin nhất
    const score = (c) => (c.address ? 2 : 0) + (contactPhone(c) ? 2 : 0) + (c.contacts?.length || 0) + (c.group ? 1 : 0)
    setTargetId([...customers].sort((a, b) => score(b) - score(a))[0].id)
  }, [open, customers])

  const submit = async () => {
    setBusy(true)
    try {
      const sources = customers.filter((c) => c.id !== targetId).map((c) => c.id)
      const res = await customerApi.merge(targetId, sources)
      message.success(`Đã gộp ${res.merged} khách hàng vào ${res.customer.code} · ${res.customer.name}`)
      onDone?.(res.customer)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa gộp được'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onCancel={onClose} title={`Gộp ${customers.length} khách hàng`} okText="Gộp" onOk={submit}
      confirmLoading={busy} okButtonProps={{ danger: true, disabled: !targetId }} destroyOnHidden>
      <p>Chọn khách hàng <b>giữ lại</b>:</p>
      <Radio.Group value={targetId} onChange={(e) => setTargetId(e.target.value)} className="cus-merge-list">
        {customers.map((c) => (
          <Radio key={c.id} value={c.id}>
            <b>{c.code}</b> · {c.name}
            <div className="cus-sub">{[c.group_name, c.address, contactPhone(c)].filter(Boolean).join(' · ') || 'Chưa có thông tin'}</div>
          </Radio>
        ))}
      </Radio.Group>
      <Alert style={{ marginTop: 12 }} type="warning" showIcon
        message="Các bản còn lại bị xóa sau khi gộp"
        description="Tên của chúng thành «tên khác», người liên hệ và ghi chú chuyển sang; ô còn trống (địa chỉ, SĐT, email, MST, nhóm) lấy từ bản gộp." />
    </Modal>
  )
}
