import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, Drawer, Form, Input, Select, Spin, Switch, message } from 'antd'
import { EyeOutlined, SendOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { DateTimeField, FormDrawerFooter, FormSection } from '../../../components/ui'
import useIsMobile from '../../../hooks/useIsMobile'
import { getApiErrorMessage } from '../../../utils/api'
import { eventApi } from '../eventApi'
import { greetingApi } from './greetingApi'
import { KIND_META, PLACEHOLDER_HELP, fmtDay } from './greetingModel'

/**
 * Sửa một thiệp sắp gửi (thiệp tự động hoặc thiệp tuyên dương đã lập) hoặc lập thiệp tuyên dương mới.
 * item = dòng của lịch sắp gửi; mode = 'edit' | 'commend'. Ô trống = dùng lời chúc mặc định của loại thiệp.
 */
export default function CardDrawer({ open, mode, item, settings, onClose, onSaved }) {
  const [form] = Form.useForm()
  const isMobile = useIsMobile()
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [staff, setStaff] = useState([])
  const [preview, setPreview] = useState(null)
  const [previewing, setPreviewing] = useState(false)
  const lastUrl = useRef(null)
  const kind = mode === 'commend' ? 'commend' : item?.kind
  const cfg = settings?.types?.[kind] || {}
  const templates = useMemo(
    () => (settings?.templates || []).filter((t) => t.kind === kind),
    [settings, kind],
  )

  useEffect(() => {
    if (!open) return
    form.resetFields()
    setPreview(null)
    if (mode === 'commend') {
      form.setFieldsValue({ template: 'random', send_now: true, send_at: dayjs().add(1, 'hour').startOf('hour') })
      eventApi.staffOptions().then(setStaff).catch(() => setStaff([]))
    } else if (item) {
      form.setFieldsValue({
        template: item.template || 'random',
        eyebrow: item.eyebrow || '',
        headline: item.headline || '',
        message: item.message || '',
        send_at: item.custom_time && item.send_at ? dayjs(item.send_at) : null,
      })
    }
  }, [open, mode, item, form])

  useEffect(() => () => { if (lastUrl.current) URL.revokeObjectURL(lastUrl.current) }, [])

  const payload = (values) => {
    const out = {
      template: values.template,
      eyebrow: values.eyebrow || '',
      headline: values.headline || '',
      message: values.message || '',
    }
    if (mode === 'commend') {
      out.person_id = values.person_id
      out.send_at = values.send_now ? null : values.send_at?.toISOString()
    } else {
      out.kind = item.kind
      out.person_id = item.person_id
      out.occasion_date = item.occasion_date
      out.send_at = values.send_at ? values.send_at.toISOString() : null
    }
    return out
  }

  const showPreview = async () => {
    const values = form.getFieldsValue(true)
    setPreviewing(true)
    try {
      const url = await greetingApi.preview({ ...payload(values), kind, years: item?.years })
      if (lastUrl.current) URL.revokeObjectURL(lastUrl.current)
      lastUrl.current = url
      setPreview(url)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa dựng được ảnh xem trước'))
    } finally {
      setPreviewing(false)
    }
  }

  const sendTest = async () => {
    setTesting(true)
    try {
      await greetingApi.test({ ...payload(form.getFieldsValue(true)), kind, years: item?.years })
      message.success('Đã gửi thử cho bạn qua bot')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa gửi thử được'))
    } finally {
      setTesting(false)
    }
  }

  const submit = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const data = payload(values)
      if (mode === 'commend') {
        await greetingApi.createCommend({ ...data, send_now: values.send_now })
        message.success(values.send_now ? 'Đã lập thiệp, đang gửi' : 'Đã lập thiệp, sẽ gửi đúng giờ hẹn')
      } else if (item.id && !item.auto) {
        await greetingApi.updateCard(item.id, data)
        message.success('Đã lưu thiệp')
      } else {
        await greetingApi.override(data)
        message.success('Đã lưu thiệp')
      }
      onSaved()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được'))
    } finally {
      setSaving(false)
    }
  }

  const sendNow = Form.useWatch('send_now', form)
  const title = mode === 'commend'
    ? 'Lập thiệp tuyên dương'
    : `${KIND_META[kind]?.icon || ''} ${item?.person_name || ''} · ${fmtDay(item?.occasion_date)}`

  return (
    <Drawer
      open={open} onClose={onClose} title={title} width={isMobile ? '100%' : 760} destroyOnHidden
      footer={(
        <FormDrawerFooter
          summary={mode === 'commend' ? 'Gửi riêng cho người được tuyên dương qua bot (Telegram / Zalo).' : 'Ô trống = dùng lời chúc mặc định ở Cài đặt.'}
        >
          <Button icon={<SendOutlined />} loading={testing} onClick={sendTest}>Gửi thử cho tôi</Button>
          <Button type="primary" loading={saving} onClick={submit}>{mode === 'commend' ? 'Lập thiệp' : 'Lưu'}</Button>
        </FormDrawerFooter>
      )}
    >
      <div className="gr-editor">
        <Form form={form} layout="vertical" className="gr-editor-form">
          {mode === 'commend' ? (
            <FormSection title="Người nhận & thời gian">
              <Form.Item name="person_id" label="Nhân viên" rules={[{ required: true, message: 'Chọn nhân viên' }]}>
                <Select showSearch optionFilterProp="label" placeholder="Chọn nhân viên"
                  options={staff.map((s) => ({ value: s.id, label: s.department ? `${s.name} · ${s.department}` : s.name }))} />
              </Form.Item>
              <Form.Item name="send_now" label="Gửi ngay" valuePropName="checked">
                <Switch />
              </Form.Item>
              {!sendNow ? (
                <Form.Item name="send_at" label="Hẹn giờ gửi" rules={[{ required: true, message: 'Chọn giờ gửi' }]}>
                  <DateTimeField showTime={{ format: 'HH:mm', minuteStep: 5 }} format="HH:mm DD/MM/YYYY" style={{ width: '100%' }} />
                </Form.Item>
              ) : null}
            </FormSection>
          ) : (
            <FormSection title="Thời gian gửi">
              <Form.Item name="send_at" label="Giờ gửi riêng cho thiệp này"
                tooltip={`Bỏ trống = theo giờ gửi của loại thiệp (${cfg.send_time || '—'}). Thiệp tự động chỉ gửi trong đúng ngày dịp.`}>
                <DateTimeField showTime={{ format: 'HH:mm', minuteStep: 5 }} format="HH:mm DD/MM/YYYY" style={{ width: '100%' }} />
              </Form.Item>
            </FormSection>
          )}
          <FormSection title="Nội dung thiệp" tooltip={PLACEHOLDER_HELP}>
            <Form.Item name="template" label="Mẫu thiệp">
              <Select options={[{ value: 'random', label: 'Ngẫu nhiên mỗi lần gửi' }, ...templates.map((t) => ({ value: t.key, label: t.name }))]} />
            </Form.Item>
            <Form.Item name="eyebrow" label="Dòng nhỏ phía trên">
              <Input maxLength={60} placeholder={cfg.eyebrow || ''} />
            </Form.Item>
            <Form.Item name="headline" label={mode === 'commend' ? 'Nội dung tuyên dương' : 'Tiêu đề'}
              rules={mode === 'commend' ? [{ required: true, message: 'Nhập nội dung tuyên dương' }] : []}>
              <Input maxLength={120} placeholder={cfg.headline || (mode === 'commend' ? 'vd. Hoàn thành xuất sắc dự án BAT' : '')} />
            </Form.Item>
            <Form.Item name="message" label="Lời chúc">
              <Input.TextArea maxLength={400} autoSize={{ minRows: 3, maxRows: 6 }} placeholder={cfg.message || ''} />
            </Form.Item>
          </FormSection>
        </Form>
        <div className="gr-preview">
          <Button icon={<EyeOutlined />} onClick={showPreview} loading={previewing} block>Xem trước thiệp</Button>
          {previewing && !preview ? <Spin className="gr-preview-spin" /> : null}
          {preview ? <img src={preview} alt="Xem trước thiệp" className="gr-preview-img" /> : (
            <Alert type="info" showIcon message="Bấm «Xem trước thiệp» để xem ảnh sẽ gửi." />
          )}
        </div>
      </div>
    </Drawer>
  )
}
