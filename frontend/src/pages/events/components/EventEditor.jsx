import { useEffect, useMemo, useState } from 'react'
import { Button, Col, Form, Input, InputNumber, Row, Select, Switch, message } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { DateTimeField, FormSection } from '../../../components/ui'
import useModulePermission from '../../../hooks/useModulePermission'
import { getApiErrorMessage } from '../../../utils/api'
import { LAYOUTS, paletteOf } from '../../../../invite/src/palettes.js'
import { EFFECT_OPTIONS, LAYOUT_BLOCKS, SHOW_OPTIONS, fromFormValues, toFormValues } from '../eventModel'
import { eventApi } from '../eventApi'
import { LayoutPicker } from './LayoutPicker'

const DT = { showTime: { format: 'HH:mm', minuteStep: 5 }, format: 'HH:mm DD/MM/YYYY', style: { width: '100%' } }

function TimeRows({ name, addLabel = 'Thêm dòng', disabled }) {
  return (
    <Form.List name={name}>
      {(fields, { add, remove }) => (
        <div className="ev-rows">
          {fields.map(({ key, name: idx }) => (
            <div className="ev-row" key={key}>
              <Form.Item name={[idx, 'time']} noStyle><Input placeholder="17:30" maxLength={10} className="ev-row-time" disabled={disabled} /></Form.Item>
              <Form.Item name={[idx, 'title']} noStyle><Input placeholder="Nội dung" maxLength={150} disabled={disabled} /></Form.Item>
              <Form.Item name={[idx, 'note']} noStyle><Input placeholder="Ghi chú (không bắt buộc)" maxLength={200} disabled={disabled} /></Form.Item>
              <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(idx)} aria-label="Xóa dòng" disabled={disabled} />
            </div>
          ))}
          {!disabled ? <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ time: '', title: '', note: '' })}>{addLabel}</Button> : null}
        </div>
      )}
    </Form.List>
  )
}

