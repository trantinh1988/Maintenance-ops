import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { AutoComplete, Button, Col, Form, Input, InputNumber, Row, Select, Switch, Tag, Tooltip, message, Slider, Upload } from 'antd'
import { DeleteOutlined, EditOutlined, FieldTimeOutlined, PlusOutlined, ThunderboltOutlined } from '@ant-design/icons'
import { DateTimeField, FormSection } from '../../../components/ui'
import useModulePermission from '../../../hooks/useModulePermission'
import { getApiErrorMessage } from '../../../utils/api'
import { LAYOUTS } from '../../../../invite/src/palettes.js'
import { EFFECT_OPTIONS, LAYOUT_BLOCKS, SHOW_OPTIONS, fillProgramEnds, foldText, fromFormValues, toFormValues } from '../eventModel'
import { eventApi } from '../eventApi'
import TemplateGallery from './TemplateGallery'

const DT = { showTime: { format: 'HH:mm', minuteStep: 5 }, format: 'HH:mm DD/MM/YYYY', style: { width: '100%' } }

/** Dòng theo giờ: Từ – Đến (không bắt buộc) · nội dung · ghi chú. `listPath` = đường dẫn đầy đủ của danh sách trong form. */
function TimeRows({ name, listPath, addLabel = 'Thêm dòng', disabled, lastEnd }) {
  const form = Form.useFormInstance()
  const fill = () => {
    const path = listPath || name
    const { rows, filled } = fillProgramEnds(form.getFieldValue(path) || [], lastEnd)
    if (!filled) { message.info('Các dòng đã có giờ kết thúc, hoặc thiếu giờ bắt đầu của dòng sau.'); return }
    form.setFieldValue(path, rows)
    form.setFieldsValue({})
    message.success(`Đã điền giờ kết thúc cho ${filled} dòng`)
  }
  return (
    <Form.List name={name}>
      {(fields, { add, remove }) => (
        <div className="ev-rows">
          {fields.map(({ key, name: idx }) => (
            <div className="ev-row" key={key}>
              <div className="ev-time-pair">
                <Form.Item name={[idx, 'time']} noStyle><Input placeholder="18:00" maxLength={10} disabled={disabled} aria-label="Từ" /></Form.Item>
                <span aria-hidden="true">–</span>
                <Form.Item name={[idx, 'end']} noStyle><Input placeholder="Đến" maxLength={10} disabled={disabled} aria-label="Đến (không bắt buộc)" /></Form.Item>
              </div>
              <Form.Item name={[idx, 'title']} noStyle><Input placeholder="Nội dung" maxLength={150} disabled={disabled} /></Form.Item>
              <Form.Item name={[idx, 'note']} noStyle><Input placeholder="Ghi chú (không bắt buộc)" maxLength={200} disabled={disabled} /></Form.Item>
              <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(idx)} aria-label="Xóa dòng" disabled={disabled} />
            </div>
          ))}
          {!disabled ? (
            <div className="ev-rows-actions">
              <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ time: '', end: '', title: '', note: '' })}>{addLabel}</Button>
              {fields.length > 1 ? (
                <Tooltip title="Ô «Đến» còn trống lấy giờ bắt đầu của dòng kế tiếp; dòng cuối lấy giờ kết thúc sự kiện (nếu có).">
                  <Button icon={<FieldTimeOutlined />} onClick={fill}>Điền giờ kết thúc theo dòng sau</Button>
                </Tooltip>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Form.List>
  )
}

const YEAR_OPTIONS = (() => {
  const now = new Date().getFullYear()
  return Array.from({ length: 8 }, (_, i) => now + 1 - i).map((y) => ({ value: y, label: `Năm ${y}` }))
})()

/** «Nhìn lại một năm»: chọn chỉ số của hệ thống (số thật, tự cập nhật trên thiệp) hoặc nhập tay. */
function StatsEditor({ eventId, disabled }) {
  const form = Form.useFormInstance()
  const year = Form.useWatch(['content', 'stats_year'], form)
  const [data, setData] = useState({ options: [], default_year: null, year: null })
  useEffect(() => {
    let alive = true
    eventApi.statsOptions(eventId, year).then((r) => { if (alive) setData(r) }).catch(() => {})
    return () => { alive = false }
  }, [eventId, year])
  const byKey = useMemo(() => Object.fromEntries(data.options.map((o) => [o.key, o])), [data.options])
  const options = data.options.map((o) => ({
    value: o.label,
    statKey: o.key,
    label: (
      <div className="ev-stat-opt">
        <span><b>{o.value}</b> {o.label}</span>
        <small>{o.hint}</small>
      </div>
    ),
  }))
  const setRow = (idx, patch) => {
    const path = ['content', 'stats', idx]
    form.setFieldValue(path, { ...(form.getFieldValue(path) || {}), ...patch })
    form.setFieldsValue({})
  }
  return (
    <FormSection title="Nhìn lại một năm"
      description="Bấm ô nội dung để chọn số liệu của hệ thống (⚡ số thật, tự cập nhật trên thiệp tới ngày sự kiện) hoặc tự gõ nội dung + số. Ô số trống = không hiện dòng đó.">
      <div className="ev-stats-year">
        <span>Số liệu của</span>
        <Form.Item name={['content', 'stats_year']} noStyle>
          <Select options={YEAR_OPTIONS} allowClear disabled={disabled} style={{ width: 230 }}
            placeholder={data.default_year ? `Năm ${data.default_year} (theo ngày sự kiện)` : 'Theo ngày sự kiện'} />
        </Form.Item>
      </div>
      <Form.List name={['content', 'stats']}>
        {(fields, { add, remove }) => (
          <div className="ev-rows">
            {fields.map(({ key, name: idx }) => (
              <Form.Item key={key} noStyle shouldUpdate>
                {() => {
                  const row = form.getFieldValue(['content', 'stats', idx]) || {}
                  const auto = row.source ? byKey[row.source] : null
                  return (
                    <div className="ev-row-stat">
                      <Form.Item name={[idx, 'source']} hidden><Input /></Form.Item>
                      {row.source ? (
                        <Tooltip title={auto ? `${auto.hint} — số tự cập nhật trên thiệp` : 'Số liệu của hệ thống'}>
                          <div className="ev-stat-auto">
                            <ThunderboltOutlined />
                            <b>{auto ? auto.value : '…'}</b>
                            {!disabled ? (
                              <Button type="text" size="small" icon={<EditOutlined />} aria-label="Nhập số tay"
                                onClick={() => setRow(idx, { source: '', value: auto ? auto.value : row.value })} />
                            ) : null}
                          </div>
                        </Tooltip>
                      ) : (
                        <Form.Item name={[idx, 'value']} noStyle>
                          <Input placeholder="1.248" maxLength={20} disabled={disabled} />
                        </Form.Item>
                      )}
                      <Form.Item name={[idx, 'label']} noStyle>
                        <AutoComplete options={options} disabled={disabled} maxLength={80} popupMatchSelectWidth={false}
                          placeholder="Chọn số liệu hệ thống hoặc gõ nội dung"
                          filterOption={(input, opt) => !input || Boolean(row.source) || foldText(opt.value).includes(foldText(input))}
                          onSelect={(_, opt) => setRow(idx, { source: opt.statKey, label: opt.value, value: byKey[opt.statKey]?.value || '' })} />
                      </Form.Item>
                      <div className="ev-stat-tail">
                        {row.source ? <Tag color="blue" bordered={false}>Hệ thống</Tag> : <Tag bordered={false}>Nhập tay</Tag>}
                        <Button type="text" danger icon={<DeleteOutlined />} onClick={() => remove(idx)} disabled={disabled} aria-label="Xóa số liệu" />
                      </div>
                    </div>
                  )
                }}
              </Form.Item>
            ))}
            {!disabled && fields.length < 8 ? <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ value: '', label: '', source: '' })}>Thêm số liệu</Button> : null}
          </div>
        )}
      </Form.List>
    </FormSection>
  )
}

