import { useEffect, useRef, useState } from 'react'
import { Button, Collapse, Form, Input, Modal, Segmented, Switch, TimePicker, message } from 'antd'
import { DeleteOutlined, EyeOutlined, PlusOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { FormSection } from '../../../components/ui'
import { getApiErrorMessage } from '../../../utils/api'
import { greetingApi } from './greetingApi'
import { KIND_META, KIND_ORDER, PLACEHOLDER_HELP } from './greetingModel'
import TemplatePicker from './TemplatePicker'

const toTime = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map(Number)
  return Number.isFinite(h) && Number.isFinite(m) ? dayjs().hour(h).minute(m).second(0) : null
}

const toForm = (settings) => ({
  show_company: settings.show_company,
  show_logo: settings.show_logo,
  company_label: settings.company_label,
  types: Object.fromEntries(Object.entries(settings.types || {}).map(([k, v]) => [k, {
    ...v, send_time: toTime(v.send_time), wishes: v.wishes || [],
  }])),
})

/**
 * Cài đặt thiệp chúc mừng: tên + logo công ty (chung) và từng loại thiệp — chọn loại thì chỉ hiện cài đặt của loại đó
 * (bật / tắt, giờ gửi, mẫu mặc định, lời chúc mặc định, ngân hàng lời chúc riêng). Một nút Lưu cho mọi loại.
 */
export default function GreetingSettingsPanel({ settings, canEdit, onSaved, kind, onKind }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState(null)
  const lastUrl = useRef(null)
  const meta = KIND_META[kind] || KIND_META.birthday
  const auto = (settings.kinds || []).find((k) => k.key === kind)?.auto
  const templates = (settings.templates || []).filter((t) => t.kind === kind)
  const bank = settings.wish_bank?.[kind] || []

  useEffect(() => { form.setFieldsValue(toForm(settings)) }, [settings, form])
  useEffect(() => () => { if (lastUrl.current) URL.revokeObjectURL(lastUrl.current) }, [])

  const save = async () => {
    await form.validateFields()
    const values = form.getFieldsValue(true)
    setSaving(true)
    try {
      const types = Object.fromEntries(Object.entries(values.types || {}).map(([k, v]) => [k, {
        ...v,
        send_time: v.send_time ? v.send_time.format('HH:mm') : settings.types[k].send_time,
        wishes: (v.wishes || []).map((t) => (t || '').trim()).filter(Boolean),
      }]))
      const brandChanged = values.show_company !== settings.show_company || values.show_logo !== settings.show_logo
        || (values.company_label || '') !== (settings.company_label || '')
      const next = await greetingApi.saveSettings({ ...values, types })
      if (brandChanged) greetingApi.clearThumbs()
      message.success('Đã lưu cài đặt thiệp chúc mừng')
      onSaved(next)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được'))
    } finally {
      setSaving(false)
    }
  }

  const showPreview = async () => {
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
      <FormSection title="Thương hiệu trên thiệp" tooltip="Áp cho mọi loại thiệp.">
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

      <div className="gr-kind-filter">
        <Segmented value={kind} onChange={onKind} disabled={false}
          options={KIND_ORDER.map((k) => ({ value: k, label: `${KIND_META[k].icon} ${KIND_META[k].label}` }))} />
      </div>

      <FormSection key={kind} title={`${meta.icon} ${meta.label}`} tooltip={`${meta.hint} ${PLACEHOLDER_HELP}`}
        extra={<Button size="small" icon={<EyeOutlined />} disabled={false} onClick={showPreview}>Xem trước</Button>}>
        <div className="gr-row">
          {auto ? (
            <Form.Item name={['types', kind, 'enabled']} label="Tự động gửi" valuePropName="checked"
              tooltip="Bật = tự gửi cho mọi nhân viên đúng dịp theo hồ sơ. Thiệp tạo bằng nút «Tạo thiệp» luôn gửi, kể cả khi tắt.">
              <Switch />
            </Form.Item>
          ) : null}
          <Form.Item name={['types', kind, 'send_time']} label="Giờ gửi mặc định" rules={[{ required: true, message: 'Chọn giờ' }]}
            tooltip="Dùng khi thiệp không đặt giờ gửi riêng.">
            <TimePicker format="HH:mm" minuteStep={5} allowClear={false} />
          </Form.Item>
        </div>
        <Form.Item label="Mẫu thiệp mặc định" tooltip="«Ngẫu nhiên» = mỗi lần gửi bốc một mẫu của loại này.">
          <Form.Item name={['types', kind, 'template']} noStyle>
            <TemplatePicker kind={kind} templates={templates} disabled={!canEdit} />
          </Form.Item>
        </Form.Item>
        <div className="gr-row">
          <Form.Item name={['types', kind, 'eyebrow']} label="Dòng nhỏ phía trên"><Input maxLength={60} style={{ width: 200 }} /></Form.Item>
          <Form.Item name={['types', kind, 'headline']} label="Tiêu đề mặc định" className="gr-grow">
            <Input maxLength={120} />
          </Form.Item>
        </div>
        <Form.Item name={['types', kind, 'message']} label="Lời chúc mặc định">
          <Input.TextArea maxLength={400} autoSize={{ minRows: 2, maxRows: 5 }} />
        </Form.Item>
      </FormSection>

      <FormSection key={`${kind}-wishes`} title="Ngân hàng lời chúc"
        tooltip="Lời chúc để chọn nhanh khi tạo / sửa thiệp loại này. Lời chúc của công ty hiện trước gợi ý có sẵn.">
        <Form.List name={['types', kind, 'wishes']}>
          {(fields, { add, remove }) => (
            <div className="gr-wishes">
              {fields.map((field) => (
                <div key={field.key} className="gr-wish-row">
                  <Form.Item name={field.name} noStyle>
                    <Input.TextArea maxLength={400} autoSize={{ minRows: 1, maxRows: 4 }} placeholder="Lời chúc của công ty" />
                  </Form.Item>
                  <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(field.name)} aria-label="Xóa lời chúc" />
                </div>
              ))}
              {fields.length < 20 ? (
                <Button icon={<PlusOutlined />} onClick={() => add('')} className="gr-wish-add">Thêm lời chúc</Button>
              ) : null}
            </div>
          )}
        </Form.List>
        {bank.length ? (
          <Collapse ghost size="small" className="gr-wish-bank" items={[{
            key: 'bank',
            label: `Gợi ý có sẵn (${bank.length})`,
            children: (
              <ul>
                {bank.map((t) => (
                  <li key={t}>
                    <span>{t}</span>
                    {canEdit ? (
                      <Button size="small" type="link" onClick={() => form.setFieldValue(['types', kind, 'message'], t)}>
                        Dùng làm lời chúc mặc định
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ),
          }]} />
        ) : null}
      </FormSection>

      {canEdit ? (
        <div className="gr-save"><Button type="primary" loading={saving} onClick={save} disabled={false}>Lưu cài đặt</Button></div>
      ) : null}
      <Modal open={!!preview} onCancel={() => setPreview(null)} footer={null} title="Xem trước thiệp" width={460}>
        {preview ? <img src={preview} alt="Xem trước thiệp" className="gr-preview-img" /> : null}
      </Modal>
    </Form>
  )
}