function ContentPart({ layout, disabled }) {
  const blocks = LAYOUT_BLOCKS[layout] || []
  const has = (b) => blocks.includes(b)
  return (
    <>
      <FormSection title="Phần đầu thiệp" description="Chữ lớn trên thiệp. Lời chào theo tên khách tự thêm.">
        <Row gutter={12}>
          <Col xs={24} md={12}><Form.Item name={['content', 'eyebrow']} label="Dòng nhỏ phía trên"><Input maxLength={80} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={12}>
            <Form.Item name={['content', 'headline']} label={layout === 'led' ? 'Chữ trên bảng LED' : layout === 'iot' ? 'Chữ sau «N năm»' : 'Tiêu đề lớn'}
              extra={layout === 'led' ? 'Nên ngắn (≤ 12 ký tự) để chữ LED to, rõ.' : null}>
              <Input maxLength={40} disabled={disabled} />
            </Form.Item>
          </Col>
          {has('marquee') ? <Col xs={24}><Form.Item name={['content', 'marquee']} label="Dòng chữ chạy" extra="Tên khách tự thêm vào cuối dòng chữ chạy."><Input maxLength={200} disabled={disabled} /></Form.Item></Col> : null}
          {has('tagline') ? <Col xs={24}><Form.Item name={['content', 'tagline']} label="Câu phụ"><Input maxLength={200} disabled={disabled} /></Form.Item></Col> : null}
          {has('years') ? <Col xs={12} md={8}><Form.Item name={['content', 'years']} label="Số năm thành lập"><InputNumber min={1} max={200} style={{ width: '100%' }} disabled={disabled} /></Form.Item></Col> : null}
          {has('team') ? <Col xs={12} md={8}><Form.Item name={['content', 'team_label']} label="Tên đội (trên thẻ)"><Input maxLength={60} disabled={disabled} /></Form.Item></Col> : null}
          <Col xs={12} md={8}><Form.Item name={['content', 'seat_label']} label="Nhãn số bàn" extra="VD: Bàn số · Xe · phòng"><Input maxLength={40} disabled={disabled} /></Form.Item></Col>
        </Row>
        <Form.Item name={['content', 'intro']} label="Lời mời">
          <Input.TextArea rows={4} maxLength={1500} showCount disabled={disabled} />
        </Form.Item>
      </FormSection>

      <FormSection title="Thông tin sự kiện">
        <Row gutter={12}>
          <Col xs={24} md={12}><Form.Item name="start_at" label="Đón khách / bắt đầu"><DateTimeField {...DT} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="end_at" label="Kết thúc"><DateTimeField {...DT} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="venue" label="Địa điểm"><Input maxLength={200} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={12}><Form.Item name="address" label="Địa chỉ"><Input maxLength={300} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={12}>
            <Form.Item name="map_url" label="Link Google Maps (không bắt buộc)" extra="Trống = tìm theo địa điểm + địa chỉ."
              rules={[{ pattern: /^$|^https?:\/\//i, message: 'Link phải bắt đầu bằng http:// hoặc https://' }]}>
              <Input maxLength={500} disabled={disabled} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}><Form.Item name="dress_code" label="Trang phục"><Input maxLength={200} disabled={disabled} /></Form.Item></Col>
          <Col xs={24}><Form.Item name={['content', 'contact']} label="Liên hệ ban tổ chức"><Input maxLength={200} placeholder="VD: Chị Hà · 0909 000 000" disabled={disabled} /></Form.Item></Col>
        </Row>
      </FormSection>

      <FormSection title="Chương trình" description="Từng dòng theo giờ. Bỏ trống nội dung = dòng bị bỏ khi lưu.">
        <TimeRows name={['content', 'program']} disabled={disabled} />
      </FormSection>

      {has('itinerary') ? (
        <FormSection title="Hành trình nhiều ngày">
          <Form.List name={['content', 'itinerary']}>
            {(days, { add, remove }) => (
              <div className="ev-days">
                {days.map(({ key, name: d }) => (
                  <div className="ev-day" key={key}>
                    <div className="ev-day-head">
                      <Form.Item name={[d, 'day']} noStyle><Input placeholder="Ngày 1 · 13.03" maxLength={60} disabled={disabled} /></Form.Item>
                      <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(d)} disabled={disabled}>Xóa ngày</Button>
                    </div>
                    <TimeRows name={[d, 'items']} disabled={disabled} />
                  </div>
                ))}
                {!disabled ? <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ day: '', items: [] })}>Thêm ngày</Button> : null}
              </div>
            )}
          </Form.List>
        </FormSection>
      ) : null}

      {has('checklist') ? (
        <FormSection title="Đồ cần mang" description="Gõ từng mục rồi Enter.">
          <Form.Item name={['content', 'checklist']} noStyle>
            <Select mode="tags" style={{ width: '100%' }} tokenSeparators={[';']} open={false} disabled={disabled} placeholder="CCCD, đồ bơi…" />
          </Form.Item>
        </FormSection>
      ) : null}

      {has('milestones') ? (
        <FormSection title="Các mốc năm">
          <Form.List name={['content', 'milestones']}>
            {(fields, { add, remove }) => (
              <div className="ev-rows">
                {fields.map(({ key, name: idx }) => (
                  <div className="ev-row" key={key}>
                    <Form.Item name={[idx, 'year']} noStyle><Input placeholder="2016" maxLength={10} className="ev-row-time" disabled={disabled} /></Form.Item>
                    <Form.Item name={[idx, 'title']} noStyle><Input placeholder="Sự kiện" maxLength={120} disabled={disabled} /></Form.Item>
                    <Form.Item name={[idx, 'note']} noStyle><Input placeholder="Mô tả ngắn" maxLength={200} disabled={disabled} /></Form.Item>
                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(idx)} disabled={disabled} aria-label="Xóa mốc" />
                  </div>
                ))}
                {!disabled ? <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ year: '', title: '', note: '' })}>Thêm mốc</Button> : null}
              </div>
            )}
          </Form.List>
        </FormSection>
      ) : null}

      {has('stats') ? (
        <FormSection title="Nhìn lại một năm" description="Số liệu nổi bật. Ô số trống = không hiện dòng đó.">
          <Form.List name={['content', 'stats']}>
            {(fields, { add, remove }) => (
              <div className="ev-rows">
                {fields.map(({ key, name: idx }) => (
                  <div className="ev-row ev-row-stat" key={key}>
                    <Form.Item name={[idx, 'value']} noStyle><Input placeholder="1.248" maxLength={20} className="ev-row-time" disabled={disabled} /></Form.Item>
                    <Form.Item name={[idx, 'label']} noStyle><Input placeholder="lượt bảo trì hệ thống" maxLength={80} disabled={disabled} /></Form.Item>
                    <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(idx)} disabled={disabled} aria-label="Xóa số liệu" />
                  </div>
                ))}
                {!disabled && fields.length < 8 ? <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ value: '', label: '' })}>Thêm số liệu</Button> : null}
              </div>
            )}
          </Form.List>
        </FormSection>
      ) : null}

      <FormSection title="Xác nhận tham dự (RSVP)" description="Câu hỏi khách trả lời khi bấm «Tôi sẽ tham dự».">
        <Row gutter={12}>
          <Col xs={24} md={8}><Form.Item name={['content', 'rsvp', 'enabled']} label="Cho khách xác nhận" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="rsvp_deadline" label="Hạn xác nhận"><DateTimeField {...DT} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name={['content', 'rsvp', 'plus']} label="Số người đi cùng tối đa" extra="0 = không hỏi"><InputNumber min={0} max={5} style={{ width: '100%' }} disabled={disabled} /></Form.Item></Col>
          <Col xs={8}><Form.Item name={['content', 'rsvp', 'food']} label="Hỏi ăn chay" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={8}><Form.Item name={['content', 'rsvp', 'size']} label="Hỏi size áo" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={8}><Form.Item name={['content', 'rsvp', 'pickup']} label="Hỏi điểm đón" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={24}>
            <Form.Item name={['content', 'rsvp', 'pickup_options']} label="Các điểm đón" extra="Gõ từng điểm rồi Enter (tối đa 8).">
              <Select mode="tags" open={false} style={{ width: '100%' }} disabled={disabled} />
            </Form.Item>
          </Col>
        </Row>
      </FormSection>

      <FormSection title="Trước ngày mở & trang cảm ơn">
        <Form.Item name={['content', 'upcoming_message']} label="Lời nhắn khi chưa tới ngày mở"><Input maxLength={300} disabled={disabled} /></Form.Item>
        <Form.Item name={['content', 'thanks_title']} label="Tiêu đề trang cảm ơn"><Input maxLength={120} disabled={disabled} /></Form.Item>
        <Form.Item name={['content', 'thanks_message']} label="Lời cảm ơn"><Input.TextArea rows={3} maxLength={1500} showCount disabled={disabled} /></Form.Item>
      </FormSection>
    </>
  )
}

