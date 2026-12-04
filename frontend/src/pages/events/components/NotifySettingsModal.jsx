import { useEffect, useState } from 'react'
import { Alert, Form, InputNumber, Modal, Select, Switch, Tag, message } from 'antd'
import { getApiErrorMessage } from '../../../utils/api'
import { eventApi } from '../eventApi'
import { channelLabel } from '../../../utils/botChannel'

/** Cài đặt gửi & nhắc của một sự kiện: số ngày nhắc, người nhận báo cáo phản hồi, tóm tắt mỗi sáng. */
export default function NotifySettingsModal({ open, event, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [options, setOptions] = useState([])
  const [saving, setSaving] = useState(false)
  const ids = Form.useWatch('notify_user_ids', form) || []

  useEffect(() => {
    if (!open) return
    form.setFieldsValue({
      remind_rsvp_days: event.remind_rsvp_days ?? 2,
      remind_event_days: event.remind_event_days ?? 1,
      notify_user_ids: event.notify_user_ids || [],
      daily_summary: event.daily_summary !== false,
    })
    eventApi.notifyOptions().then(setOptions).catch(() => setOptions([]))
  }, [open, event, form])

  const save = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const next = await eventApi.update(event.id, values)
      message.success('Đã lưu cài đặt gửi & nhắc')
      onSaved(next)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được'))
    } finally {
      setSaving(false)
    }
  }

  const unlinked = options.filter((o) => ids.includes(o.id) && !o.telegram_linked)
  return (
    <Modal open={open} onCancel={onClose} onOk={save} okText="Lưu" cancelText="Hủy" confirmLoading={saving} title="Cài đặt gửi & nhắc" width={560} destroyOnHidden>
      <Form form={form} layout="vertical">
        <Form.Item name="remind_rsvp_days" label="Nhắc người chưa xác nhận trước hạn xác nhận"
          extra={event.rsvp_deadline ? 'Gửi một lần qua bot (Telegram / Zalo) cho nhân sự nội bộ chưa trả lời. 0 = không nhắc.' : 'Sự kiện chưa đặt hạn xác nhận (tab Nội dung thiệp → Xác nhận tham dự) nên chưa nhắc được.'}>
          <InputNumber min={0} max={30} addonAfter="ngày" style={{ width: 160 }} />
        </Form.Item>
        <Form.Item name="remind_event_days" label="Nhắc người tham dự trước sự kiện" tooltip="Kèm giờ đón khách, địa điểm, link thiệp (mã check-in). 0 = không nhắc.">
          <InputNumber min={0} max={14} addonAfter="ngày" style={{ width: 160 }} />
        </Form.Item>
        <p className="ev-hint">Tin nhắc tự động chỉ gửi từ 08:00 đến 20:00, khi thiệp đang bật và trong thời gian hiệu lực.</p>
        <Form.Item name="notify_user_ids" label="Người nhận báo cáo phản hồi (Telegram / Zalo)" tooltip="Mặc định: người tạo sự kiện + HR. Báo khi có khách trả lời (gom vài phút một tin).">
          <Select mode="multiple" allowClear placeholder="Chọn người nhận" optionFilterProp="label"
            options={options.map((o) => ({ value: o.id, label: o.name, desc: o.telegram_linked, channel: o.channel }))}
            optionRender={(opt) => <span>{opt.label} {opt.data.desc
              ? (opt.data.channel ? <Tag bordered={false}>{channelLabel(opt.data.channel)}</Tag> : null)
              : <Tag bordered={false} color="orange">Chưa liên kết Telegram / Zalo</Tag>}</span>} />
        </Form.Item>
        {unlinked.length ? <Alert type="warning" showIcon message={`${unlinked.map((u) => u.name).join(', ')} chưa liên kết Telegram / Zalo nên sẽ không nhận được báo cáo.`} style={{ marginBottom: 12 }} /> : null}
        <Form.Item name="daily_summary" label="Tóm tắt mỗi sáng (07:30)" valuePropName="checked" tooltip="Số tham dự / không / chưa trả lời / chưa mở thiệp, gửi cho người nhận báo cáo khi thiệp đang mở.">
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  )
}