/** Bật / tắt khối trên thiệp — chỉ hiện các khối mẫu đang chọn có dùng. */
function ShowSection({ layout, disabled }) {
  const blocks = LAYOUT_BLOCKS[layout] || []
  const items = SHOW_OPTIONS.filter((o) => !o.block || blocks.includes(o.block))
  return (
    <FormSection title="Hiển thị trên thiệp" description="Tắt = khối đó không hiện trên thiệp của mọi khách (nội dung vẫn giữ).">
      <div className="ev-show">
        {items.map((o) => (
          <Form.Item key={o.key} name={['content', 'show', o.key]} valuePropName="checked" noStyle>
            <ShowSwitch label={o.label} disabled={disabled} />
          </Form.Item>
        ))}
      </div>
    </FormSection>
  )
}

function ContentPart({ layout, disabled, eventId }) {
  const blocks = LAYOUT_BLOCKS[layout] || []
  const has = (b) => blocks.includes(b)
  const endAt = Form.useWatch('end_at', Form.useFormInstance())
  const lastEnd = endAt && dayjs(endAt).isValid() ? dayjs(endAt).format('HH:mm') : ''
  return (
    <>
      <ShowSection layout={layout} disabled={disabled} />
      <FormSection title="Phần đầu thiệp" description="Chữ lớn trên thiệp. Lời chào theo tên khách tự thêm.">
        <Row gutter={12}>
          <Col xs={24} md={12}><Form.Item name={['content', 'eyebrow']} label="Dòng nhỏ phía trên"><Input maxLength={80} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={12}>
            <Form.Item name={['content', 'headline']} label={layout === 'led' ? 'Chữ trên bảng LED' : layout === 'iot' ? 'Chữ sau «N năm»' : 'Tiêu đề lớn'}
              extra={layout === 'led' ? 'Nên ngắn (≤ 12 ký tự) để chữ LED to, rõ.' : null}>
              <Input maxLength={40} disabled={disabled} />
            </Form.Item>
          </Col>
          {has('marquee') ? <Col xs={24}><Form.Item name={['content', 'marquee']} label="Dòng chữ chạy" tooltip="Tên khách tự thêm vào cuối dòng chữ chạy."><Input maxLength={200} disabled={disabled} /></Form.Item></Col> : null}
          {has('tagline') ? <Col xs={24}><Form.Item name={['content', 'tagline']} label="Câu phụ"><Input maxLength={200} disabled={disabled} /></Form.Item></Col> : null}
          {has('years') ? <Col xs={12} md={8}><Form.Item name={['content', 'years']} label="Số năm thành lập"><InputNumber min={1} max={200} style={{ width: '100%' }} disabled={disabled} /></Form.Item></Col> : null}
          {has('team') ? <Col xs={12} md={8}><Form.Item name={['content', 'team_label']} label="Tên đội (trên thẻ)"><Input maxLength={60} disabled={disabled} /></Form.Item></Col> : null}
          <Col xs={12} md={8}><Form.Item name={['content', 'seat_label']} label="Nhãn số bàn" tooltip="VD: Bàn số · Xe · phòng"><Input maxLength={40} disabled={disabled} /></Form.Item></Col>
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
            <Form.Item name="map_url" label="Link Google Maps (không bắt buộc)" tooltip="Trống = tìm theo địa điểm + địa chỉ."
              rules={[{ pattern: /^$|^https?:\/\//i, message: 'Link phải bắt đầu bằng http:// hoặc https://' }]}>
              <Input maxLength={500} disabled={disabled} />
            </Form.Item>
          </Col>
          <Col xs={24} md={12}><Form.Item name="dress_code" label="Trang phục"><Input maxLength={200} disabled={disabled} /></Form.Item></Col>
          <Col xs={24}><Form.Item name={['content', 'contact']} label="Liên hệ ban tổ chức"><Input maxLength={200} placeholder="VD: Chị Hà · 0909 000 000" disabled={disabled} /></Form.Item></Col>
        </Row>
      </FormSection>

      <FormSection title="Chương trình" description="Từng dòng theo giờ. Ô «Đến» không bắt buộc: có giờ kết thúc thì thiệp hiện khoảng «18:00 – 18:30». Bỏ trống nội dung = dòng bị bỏ khi lưu.">
        <TimeRows name={['content', 'program']} disabled={disabled} lastEnd={lastEnd} />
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
                    <TimeRows name={[d, 'items']} listPath={['content', 'itinerary', d, 'items']} disabled={disabled} />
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

      {has('stats') ? <StatsEditor eventId={eventId} disabled={disabled} /> : null}

      <FormSection title="Xác nhận tham dự (RSVP)" description="Câu hỏi khách trả lời khi bấm «Tôi sẽ tham dự».">
        <Row gutter={12}>
          <Col xs={24} md={8}><Form.Item name={['content', 'rsvp', 'enabled']} label="Cho khách xác nhận" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="rsvp_deadline" label="Hạn xác nhận"><DateTimeField {...DT} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name={['content', 'rsvp', 'plus']} label="Số người đi cùng tối đa" tooltip="0 = không hỏi"><InputNumber min={0} max={5} style={{ width: '100%' }} disabled={disabled} /></Form.Item></Col>
          <Col xs={8}><Form.Item name={['content', 'rsvp', 'food']} label="Hỏi ăn chay" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={8}><Form.Item name={['content', 'rsvp', 'size']} label="Hỏi size áo" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={8}><Form.Item name={['content', 'rsvp', 'pickup']} label="Hỏi điểm đón" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={24}>
            <Form.Item name={['content', 'rsvp', 'pickup_options']} label="Các điểm đón" tooltip="Gõ từng điểm rồi Enter (tối đa 8).">
              <Select mode="tags" open={false} style={{ width: '100%' }} disabled={disabled} />
            </Form.Item>
          </Col>
        </Row>
      </FormSection>

      <FormSection title="Trước ngày mở & trang cảm ơn">
        <Form.Item name={['content', 'upcoming_message']} label="Lời nhắn khi chưa tới ngày mở"><Input maxLength={300} disabled={disabled} /></Form.Item>
        <Form.Item name={['content', 'thanks_title']} label="Tiêu đề trang cảm ơn"><Input maxLength={120} disabled={disabled} /></Form.Item>
        <Form.Item name={['content', 'album_url']} label="Link album ảnh (Google Photos / Drive, không bắt buộc)"
          rules={[{ pattern: /^$|^https?:\/\//i, message: 'Link phải bắt đầu bằng http:// hoặc https://' }]}
          tooltip="Hiện nút «Xem toàn bộ album» trên trang cảm ơn. Ảnh tải trực tiếp: tab «Sau sự kiện».">
          <Input maxLength={500} disabled={disabled} />
        </Form.Item>
        <Form.Item name={['content', 'thanks_message']} label="Lời cảm ơn"><Input.TextArea rows={3} maxLength={1500} showCount disabled={disabled} /></Form.Item>
      </FormSection>
    </>
  )
}

function SettingsPart({ form, layout, disabled, markDirty, onPreview, previewBase, event, dirty, onSaved }) {
  const palette = Form.useWatch('palette', form)
  // Ảnh thu nhỏ mẫu theo cỡ logo đang chỉnh (chờ kéo xong mới tải lại các khung xem thử)
  const logoSize = Form.useWatch(['content', 'logo_size'], form)
  const [thumbLogo, setThumbLogo] = useState(logoSize)
  useEffect(() => {
    const t = setTimeout(() => setThumbLogo(logoSize), 500)
    return () => clearTimeout(t)
  }, [logoSize])
  const thumbBase = previewBase && thumbLogo ? `${previewBase}&logo=${thumbLogo}` : previewBase
  return (
    <>
      <FormSection title="Bật / tắt & thời gian hiệu lực"
        description="Tắt = link ngừng hoạt động ngay. Trước «Mở từ» khách thấy «Thiệp sẽ mở vào…»; sau «Hết hiệu lực» link thành trang cảm ơn.">
        <Row gutter={12}>
          <Col xs={24} md={8}><Form.Item name="is_active" label="Thiệp đang bật" valuePropName="checked"><Switch disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="valid_from" label="Mở từ" tooltip="Trống = mở ngay khi bật"><DateTimeField {...DT} disabled={disabled} /></Form.Item></Col>
          <Col xs={24} md={8}><Form.Item name="valid_to" label="Hết hiệu lực" tooltip="Trống = không tự đóng"><DateTimeField {...DT} disabled={disabled} /></Form.Item></Col>
        </Row>
      </FormSection>
      <FormSection title="Đường dẫn">
        <Form.Item name="slug" label="Link chung" extra="Đổi đường dẫn thì link chung cũ (poster, QR chung đã in) không mở được nữa. Link riêng của khách không đổi."
          rules={[{ required: true, pattern: /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/, message: '3–60 ký tự: a-z, 0-9, dấu gạch ngang' }]}>
          <Input prefix={<span className="ev-prefix">sukien…/</span>} maxLength={60} disabled={disabled} />
        </Form.Item>
        <Form.Item name="title" label="Tên sự kiện" rules={[{ required: true, whitespace: true, message: 'Nhập tên sự kiện' }]}>
          <Input maxLength={200} disabled={disabled} />
        </Form.Item>
      </FormSection>
      <FormSection title="Mẫu thiệp" description="Ảnh thu nhỏ dùng nội dung đã lưu của sự kiện. Bấm ảnh hoặc «Dùng mẫu này» để chọn, chấm màu để đổi bảng màu; nhớ bấm Lưu thiệp. Đổi mẫu không mất nội dung.">
        <Form.Item name="layout" hidden><Input /></Form.Item>
        <Form.Item name="palette" hidden><Input /></Form.Item>
        <TemplateGallery layout={layout} palette={palette} disabled={disabled} previewBase={thumbBase} onOpen={onPreview}
          eventTitle={form.getFieldValue('title')}
          onPick={(l, p) => { form.setFieldsValue({ layout: l, palette: p }); markDirty() }} />
      </FormSection>
      <LogoSizeSection disabled={disabled} />
      <BackgroundSection event={event} disabled={disabled} dirty={dirty} previewBase={previewBase} onSaved={onSaved} />
      <FormSection title="Hiệu ứng">
        <Form.Item name="effects" label="Hiệu ứng" tooltip="Nhẹ: chỉ hiệu ứng lúc mở thiệp. Tắt: hợp máy yếu, khách lớn tuổi. Máy khách bật «giảm chuyển động» thì luôn tắt.">
          <Select options={EFFECT_OPTIONS} style={{ maxWidth: 200 }} disabled={disabled} />
        </Form.Item>
      </FormSection>
    </>
  )
}

/** Cỡ logo công ty trên thiệp: logo luôn nằm giữa, trên tên công ty; lưu cùng nút «Lưu thiệp». */
function LogoSizeSection({ disabled }) {
  return (
    <FormSection title="Logo công ty" tooltip="Logo lấy ở Hệ thống → Cài đặt → Liên hệ. Logo nằm giữa, ngay trên tên công ty; chỉnh cỡ cho cân với tiêu đề thiệp.">
      <Form.Item name={['content', 'logo_size']} label="Cỡ logo" style={{ marginBottom: 0, maxWidth: 360 }}>
        <Slider min={50} max={200} step={10} disabled={disabled}
          marks={{ 50: '50%', 100: 'Chuẩn', 150: '150%', 200: '200%' }} tooltip={{ formatter: (v) => `${v}%` }} />
      </Form.Item>
    </FormSection>
  )
}

/** Ảnh nền riêng (GĐ3): tải lên lưu ngay; độ tối lưu cùng nút «Lưu thiệp». */
function BackgroundSection({ event, disabled, dirty, previewBase, onSaved }) {
  const [busy, setBusy] = useState(false)
  const origin = previewBase ? new URL(previewBase).origin : ''
  const token = previewBase ? new URL(previewBase).searchParams.get('preview') : ''
  const src = event.has_background && origin
    ? `${origin}/api/public/invite/${event.slug}/background/?v=${event.updated_at ? Date.parse(event.updated_at) : 1}&preview=${encodeURIComponent(token || '')}`
    : null
  const upload = async (file) => {
    setBusy(true)
    try {
      onSaved(await eventApi.uploadBackground(event.id, file))
      message.success('Đã đặt ảnh nền')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa tải được ảnh'))
    } finally {
      setBusy(false)
    }
    return false
  }
  const clear = async () => {
    try { onSaved(await eventApi.clearBackground(event.id)); message.success('Đã về nền mặc định của mẫu') } catch (err) { message.error(getApiErrorMessage(err, 'Chưa xóa được')) }
  }
  return (
    <FormSection title="Ảnh nền" description="Không có ảnh = nền mặc định của mẫu. Ảnh (sân khấu, công trình, phong cảnh…) nằm sau toàn bộ thiệp; tăng độ tối nếu chữ khó đọc.">
      <div className="bg-sec">
        <div className="bg-prev" style={{ backgroundImage: src ? `url("${src}")` : undefined }}>{src ? null : <span>Nền mặc định của mẫu</span>}</div>
        <div className="bg-actions">
          <Upload accept="image/png,image/jpeg,image/webp" showUploadList={false} beforeUpload={upload} disabled={disabled || busy || dirty}>
            <Button loading={busy} disabled={disabled || dirty}>{src ? 'Đổi ảnh nền' : 'Tải ảnh nền'}</Button>
          </Upload>
          {src ? <Button danger disabled={disabled || dirty} onClick={clear}>Dùng nền mặc định</Button> : null}
          {dirty ? <span className="ev-hint">Lưu thay đổi trước khi đổi ảnh nền.</span> : <span className="ev-hint">PNG / JPG / WEBP ≤ 10 MB, nén còn ≤ 1920 px.</span>}
          <Form.Item name="background_dim" label="Độ tối lớp phủ" style={{ marginBottom: 0, minWidth: 220 }}>
            <Slider min={0} max={90} step={5} disabled={disabled} tooltip={{ formatter: (v) => `${v}%` }} />
          </Form.Item>
        </div>
      </div>
    </FormSection>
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
  const previewLayout = (key, pal) => {
    if (!previewToken) { message.info('Đang chuẩn bị link xem thử, thử lại sau giây lát'); return }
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
    const store = form.getFieldsValue(true)
    // validateFields chỉ trả ô đang hiện → gộp sâu «content» để ô của phần kia (vd. Cỡ logo) không xóa nội dung thiệp
    const all = { ...initial, ...store, ...values, content: { ...(initial.content || {}), ...(store.content || {}), ...(values.content || {}) } }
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
      {part === 'content' ? <ContentPart layout={layout} disabled={disabled} eventId={event.id} /> : <SettingsPart form={form} layout={layout} disabled={disabled} markDirty={() => setDirty(true)} onPreview={previewLayout} previewBase={previewToken ? previewToken.url : null} event={event} dirty={dirty} onSaved={onSaved} />}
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
