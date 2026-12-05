import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Button, DatePicker, Drawer, Dropdown, Form, Input, Popconfirm, Segmented, Select, Slider, Space, message } from 'antd'
import {
  DeleteOutlined, DownloadOutlined, MinusCircleOutlined, MoreOutlined, PictureOutlined, PlusOutlined, PrinterOutlined, SaveOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import { FormDrawerFooter, FormSection } from '../../../components/ui'
import useIsMobile from '../../../hooks/useIsMobile'
import useModulePermission from '../../../hooks/useModulePermission'
import { getApiErrorMessage } from '../../../utils/api'
import { companyLogoUrl, useCompanyInfo } from '../../../utils/companyInfo'
import { AUDIENCES, SIZES, SOURCE_HINT, announceApi, posterData, posterFileName, reuseContent } from '../announceModel'
import { backgroundOf, posterSvg, templateOf, templatesFor } from '../templates'
import { deliverImage, fittedSvg, loadPosterFonts, printPoster, svgToJpeg, trimLogo } from '../posterExport'
import PosterPreview from './PosterPreview'
import { SaveTemplateModal } from './CompanyTemplates'
import SharePanel from './SharePanel'

const toDay = (v) => (v ? dayjs(v) : null)
const iso = (v) => (v ? dayjs(v).format('YYYY-MM-DD') : null)

function formFromRecord(rec) {
  const c = rec.content || {}
  return {
    title: rec.title,
    status: rec.status || 'draft',
    start_date: toDay(rec.start_date),
    end_date: toDay(rec.end_date),
    return_date: toDay(rec.return_date),
    head: c.head, sub: c.sub, place: c.place,
    greet_staff: c.greet_staff, wish_staff_0: c.wish_staff?.[0], wish_staff_1: c.wish_staff?.[1], note_staff: c.note_staff,
    duty: c.duty?.length ? c.duty : [{ name: '', phone: '' }],
    greet_cust: c.greet_cust, wish_cust_0: c.wish_cust?.[0], wish_cust_1: c.wish_cust?.[1], hotline: c.hotline, note_cust: c.note_cust,
    background_dim: rec.background_dim ?? 45,
    logo_size: c.logo_size ?? 100,
  }
}

function recordFromForm(v, base) {
  return {
    ...base,
    title: (v.title || '').trim(),
    status: v.status || 'draft',
    start_date: iso(v.start_date),
    end_date: iso(v.end_date || v.start_date),
    return_date: iso(v.return_date),
    background_dim: v.background_dim ?? 45,
    content: {
      head: v.head || '', sub: v.sub || '', place: v.place || '',
      greet_staff: v.greet_staff || '', wish_staff: [v.wish_staff_0 || '', v.wish_staff_1 || ''], note_staff: v.note_staff || '',
      duty: (v.duty || []).filter((r) => r && (r.name || r.phone)),
      greet_cust: v.greet_cust || '', wish_cust: [v.wish_cust_0 || '', v.wish_cust_1 || ''], hotline: v.hotline || '', note_cust: v.note_cust || '',
      logo_size: v.logo_size ?? 100,
    },
  }
}

/**
 * Trình soạn thông báo. `initial` = bản ghi đã lưu (có id) hoặc bản điền sẵn từ prefill (chưa có id).
 */
export default function AnnouncementEditor({ initial, onClose, onSaved, onDeleted }) {
  const [form] = Form.useForm()
  const isMobile = useIsMobile()
  const perm = useModulePermission('announcements')
  const company = useCompanyInfo()
  const [values, setValues] = useState(() => formFromRecord(initial))
  const [layout, setLayout] = useState(initial.layout || templatesFor(initial.theme)[0].key)
  const [audience, setAudience] = useState('staff')
  const [cal, setCal] = useState(initial.calendar || null)
  const [logo, setLogo] = useState(null)
  const [saving, setSaving] = useState(false)
  const [exporting, setExporting] = useState(false)
  const returnTouched = useRef(Boolean(initial.id && initial.return_date))
  const canSave = initial.id ? perm.canEdit : perm.canCreate
  const isEvent = initial.theme === 'team_building' || initial.theme === 'custom'
  // GĐ2: ảnh nền + nguồn dùng lại (mẫu của công ty / thông báo năm trước — chỉ khi tạo mới)
  const [bgVersion, setBgVersion] = useState(initial.background_version || '')
  const [photo, setPhoto] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [source, setSource] = useState(null)
  const [savingTpl, setSavingTpl] = useState(false)
  const fileRef = useRef(null)
  // GĐ3: link công khai + gửi Telegram; dirty = có thay đổi chưa lưu (ảnh gửi đi phải khớp nội dung đã lưu)
  const [share, setShare] = useState({ is_public: Boolean(initial.is_public), public_url: initial.public_url || '', send_stats: initial.send_stats || {} })
  const [dirty, setDirty] = useState(false)
  const sourceOptions = [
    ...(initial.previous ? [{ value: `p:${initial.previous.id}`, label: `Thông báo năm trước: ${initial.previous.title}` }] : []),
    ...(initial.templates || []).map((t) => ({ value: `t:${t.id}`, label: `Mẫu của công ty: ${t.name}` })),
  ]

  // Ảnh nền đang dùng: của thông báo (đã lưu) hoặc của nguồn dùng lại (đang tạo)
  const photoRef = initial.id && bgVersion ? ['announcements', initial.id, bgVersion]
    : source?.background_version ? [source.kind === 't' ? 'announcement-templates' : 'announcements', source.id, source.background_version] : null
  const photoKey = photoRef ? photoRef.join(':') : ''
  useEffect(() => {
    if (!photoRef) { setPhoto(null); return undefined }
    let alive = true
    announceApi.backgroundDataUrl(photoRef[0], photoRef[1]).then((url) => { if (alive) setPhoto(url) }).catch(() => { if (alive) setPhoto(null) })
    return () => { alive = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoKey])

  const applySource = (value) => {
    if (!value) { setSource(null); return }
    const [kind, rawId] = value.split(':')
    const id = Number(rawId)
    const src = kind === 'p' ? initial.previous : (initial.templates || []).find((t) => t.id === id)
    if (!src) return
    setSource({ kind, id, background_version: src.background_version, value })
    const merged = reuseContent(recordFromForm(form.getFieldsValue(true), {}).content, src.content)
    const next = formFromRecord({ ...initial, content: merged, background_dim: src.background_dim ?? 45 })
    form.setFieldsValue({ ...next, title: form.getFieldValue('title'), start_date: form.getFieldValue('start_date'), end_date: form.getFieldValue('end_date'), return_date: form.getFieldValue('return_date') })
    setValues(form.getFieldsValue(true))
    if (src.layout) setLayout(src.layout)
    setDirty(true)
  }

  const pickPhoto = async (file) => {
    if (!file) return
    setUploading(true)
    try {
      const saved = await announceApi.uploadBackground(initial.id, file)
      setBgVersion(saved.background_version)
      if (!templateOf(initial.theme, layout).photo) setLayout('ph-the')
      message.success('Đã tải ảnh nền — đang dùng mẫu «Ảnh nền»')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa tải được ảnh nền'))
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const dropPhoto = async () => {
    try {
      await announceApi.clearBackground(initial.id)
      setBgVersion('')
      message.success('Đã bỏ ảnh nền')
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa bỏ được ảnh nền'))
    }
  }

  useEffect(() => { loadPosterFonts() }, [])
  useEffect(() => {
    let alive = true
    trimLogo(companyLogoUrl(company)).then((res) => { if (alive) setLogo(res) })
    return () => { alive = false }
  }, [company])

  // Ngày đổi → lấy lại nhãn ngày (thứ, âm lịch), lịch tuần và gợi ý ngày làm việc lại
  const start = iso(values.start_date)
  const end = iso(values.end_date || values.start_date)
  const ret = iso(values.return_date)
  useEffect(() => {
    if (!start) { setCal(null); return undefined }
    let alive = true
    const timer = setTimeout(() => {
      announceApi.calendar({ start, end, return: returnTouched.current ? ret || undefined : undefined })
        .then((data) => {
          if (!alive) return
          setCal(data)
          if (!returnTouched.current && data.suggested_return && data.suggested_return !== ret) {
            form.setFieldsValue({ return_date: dayjs(data.suggested_return) })
            setValues(form.getFieldsValue(true))
          }
        })
        .catch(() => {})
    }, 250)
    return () => { alive = false; clearTimeout(timer) }
  }, [start, end, ret, form])

  const record = useMemo(() => recordFromForm(values, initial), [values, initial])
  const companyInfo = useMemo(() => ({
    name: company.name, website: (company.website || '').replace(/\/+$/, ''), short: company.appShort,
    logo: logo?.src || null, logoAspect: logo?.aspect || 1,
  }), [company, logo])
  const tpl = templateOf(initial.theme, layout)
  const templates = templatesFor(initial.theme)
  const posterOf = (aud, t = tpl) => posterSvg(t, posterData(record, cal, initial.occasion, aud, companyInfo, photo))
  const svg = posterOf(audience)

  /** Dựng ảnh poster JPEG bản nhân viên + bản khách hàng (khổ dọc) và tải lên — dùng cho bot (Telegram / Zalo) / link công khai. */
  const uploadImages = async () => {
    await loadPosterFonts()
    const spec = SIZES[0]
    const blobs = await Promise.all(AUDIENCES.map(async (a) => {
      const P = posterData(record, cal, initial.occasion, a.value, companyInfo, photo)
      return svgToJpeg(fittedSvg(posterSvg(tpl, P)), { w: spec.w, h: spec.h, bg: backgroundOf(tpl, P) })
    }))
    await announceApi.publish(initial.id, blobs[0], blobs[1])
  }

  const save = async ({ quiet = false } = {}) => {
    const v = await form.validateFields()
    const payload = { ...recordFromForm(v, {}), theme: initial.theme, year: initial.year, layout }
    if (!initial.id && source) payload[source.kind === 't' ? 'template_id' : 'copy_from'] = source.id
    setSaving(true)
    try {
      const saved = initial.id ? await announceApi.update(initial.id, payload) : await announceApi.create(payload)
      setDirty(false)
      if (!quiet) message.success(initial.id ? 'Đã lưu thông báo' : 'Đã tạo thông báo')
      // Đã đăng link / đã gửi → ảnh trên máy chủ phải theo nội dung mới
      if (initial.id && (share.is_public || share.send_stats?.sent)) {
        uploadImages().catch(() => message.warning('Đã lưu, nhưng chưa cập nhật được ảnh trên link công khai — bấm Lưu lại'))
      }
      onSaved(saved)
      return saved
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được thông báo'))
      throw err
    } finally {
      setSaving(false)
    }
  }

  /** Trước khi gửi / bật link: lưu thay đổi đang dở rồi dựng + tải ảnh. */
  const ensureImages = async () => {
    if (dirty) await save({ quiet: true })
    await uploadImages()
  }

  const remove = async () => {
    try {
      await announceApi.remove(initial.id)
      message.success('Đã xóa thông báo')
      onDeleted()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa xóa được thông báo'))
    }
  }

  const exportJpg = async (aud, size) => {
    const spec = SIZES.find((s) => s.value === size) || SIZES[0]
    setExporting(true)
    try {
      await loadPosterFonts()
      const P = posterData(record, cal, initial.occasion, aud, companyInfo, photo)
      const blob = await svgToJpeg(fittedSvg(posterSvg(tpl, P)), { w: spec.w, h: spec.h, bg: backgroundOf(tpl, P) })
      const how = await deliverImage(blob, posterFileName(record, aud, size), record.title)
      if (how === 'downloaded') message.success('Đã tải ảnh JPG')
    } catch (err) {
      message.error(err?.message || 'Chưa xuất được ảnh')
    } finally {
      setExporting(false)
    }
  }

  const print = (aud) => {
    if (!printPoster(fittedSvg(posterOf(aud)), record.title || 'Thông báo')) {
      message.error('Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên rồi thử lại')
    }
  }

  const exportItems = AUDIENCES.map((a) => ({
    key: a.value,
    type: 'group',
    label: `Bản ${a.label.toLowerCase()}`,
    children: [
      ...SIZES.map((s) => ({ key: `${a.value}:${s.value}`, icon: <DownloadOutlined />, label: `Ảnh ${s.label}`, onClick: () => exportJpg(a.value, s.value) })),
      { key: `${a.value}:print`, icon: <PrinterOutlined />, label: 'In / lưu PDF khổ A4', onClick: () => print(a.value) },
    ],
  }))

  const hint = initial.source && SOURCE_HINT[initial.source]

  return (
    <Drawer
      open
      title={initial.id ? record.title || 'Thông báo' : `Tạo thông báo · ${initial.theme_name || ''}`}
      onClose={onClose}
      width={isMobile ? '100%' : 'min(1320px, 100vw)'}
      destroyOnHidden
      className="ann-editor"
      footer={(
        <FormDrawerFooter
          summary={initial.id && perm.canDelete ? (
            <Popconfirm title="Xóa thông báo này?" okText="Xóa" cancelText="Không" okButtonProps={{ danger: true }} onConfirm={remove}>
              <Button danger type="text" icon={<DeleteOutlined />}>Xóa</Button>
            </Popconfirm>
          ) : null}
        >
          <Button onClick={onClose}>Đóng</Button>
          {initial.id && perm.canCreate ? (
            <Dropdown
              trigger={['click']}
              menu={{ items: [{ key: 'tpl', icon: <SaveOutlined />, label: 'Lưu làm mẫu của công ty', onClick: () => setSavingTpl(true) }] }}
            >
              <Button icon={<MoreOutlined />} aria-label="Thêm thao tác" />
            </Dropdown>
          ) : null}
          <Dropdown menu={{ items: exportItems }} trigger={['click']}>
            <Button icon={<DownloadOutlined />} loading={exporting}>Xuất ảnh / In</Button>
          </Dropdown>
          {canSave ? <Button type="primary" loading={saving} onClick={() => save().catch(() => {})}>{initial.id ? 'Lưu' : 'Tạo thông báo'}</Button> : null}
        </FormDrawerFooter>
      )}
    >
      <div className="ann-editor-grid">
        <div className="ann-editor-preview">
          <div className="ann-editor-bar">
            <Segmented options={AUDIENCES.map((a) => ({ value: a.value, label: `Gửi ${a.label.toLowerCase()}` }))} value={audience} onChange={setAudience} />
          </div>
          <PosterPreview svg={svg} label={`Xem trước: ${tpl.name}`} />
        </div>

        <Form
          form={form} layout="vertical" className="ann-editor-form" initialValues={values}
          onValuesChange={(changed) => {
            if ('return_date' in changed) returnTouched.current = Boolean(changed.return_date)
            setValues(form.getFieldsValue(true))
            setDirty(true)
          }}
          disabled={!canSave}
        >
          {hint ? <Alert type={initial.source === 'law' ? 'warning' : 'info'} showIcon message={hint} className="ann-hint" /> : null}
          {initial.law ? <div className="ann-law">{initial.law}</div> : null}
          {!initial.id && sourceOptions.length ? (
            <Form.Item label="Bắt đầu từ" tooltip="Chép mẫu poster, lời gửi, lời chúc, ghi chú, hotline, người trực và ảnh nền; ngày nghỉ và tiêu đề vẫn theo năm này.">
              <Select allowClear placeholder="Nội dung mặc định" value={source?.value} onChange={applySource} options={sourceOptions} />
            </Form.Item>
          ) : null}
          <div className="ann-section-title">Mẫu poster · {templates.length} mẫu</div>
          <div className="ann-thumbs" role="radiogroup" aria-label="Mẫu poster">
            {templates.map((t) => (
              <button
                key={t.key} type="button" role="radio" aria-checked={t.key === tpl.key}
                className={`ann-thumb${t.key === tpl.key ? ' is-active' : ''}`}
                onClick={() => { setLayout(t.key); setDirty(true) }}
                title={t.note}
              >
                <PosterPreview svg={posterOf(audience, t)} label={t.name} />
                <span>{t.name}{t.generic ? <small> · mẫu chung</small> : null}</span>
              </button>
            ))}
          </div>
          <Form.Item name="title" label="Tên thông báo" rules={[{ required: true, whitespace: true, message: 'Nhập tên thông báo' }]}>
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item name="status" label="Trạng thái" tooltip="«Đã chốt» = thông báo chính thức; trước dịp lễ bot nhắc HR khi dịp chưa có thông báo đã chốt.">
            <Segmented options={[{ value: 'draft', label: 'Nháp' }, { value: 'ready', label: 'Đã chốt' }]} />
          </Form.Item>

          <SharePanel id={initial.id} canEdit={perm.canEdit} share={share} onShareChange={setShare} ensureImages={ensureImages} />

          {/* Lịch antd tiếng Việt ở mọi kích thước màn hình (không dùng ô ngày gốc của điện thoại — ngôn ngữ theo máy) */}
          <FormSection title="Ngày nghỉ">
            <div className="ann-row3">
              <Form.Item name="start_date" label="Nghỉ từ ngày">
                <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" inputReadOnly={isMobile} />
              </Form.Item>
              <Form.Item name="end_date" label="Đến hết ngày">
                <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" inputReadOnly={isMobile} />
              </Form.Item>
              <Form.Item name="return_date" label="Đi làm lại" extra={returnTouched.current ? null : 'Tự tính theo ngày nghỉ tuần và ngày lễ'}>
                <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} placeholder="Chọn ngày" inputReadOnly={isMobile} />
              </Form.Item>
            </div>
            {isEvent ? (
              <Form.Item name="place" label={initial.theme === 'team_building' ? 'Điểm đến' : 'Địa điểm / ghi chú ngắn'}>
                <Input maxLength={120} placeholder={initial.theme === 'team_building' ? 'Ví dụ: Phú Quốc · 3 ngày 2 đêm' : ''} />
              </Form.Item>
            ) : null}
          </FormSection>

          <FormSection title="Logo công ty" tooltip="Logo lấy ở Hệ thống → Cài đặt → Liên hệ. Logo nằm giữa, ngay trên tên công ty; nền tối / đỏ tự có nền trắng sau logo cho rõ.">
            <Form.Item name="logo_size" label="Cỡ logo" style={{ marginBottom: 0 }}>
              <Slider min={50} max={120} step={5} marks={{ 50: '50%', 100: 'Chuẩn', 120: '120%' }} tooltip={{ formatter: (v) => `${v}%` }} />
            </Form.Item>
          </FormSection>

          <FormSection title="Ảnh nền" description="Dùng cho 3 mẫu «Ảnh nền». PNG / JPG / WEBP tối đa 10 MB.">
            {initial.id ? (
              <>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" style={{ display: 'none' }} onChange={(e) => pickPhoto(e.target.files?.[0])} />
                <Space wrap>
                  <Button icon={<PictureOutlined />} loading={uploading} onClick={() => fileRef.current?.click()}>
                    {bgVersion ? 'Đổi ảnh nền' : 'Tải ảnh nền'}
                  </Button>
                  {bgVersion ? (
                    <Popconfirm title="Bỏ ảnh nền?" okText="Bỏ" cancelText="Không" onConfirm={dropPhoto}>
                      <Button type="text" danger>Bỏ ảnh</Button>
                    </Popconfirm>
                  ) : null}
                </Space>
              </>
            ) : (
              <div className="ann-law">{source?.background_version ? 'Ảnh nền được chép từ nguồn đã chọn khi tạo.' : 'Tạo thông báo trước, rồi tải ảnh nền.'}</div>
            )}
            <Form.Item name="background_dim" label="Độ tối lớp phủ trên ảnh" className="ann-gap">
              <Slider min={0} max={90} step={5} tooltip={{ formatter: (v) => `${v}%` }} />
            </Form.Item>
          </FormSection>

          <FormSection title="Tiêu đề trên poster">
            <Form.Item name="head" label="Dòng tiêu đề"><Input maxLength={80} /></Form.Item>
            <Form.Item name="sub" label="Dòng phụ"><Input maxLength={120} /></Form.Item>
          </FormSection>

          <FormSection title="Bản gửi nhân viên">
            <Form.Item name="greet_staff" label="Lời gửi"><Input maxLength={120} /></Form.Item>
            <div className="ann-label">Người trực sự cố</div>
            <Form.List name="duty">
              {(fields, { add, remove: drop }) => (
                <>
                  {fields.map((field) => (
                    <Space key={field.key} align="baseline" className="ann-duty">
                      <Form.Item name={[field.name, 'name']} noStyle><Input placeholder="Họ tên" maxLength={60} /></Form.Item>
                      <Form.Item name={[field.name, 'phone']} noStyle><Input placeholder="Số điện thoại" maxLength={30} /></Form.Item>
                      <MinusCircleOutlined onClick={() => { drop(field.name); setTimeout(() => setValues(form.getFieldsValue(true))) }} aria-label="Bỏ người trực" />
                    </Space>
                  ))}
                  {fields.length < 4 ? <Button type="dashed" size="small" icon={<PlusOutlined />} onClick={() => add({ name: '', phone: '' })}>Thêm người trực</Button> : null}
                </>
              )}
            </Form.List>
            <Form.Item name="note_staff" label="Ghi chú thêm" className="ann-gap"><Input maxLength={160} placeholder="Ví dụ: Ngày nghỉ đã cập nhật trên bảng chấm công" /></Form.Item>
            <Form.Item name="wish_staff_0" label="Lời chúc (dòng 1)"><Input maxLength={80} /></Form.Item>
            <Form.Item name="wish_staff_1" label="Lời chúc (dòng 2)"><Input maxLength={80} /></Form.Item>
          </FormSection>

          <FormSection title="Bản gửi khách hàng">
            <Form.Item name="greet_cust" label="Lời gửi"><Input maxLength={120} /></Form.Item>
            <Form.Item name="hotline" label="Hotline trực sự cố"><Input maxLength={40} /></Form.Item>
            <Form.Item name="note_cust" label="Ghi chú thêm"><Input maxLength={160} /></Form.Item>
            <Form.Item name="wish_cust_0" label="Lời chúc (dòng 1)"><Input maxLength={80} /></Form.Item>
            <Form.Item name="wish_cust_1" label="Lời chúc (dòng 2)"><Input maxLength={80} /></Form.Item>
          </FormSection>
        </Form>
      </div>
      {initial.id ? <SaveTemplateModal open={savingTpl} announcement={{ ...record, id: initial.id, theme_name: initial.theme_name }} onClose={() => setSavingTpl(false)} /> : null}
    </Drawer>
  )
}