function SettingsPart({ form, layout, disabled, markDirty, onPreview }) {
  const palette = Form.useWatch('palette', form)
  const palettes = LAYOUTS[layout]?.palettes || {}
  return (
    <>
      <FormSection title="Bật / tắt & thời gian hiệu lực"
        description="Tắt = link ngừng hoạt động ngay. Trước «Mở từ» khách thấy «Thiệp sẽ mở vào…»; sau «Hết hiệu lực» link thành trang cảm ơn.">
        <Row gutter={12}>
          <Col xs={24} md={8}><Form.Item name="is_active" label="Thiệp đang bật" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="valid_from" label="Mở từ" extra="Trống = mở ngay khi bật"><DateTimeField {...DT} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="valid_to" label="Hết hiệu lực" extra="Trống = không tự đóng"><DateTimeField {...DT} disabled={disabled} /></Form.Item></Col>
        </Row>
      </FormSection>
      <FormSection title="Đường dẫn">
        <Form.Item name="slug" label="Link chung" extra="Đổi đường dẫn thì link chung cũ (poster, QR chung đã in) không mở được nữa. Link riêng của khách không đổi."
          rules={[{ required: true, pattern: /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/, message: '3–60 ký tự: a-z, 0-9, dấu gạch ngang' }]}>
          <Input prefix={<span className="ev-prefix">thiepmoi…/</span>} maxLength={60} disabled={disabled} />
        </Form.Item>
        <Form.Item name="title" label="Tên sự kiện" rules={[{ required: true, whitespace: true, message: 'Nhập tên sự kiện' }]}>
          <Input maxLength={200} disabled={disabled} />
        </Form.Item>
      </FormSection>
      <FormSection title="Mẫu thiệp" description="Đổi mẫu không mất nội dung đã nhập; khối không dùng tới sẽ ẩn. «Xem thử» mở thiệp bằng mẫu đó với nội dung đã lưu, chưa đổi gì.">
        <Form.Item name="layout" noStyle><LayoutPicker onPreview={onPreview} disabled={disabled} /></Form.Item>
      </FormSection>
      <FormSection title="Bảng màu & hiệu ứng">
        <Form.Item name="palette" hidden><Input /></Form.Item>
        <div className="ev-field-label">Bảng màu</div>
          <div className="ev-palettes">
            {Object.entries(palettes).map(([key, p]) => (
              <button key={key} type="button" disabled={disabled} className={`ev-pal${palette === key ? ' is-on' : ''}`} onClick={() => { form.setFieldValue('palette', key); markDirty() }}>
                <span className="ev-pal-dot" style={{ background: `conic-gradient(${p.v.accent} 0 50%, ${p.v.bg} 50% 100%)` }} />{p.n}
              </button>
            ))}
          </div>
        <Form.Item name="effects" label="Hiệu ứng" extra="Nhẹ: chỉ hiệu ứng lúc mở thiệp. Tắt: hợp máy yếu, khách lớn tuổi. Máy khách bật «giảm chuyển động» thì luôn tắt.">
          <Select options={EFFECT_OPTIONS} style={{ maxWidth: 200 }} disabled={disabled} />
        </Form.Item>
        <div className="ev-pal-preview" style={{ background: paletteOf(layout, palette).v.bg, color: paletteOf(layout, palette).v.fg, borderColor: paletteOf(layout, palette).v.line }}>
          <span style={{ color: paletteOf(layout, palette).v.accent }}>{LAYOUTS[layout]?.name}</span> · màu chữ, nền, điểm nhấn
        </div>
      </FormSection>
      <FormSection title="Hiển thị trên thiệp">
        <div className="ev-show">
          {SHOW_OPTIONS.map((o) => (
            <Form.Item key={o.key} name={['content', 'show', o.key]} valuePropName="checked" noStyle>
              <ShowSwitch label={o.label} disabled={disabled} />
            </Form.Item>
          ))}
        </div>
      </FormSection>
    </>
  )
}

