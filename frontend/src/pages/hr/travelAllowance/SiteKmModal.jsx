import { useEffect, useState } from 'react'
import { Form, Input, InputNumber, Modal, Segmented, message } from 'antd'
import api, { getApiErrorMessage } from '../../../utils/api'
import { MODE_OPTIONS } from './travelModel'

/**
 * Nhập km cho một công trình.
 * target = { site_id?, name? } — có site_id: đặt km cho công trình đó; không có: thêm công trình theo tên
 * (tên trùng công trình có sẵn thì dùng lại, không thì tạo «Công trình khách hàng» cùng tên để lịch tự khớp).
 */
export default function SiteKmModal({ target, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const mode = Form.useWatch('mode', form)
  const known = Boolean(target?.site_id)

  useEffect(() => {
    if (target) form.setFieldsValue({ name: target.name || '', mode: 'city', km_from_company: undefined })
  }, [target, form])

  const save = async () => {
    const values = await form.validateFields()
    const payload = { mode: values.mode, km_from_company: values.mode === 'province' ? null : values.km_from_company }
    setSaving(true)
    try {
      if (known) {
        await api.put(`/travel-allowance/sites/${target.site_id}/`, payload)
        message.success('Đã lưu km')
      } else {
        const res = await api.post('/travel-allowance/sites/', { ...payload, name: values.name })
        message.success(res.data.created ? `Đã thêm «${res.data.name}» vào danh mục công trình` : `Đã lưu km cho «${res.data.name}»`)
      }
      onSaved()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={Boolean(target)}
      title={known ? `Km tới ${target?.name || 'công trình'}` : 'Thêm công trình vào bảng km'}
      onCancel={onClose}
      onOk={save}
      okText="Lưu"
      cancelText="Hủy"
      confirmLoading={saving}
      destroyOnClose
    >
      <Form form={form} layout="vertical">
        {!known && (
          <Form.Item
            name="name"
            label="Tên công trình"
            tooltip="Ghi đúng tên trên Lịch công tác để phiếu tự khớp. Tên trùng công trình đã có thì dùng lại công trình đó."
            rules={[{ required: true, whitespace: true, message: 'Nhập tên công trình' }]}
          >
            <Input maxLength={255} />
          </Form.Item>
        )}
        <Form.Item name="mode" label="Cách đi">
          <Segmented options={MODE_OPTIONS} />
        </Form.Item>
        {mode !== 'province' && (
          <Form.Item
            name="km_from_company"
            label="Km từ công ty"
            tooltip="Một chiều. Phiếu tự nhân 2 cho mỗi công trình đi trong ngày."
            rules={[{ required: true, message: 'Nhập km' }]}
          >
            <InputNumber min={0} max={2000} step={0.5} addonAfter="km" style={{ width: 180 }} />
          </Form.Item>
        )}
      </Form>
    </Modal>
  )
}
