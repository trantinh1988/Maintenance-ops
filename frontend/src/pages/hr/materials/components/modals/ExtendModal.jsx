import { useEffect, useState } from 'react'
import { Alert, DatePicker, Input, Modal, Typography } from 'antd'
import dayjs from 'dayjs'
import { atExpectedReturnDefaultTime } from '../../utils/expectedReturnRules'

const { Text } = Typography

/**
 * Gia hạn trả cho một hoặc nhiều thiết bị đang mượn — cách duy nhất để dời hạn
 * (lịch phân công không tự dời hạn nữa). items: [{ movement_id, asset_code, asset_name, expected_return_at }]
 */
const ExtendModal = ({ open, items = [], submitting = false, onOk, onCancel }) => {
  const [due, setDue] = useState(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!open) return
    const latest = items.map((i) => i.expected_return_at).filter(Boolean).sort().pop()
    const base = latest && dayjs(latest).isAfter(dayjs()) ? dayjs(latest) : dayjs()
    setDue(atExpectedReturnDefaultTime(base.add(7, 'day')))
    setNote('')
  }, [open, items])

  return (
    <Modal
      title={items.length > 1 ? `Gia hạn trả — ${items.length} thiết bị` : 'Gia hạn trả'}
      open={open}
      onCancel={onCancel}
      onOk={() => onOk({ movement_ids: items.map((i) => i.movement_id), expected_return_at: due?.toISOString(), note })}
      okText="Gia hạn"
      cancelText="Hủy"
      okButtonProps={{ disabled: !due || !items.length, loading: submitting }}
      destroyOnClose
    >
      <div className="materials-field">
        <Text type="secondary" style={{ fontSize: 12 }}>
          {items
            .slice(0, 6)
            .map((i) => `${i.asset_code || ''} ${i.asset_name || ''}`.trim())
            .join(', ')}
          {items.length > 6 ? ` … và ${items.length - 6} thiết bị khác` : ''}
        </Text>
      </div>
      <div className="materials-field">
        <label className="materials-field-label">Hạn trả mới</label>
        <DatePicker
          showTime={{ format: 'HH:mm' }}
          format="DD/MM/YYYY HH:mm"
          style={{ width: '100%' }}
          value={due}
          onChange={setDue}
          disabledDate={(d) => d && d.isBefore(dayjs(), 'day')}
        />
      </div>
      <div className="materials-field">
        <label className="materials-field-label">Lý do (ghi vào nhật ký phiếu)</label>
        <Input.TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Công trình kéo dài thêm 1 tuần" />
      </div>
      <Alert type="info" showIcon message="Người mượn nhận tin Telegram báo hạn trả mới." />
    </Modal>
  )
}

export default ExtendModal