function ShowSwitch({ checked, onChange, label, disabled }) {
  return (
    <label className="ev-show-item">
      <Switch size="small" checked={checked} onChange={onChange} disabled={disabled} />
      <span>{label}</span>
    </label>
  )
}

export default function EventEditor({ event, part, onSaved }) {
  const [form] = Form.useForm()
  const perm = useModulePermission('events')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const initial = useMemo(() => toFormValues(event), [event])
  const layout = Form.useWatch('layout', form) || event.layout
  const disabled = !perm.canEdit
  const [previewToken, setPreviewToken] = useState(null)
  useEffect(() => {
    if (part !== 'settings') return
    eventApi.previewLink(event.id).then((r) => setPreviewToken(r)).catch(() => setPreviewToken(null))
  }, [part, event.id])
  const previewLayout = (key) => {
    if (!previewToken) { message.info('Đang chuẩn bị link xem thử, thử lại sau giây lát'); return }
    const pal = key === layout ? form.getFieldValue('palette') : ''
    window.open(`${previewToken.url}&layout=${encodeURIComponent(key)}${pal ? `&palette=${encodeURIComponent(pal)}` : ''}`, '_blank', 'noopener')
  }

  useEffect(() => {
    form.setFieldsValue(initial)
    setDirty(false)
  }, [initial, form])

  // Đổi mẫu → chọn bảng màu đầu tiên của mẫu mới nếu bảng màu hiện tại không thuộc mẫu đó
  useEffect(() => {
    const pal = form.getFieldValue('palette')
    const palettes = LAYOUTS[layout]?.palettes || {}
    if (!palettes[pal]) form.setFieldValue('palette', Object.keys(palettes)[0])
  }, [layout, form])

  const save = async () => {
    const values = await form.validateFields()
    const all = { ...initial, ...form.getFieldsValue(true), ...values }
    setSaving(true)
    try {
      const next = await eventApi.update(event.id, fromFormValues(all))
      message.success('Đã lưu thiệp')
      setDirty(false)
      onSaved(next)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Form form={form} layout="vertical" initialValues={initial} onValuesChange={() => setDirty(true)} className="ev-editor">
      {part === 'content' ? <ContentPart layout={layout} disabled={disabled} /> : <SettingsPart form={form} layout={layout} disabled={disabled} markDirty={() => setDirty(true)} onPreview={previewLayout} />}
      {!disabled ? (
        <div className="ev-savebar">
          <span className="ev-hint">{dirty ? 'Có thay đổi chưa lưu' : 'Đã lưu'}</span>
          <Button onClick={() => { form.setFieldsValue(initial); setDirty(false) }} disabled={!dirty}>Hoàn tác</Button>
          <Button type="primary" loading={saving} onClick={save} disabled={!dirty}>Lưu thiệp</Button>
        </div>
      ) : null}
    </Form>
  )
}
