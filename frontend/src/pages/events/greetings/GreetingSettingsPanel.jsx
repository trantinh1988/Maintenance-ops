import { useEffect, useRef, useState } from 'react'
import { Button, Form, Input, Modal, Select, Switch, TimePicker, message } from 'antd'
import { EyeOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { FormSection } from '../../../components/ui'
import { getApiErrorMessage } from '../../../utils/api'
import { greetingApi } from './greetingApi'
import { KIND_META, PLACEHOLDER_HELP } from './greetingModel'

const KIND_HINT = {
  birthday: 'Gửi riêng cho nhân viên đúng ngày sinh (theo hồ sơ nhân sự).',
  anniversary: 'Gửi vào ngày tròn năm kể từ ngày bắt đầu hợp đồng (ngày vào làm) — từ năm thứ 1.',
  welcome: 'Gửi đúng ngày bắt đầu hợp đồng đầu tiên (ngày vào làm).',
  commend: 'Mặc định cho thiệp tuyên dương do quản lý lập; giờ gửi chọn khi lập thiệp.',
}

const toTime = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? dayjs().hour(h).minute(m).second(0) : null
}

const toForm = (settings) => ({
  show_company: settings.show_company,
  show_logo: settings.show_logo,
  company_label: settings.company_label,
  types: Object.fromEntries(Object.entries(settings.types || {}).map(([k, v]) => [k, {
    ...v, send_time: toTime(v.send_time),
  }])),
})

/** Cài đặt thiệp chúc mừng: tên + logo công ty, từng loại thiệp (bật / tắt, giờ gửi, mẫu, lời chúc mặc định). */
export default function GreetingSettingsPanel({ settings, canEdit, onSaved }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState(null)
  const lastUrl = useRef(null)

  useEffect(() => { form.setFieldsValue(toForm(settings)) }, [settings, form])
  useEffect(() => () => { if (lastUrl.current) URL.revokeObjectURL(lastUrl.current) }, [])

  const save = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const types = Object.fromEntries(Object.entries(values.types || {}).map(([k, v]) => [k, {
        ...v, send_time: v.send_time ? v.send_time.format('HH:mm') : settings.types[k].send_time,
      }]))
      const next = await greetingApi.saveSettings({ ...values, types })
      message.success('Đã lưu cài đặt thiệp chúc mừng')
      onSaved(next)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được'))
    } finally {
      setSaving(false)
    }
  }

  const showPreview = async (kind) => {
    const v = form.getFieldValue(['types', kind]) || {}
    try {
      const url = await greetingApi.preview({
        kind, template: v.template, eyebrow: v.eyebrow, headline: v.headline, message: v.message,
      })
      if (lastUrl.current) URL.revokeObjectURL(lastUrl.current)
      lastUrl.current = url
      setPreview(url)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa dựng được ảnh xem trước'))
    }
  }

  return (
    <Form form={form} layout="vertical" disabled={!canEdit} className="gr-settings">
      <FormSection title="Thương hiệu trên thiệp">
        <div className="gr-row">
          <Form.Item name="show_company" label="Hiện tên công ty" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="show_logo" label="Hiện logo" valuePropName="checked"
            tooltip="Logo và tên công ty lấy ở Hệ thống → Cài đặt → Liên hệ."><Switch /></Form.Item>
          <Form.Item name="company_label" label="Tên công ty trong lời chúc"
            tooltip={`Thay cho {cong_ty} trong lời chúc. Bỏ trống = «${settings.company_default}».`}>
            <Input maxLength={80} placeholder={settings.company_default} style={{ width: 240 }} />
          </Form.Item>
        </div>
      </FormSection>
      {(settings.kinds || []).map(({ key, label, auto }) => {
        const templates = (settings.templates || []).filter((t) => t.kind === key)
        return (
          <FormSection key={key} title={`${KIND_META[key]?.icon || ''} ${label}`} tooltip={`${KIND_HINT[key]} ${PLACEHOLDER_HELP}`}
            extra={<Button size="small" icon={<EyeOutlined />} disabled={false} onClick={() => showPreview(key)}>Xem trước</Button>}>
            <div className="gr-row">
              {auto ? (
                <Form.Item name={['types', key, 'enabled']} label="Tự động gửi" valuePropName="checked"><Switch /></Form.Item>
              ) : null}
              {auto ? (
                <Form.Item name={['types', key, 'send_time']} label="Giờ gửi" rules={[{ required: true, message: 'Chọn giờ' }]}>
                  <TimePicker format="HH:mm" minuteStep={5} allowClear={false} />
                </Form.Item>
              ) : null}
              <Form.Item name={['types', key, 'template']} label="Mẫu thiệp">
                <Select style={{ width: 220 }} options={[{ value: 'random', label: 'Ngẫu nhiên mỗi lần gửi' }, ...templates.map((t) => ({ value: t.key, label: t.name }))]} />
              </Form.Item>
            </div>
            <div className="gr-row">
              <Form.Item name={['types', key, 'eyebrow']} label="Dòng nhỏ phía trên"><Input maxLength={60} style={{ width: 200 }} /></Form.Item>
              <Form.Item name={['types', key, 'headline']} label="Tiêu đề" className="gr-grow"><Input maxLength={120} /></Form.Item>
            </div>
            <Form.Item name={['types', key, 'message']} label="Lời chúc mặc định">
              <Input.TextArea maxLength={400} autoSize={{ minRows: 2, maxRows: 5 }} />
            </Form.Item>
          </FormSection>
        )
      })}
      {canEdit ? (
        <div className="gr-save"><Button type="primary" loading={saving} onClick={save} disabled={false}>Lưu cài đặt</Button></div>
      ) : null}
      <Modal open={!!preview} onCancel={() => setPreview(null)} footer={null} title="Xem trước thiệp" width={460}>
        {preview ? <img src={preview} alt="Xem trước thiệp" className="gr-preview-img" /> : null}
      </Modal>
    </Form>
  )
}
