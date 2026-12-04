import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Button, DatePicker, Drawer, Form, Input, InputNumber, Segmented, Select, Spin, Switch, TimePicker, message,
} from 'antd'
import { EyeOutlined, SendOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { FormDrawerFooter, FormSection } from '../../../components/ui'
import useIsMobile from '../../../hooks/useIsMobile'
import { getApiErrorMessage } from '../../../utils/api'
import { eventApi } from '../eventApi'
import { greetingApi } from './greetingApi'
import { KIND_META, KIND_ORDER, PLACEHOLDER_HELP, REPEAT_DEFAULT, combineSendAt, fmtDay } from './greetingModel'
import TemplatePicker from './TemplatePicker'
import WishField from './WishField'

const AUTO_DATE_KINDS = ['birthday', 'anniversary', 'welcome']

/**
 * «Tạo thiệp» (4 loại) hoặc sửa một thiệp chưa gửi.
 * - mode 'create': chọn loại, nhân viên, ngày dịp, giờ gửi / gửi ngay, lặp hằng năm, mẫu, lời chúc.
 * - mode 'edit': item = dòng của lịch sắp gửi / thiệp đã tạo. Thiệp tự động chỉ sửa giờ gửi + nội dung;
 *   thiệp lập tay sửa được cả ngày dịp, số năm, lặp hằng năm.
 * Ô nội dung trống = dùng mặc định của loại thiệp ở Cài đặt.
 */
export default function CardDrawer({ open, mode, item, initialKind, settings, onClose, onSaved }) {
  const [form] = Form.useForm()
  const isMobile = useIsMobile()
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [staff, setStaff] = useState([])
  const [dateNote, setDateNote] = useState('')
  const [preview, setPreview] = useState(null)
  const [previewing, setPreviewing] = useState(false)
  const lastUrl = useRef(null)
  const creating = mode === 'create'
  const manual = creating || (item && !item.auto)

  const watchedKind = Form.useWatch('kind', form)
  const kind = creating ? (watchedKind || initialKind || 'birthday') : item?.kind
  const meta = KIND_META[kind] || KIND_META.birthday
  const cfg = settings?.types?.[kind] || {}
  const templates = useMemo(() => (settings?.templates || []).filter((t) => t.kind === kind), [settings, kind])
  const sendNow = Form.useWatch('send_now', form)
  const personId = Form.useWatch('person_id', form)

  useEffect(() => {
    if (!open) return
    form.resetFields()
    setPreview(null)
    setDateNote('')
    if (creating) {
      const k = initialKind || 'birthday'
      form.setFieldsValue({
        kind: k, template: 'random', send_now: false, repeat_yearly: REPEAT_DEFAULT[k],
        occasion_date: k === 'commend' ? dayjs() : null,
      })
      eventApi.staffOptions().then(setStaff).catch(() => setStaff([]))
    } else if (item) {
      form.setFieldsValue({
        template: item.template || 'random',
        eyebrow: item.eyebrow || '',
        headline: item.headline || '',
        message: item.message || '',
        occasion_date: item.occasion_date ? dayjs(item.occasion_date) : null,
        send_time: item.custom_time && item.send_at ? dayjs(item.send_at) : null,
        years: item.years || null,
        repeat_yearly: !!item.repeat_yearly,
      })
    }
  }, [open, creating, item, initialKind, form])

  useEffect(() => () => { if (lastUrl.current) URL.revokeObjectURL(lastUrl.current) }, [])

  // Chọn nhân viên / đổi loại → điền sẵn ngày sinh nhật, ngày kỷ niệm, ngày vào làm (khi được xem hồ sơ riêng tư).
  useEffect(() => {
    if (!open || !creating || !personId || !AUTO_DATE_KINDS.includes(kind)) { setDateNote(''); return undefined }
    let alive = true
    greetingApi.personDates(personId).then((d) => {
      if (!alive) return
      if (!d.allowed) { setDateNote('Bạn không xem được ngày sinh / ngày vào làm của nhân viên — chọn ngày thủ công.'); return }
      const day = d[kind]
      if (day) {
        form.setFieldsValue({ occasion_date: dayjs(day), ...(kind === 'anniversary' ? { years: d.years } : {}) })
        setDateNote('')
      } else {
        form.setFieldValue('occasion_date', null)
        setDateNote(kind === 'birthday' ? 'Hồ sơ chưa có ngày sinh — chọn ngày thủ công.' : 'Hồ sơ chưa có ngày bắt đầu hợp đồng — chọn ngày thủ công.')
      }
    }).catch(() => {})
    return () => { alive = false }
  }, [open, creating, personId, kind, form])

  const onKindChange = (k) => {
    form.setFieldsValue({
      template: 'random', repeat_yearly: REPEAT_DEFAULT[k], years: null,
      occasion_date: k === 'commend' ? dayjs() : form.getFieldValue('occasion_date'),
    })
  }

  const content = (values) => ({
    template: values.template || 'random',
    eyebrow: values.eyebrow || '',
    headline: values.headline || '',
    message: values.message || '',
  })

  const payload = (values) => {
    const day = values.occasion_date || (item?.occasion_date ? dayjs(item.occasion_date) : null)
    const out = { ...content(values), send_at: values.send_now ? null : combineSendAt(day, values.send_time) }
    if (creating) {
      Object.assign(out, {
        kind, person_id: values.person_id, occasion_date: day?.format('YYYY-MM-DD'),
        send_now: !!values.send_now, repeat_yearly: meta.repeat ? !!values.repeat_yearly : false,
      })
      if (kind === 'anniversary') out.years = values.years || null
    } else if (manual) {
      Object.assign(out, { occasion_date: day?.format('YYYY-MM-DD'), repeat_yearly: meta.repeat ? !!values.repeat_yearly : false })
      if (kind === 'anniversary') out.years = values.years || null
    } else {
      Object.assign(out, { kind: item.kind, person_id: item.person_id, occasion_date: item.occasion_date })
    }
    return out
  }

  const previewBody = () => {
    const values = form.getFieldsValue(true)
    const day = values.occasion_date || (item?.occasion_date ? dayjs(item.occasion_date) : null)
    return {
      ...content(values), kind,
      person_id: creating ? values.person_id : item?.person_id,
      occasion_date: day ? day.format('YYYY-MM-DD') : undefined,
      years: values.years || item?.years || undefined,
    }
  }

  const showPreview = async () => {
    setPreviewing(true)
    try {
      const url = await greetingApi.preview(previewBody())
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
      await greetingApi.test(previewBody())
      message.success('Đã gửi thử cho bạn qua bot')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa gửi thử được'))
    } finally {
      setTesting(false)
    }
  }

  const submit = async () => {
    await form.validateFields()
    const values = form.getFieldsValue(true)
    setSaving(true)
    try {
      const data = payload(values)
      if (creating) {
        await greetingApi.createCard(data)
        message.success(values.send_now ? 'Đã tạo thiệp, đang gửi' : 'Đã tạo thiệp, sẽ gửi đúng lịch')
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

  const title = creating
    ? meta.create
    : `${meta.icon} ${meta.label} · ${item?.person_name || ''} · ${fmtDay(item?.occasion_date)}`
  const timeHint = `Bỏ trống = theo giờ gửi của loại thiệp (${cfg.send_time || '—'}).`

  return (
    <Drawer
      open={open} onClose={onClose} title={title} width={isMobile ? '100%' : 860} destroyOnHidden
      footer={(
        <FormDrawerFooter summary="Gửi riêng cho chính nhân viên qua bot (Telegram / Zalo).">
          <Button icon={<SendOutlined />} loading={testing} onClick={sendTest}>Gửi thử cho tôi</Button>
          <Button type="primary" loading={saving} onClick={submit}>{creating ? 'Tạo thiệp' : 'Lưu'}</Button>
        </FormDrawerFooter>
      )}
    >
      <div className="gr-editor">
        <Form form={form} layout="vertical" className="gr-editor-form">
          {creating ? (
            <Form.Item name="kind" label="Loại thiệp" tooltip={meta.hint}>
              <Segmented block={!isMobile} onChange={onKindChange} className="gr-kind-seg"
                options={KIND_ORDER.map((k) => ({ value: k, label: `${KIND_META[k].icon} ${KIND_META[k].label}` }))} />
            </Form.Item>
          ) : null}
          <FormSection title="Người nhận & thời gian">
            {creating ? (
              <Form.Item name="person_id" label="Nhân viên" rules={[{ required: true, message: 'Chọn nhân viên' }]}>
                <Select showSearch optionFilterProp="label" placeholder="Chọn nhân viên"
                  options={staff.map((s) => ({ value: s.id, label: s.department ? `${s.name} · ${s.department}` : s.name }))} />
              </Form.Item>
            ) : null}
            {dateNote ? <Alert type="info" showIcon className="gr-gap-b" message={dateNote} /> : null}
            <div className="gr-row">
              {manual ? (
                <Form.Item name="occasion_date" label={meta.date} rules={[{ required: true, message: `Chọn ${meta.date.toLowerCase()}` }]}>
                  <DatePicker format="DD/MM/YYYY" allowClear={false} style={{ width: 170 }} />
                </Form.Item>
              ) : null}
              {kind === 'anniversary' && manual ? (
                <Form.Item name="years" label="Số năm làm việc" rules={[{ required: true, message: 'Nhập số năm' }]}
                  tooltip="Hiện trên thiệp và trong lời chúc ({so_nam}).">
                  <InputNumber min={1} max={80} addonAfter="năm" style={{ width: 140 }} />
                </Form.Item>
              ) : null}
              {creating ? (
                <Form.Item name="send_now" label="Gửi ngay khi tạo" valuePropName="checked">
                  <Switch />
                </Form.Item>
              ) : null}
              {!sendNow ? (
                <Form.Item name="send_time" label="Giờ gửi" tooltip={timeHint}>
                  <TimePicker format="HH:mm" minuteStep={5} placeholder={cfg.send_time || 'Giờ gửi'} style={{ width: 130 }} />
                </Form.Item>
              ) : null}
            </div>
            {meta.repeat && manual ? (
              <Form.Item name="repeat_yearly" label="Tự gửi lại hằng năm" valuePropName="checked" tooltip={meta.repeatHint}>
                <Switch />
              </Form.Item>
            ) : null}
          </FormSection>
          <FormSection title="Mẫu thiệp">
            <Form.Item name="template" noStyle>
              <TemplatePicker kind={kind} templates={templates} />
            </Form.Item>
          </FormSection>
          <FormSection title="Nội dung thiệp" tooltip={PLACEHOLDER_HELP}>
            <Form.Item name="eyebrow" label="Dòng nhỏ phía trên">
              <Input maxLength={60} placeholder={cfg.eyebrow || ''} />
            </Form.Item>
            <Form.Item name="headline" label={meta.headline}
              rules={kind === 'commend' ? [{ required: true, message: 'Nhập nội dung tuyên dương' }] : []}>
              <Input maxLength={120} placeholder={cfg.headline || (kind === 'commend' ? 'vd. Hoàn thành xuất sắc dự án BAT' : '')} />
            </Form.Item>
            <WishField form={form} settings={settings} kind={kind} placeholder={cfg.message || ''} />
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
