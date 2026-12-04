import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert, Button, Card, Col, Divider, Form, Input, Popconfirm, Row, Slider, Space, Typography, Upload, message } from 'antd'
import { PictureOutlined, SaveOutlined, UndoOutlined, UploadOutlined, ContactsOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../utils/api'
import { applyCompanyInfo, companyLogoUrl, DEFAULT_LOGO, websiteLabel } from '../../utils/companyInfo'
import './companySettings.css'

const { Text, Paragraph } = Typography

const apiError = (err, fallback) => err?.response?.data?.detail || fallback
const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '')
const MAX_BYTES = 2 * 1024 * 1024
// Xem trước giống backend: thiếu https:// thì tự thêm
const normalizeWebsite = (value) => {
  const text = (value || '').trim()
  if (!text) return ''
  return text.includes('://') ? text : `https://${text}`
}
const FIELDS = ['name', 'address', 'hotline', 'app_title', 'app_short', 'website']

/**
 * Hệ thống → Cài đặt → Liên hệ (backend `GET/PUT /api/system/company/`, `POST/DELETE …/logo/`).
 * Tên, địa chỉ, hotline, logo công ty — dùng cho trang Đăng nhập, favicon và đầu mọi báo cáo xuất;
 * đầu menu (tên ứng dụng, tên viết tắt, website) và cỡ logo trang Đăng nhập.
 * Logo tải lên là lưu ngay (không chờ nút Lưu); chữ + cỡ logo lưu bằng nút Lưu.
 */
export default function CompanySettingsCard({ canEdit, onDirtyChange }) {
  const [form] = Form.useForm()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [logoSize, setLogoSize] = useState(76)
  const values = Form.useWatch([], form) || {}

  const apply = useCallback((next) => {
    setData(next)
    form.setFieldsValue(Object.fromEntries(FIELDS.map((field) => [field, next?.[field] || ''])))
    setLogoSize(next?.login_logo_size || next?.logo_size_default || 76)
    setDirty(false)
    if (next?.available) applyCompanyInfo(next)
  }, [form])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      apply(getResponseObject(await api.get('/system/company/')))
    } catch (err) {
      message.error(apiError(err, 'Không tải được thông tin công ty'))
    } finally {
      setLoading(false)
    }
  }, [apply])

  useEffect(() => { load() }, [load])
  useEffect(() => { onDirtyChange?.(dirty) }, [dirty, onDirtyChange])

  const save = async () => {
    setSaving(true)
    try {
      apply(getResponseObject(await api.put('/system/company/', { ...form.getFieldsValue(), login_logo_size: logoSize })))
      message.success('Đã lưu thông tin công ty')
    } catch (err) {
      message.error(apiError(err, 'Không lưu được thông tin công ty'))
    } finally {
      setSaving(false)
    }
  }

  const uploadLogo = async (file) => {
    if (file.size > MAX_BYTES) {
      message.error('Ảnh logo tối đa 2 MB')
      return Upload.LIST_IGNORE
    }
    const body = new FormData()
    body.append('logo', file)
    setUploading(true)
    try {
      const next = getResponseObject(await api.post('/system/company/logo/', body))
      // chỉ đổi phần logo — chữ đang sửa dở trong form giữ nguyên
      setData(next)
      applyCompanyInfo(next)
      message.success('Đã cập nhật logo')
    } catch (err) {
      message.error(apiError(err, 'Không tải được logo lên'))
    } finally {
      setUploading(false)
    }
    return Upload.LIST_IGNORE
  }

  const resetLogo = async () => {
    setUploading(true)
    try {
      const next = getResponseObject(await api.delete('/system/company/logo/'))
      setData(next)
      applyCompanyInfo(next)
      message.success('Đã dùng lại logo mặc định')
    } catch (err) {
      message.error(apiError(err, 'Không gỡ được logo'))
    } finally {
      setUploading(false)
    }
  }

  const logoSrc = useMemo(
    () => (data ? companyLogoUrl({ hasLogo: Boolean(data.logo_url), version: data.version }) : DEFAULT_LOGO),
    [data],
  )
  const unavailable = data && data.available === false
  const defaults = data?.defaults || {}

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} xl={14}>
        <Card
          className="glass"
          loading={loading}
          title={<Space size={8}><ContactsOutlined /><span>Thông tin công ty</span></Space>}
          extra={canEdit ? (
            <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty || unavailable} onClick={save}>
              Lưu
            </Button>
          ) : null}
        >
          {unavailable && (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message="Máy chủ chưa cập nhật CSDL cho tab Liên hệ"
              description="Báo quản trị viên chạy migrate rồi tải lại trang. Báo cáo vẫn dùng thông tin mặc định."
            />
          )}
          <Paragraph type="secondary">
            In ở đầu mọi báo cáo xuất Excel / PDF / In. Người dùng thấy thông tin mới ở lần mở app kế tiếp.
          </Paragraph>
          <Form
            form={form}
            layout="vertical"
            disabled={!canEdit || unavailable}
            onValuesChange={() => setDirty(true)}
          >
            <Form.Item name="name" label="Tên công ty" extra={`Để trống = ${defaults.name || 'tên mặc định'}`}>
              <Input maxLength={200} placeholder={defaults.name} allowClear />
            </Form.Item>
            <Form.Item name="address" label="Địa chỉ" tooltip="Để trống = không in địa chỉ trên báo cáo">
              <Input.TextArea maxLength={300} autoSize={{ minRows: 1, maxRows: 3 }} placeholder="Số nhà, đường, phường / xã, tỉnh / thành phố" />
            </Form.Item>
            <Form.Item name="hotline" label="Hotline" extra={`Để trống = ${defaults.hotline || 'hotline mặc định'}`}>
              <Input maxLength={100} placeholder={defaults.hotline} allowClear />
            </Form.Item>

            <Divider orientation="left" orientationMargin={0} plain>Đầu menu (sidebar)</Divider>
            <Row gutter={16}>
              <Col xs={24} md={16}>
                <Form.Item name="app_title" label="Tên hiển thị trên menu" extra={`Để trống = ${defaults.app_title || 'tên mặc định'} · cũng là tên tab trình duyệt`}>
                  <Input maxLength={100} placeholder={defaults.app_title} allowClear />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item name="app_short" label="Tên viết tắt" tooltip="Hiện khi thu gọn menu">
                  <Input maxLength={12} placeholder={defaults.app_short} allowClear />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item
              name="website"
              label="Website công ty"
              tooltip="Hiện dưới tên menu, bấm để mở. Để trống = không hiện."
            >
              <Input maxLength={200} placeholder="giabaosecurity.vn" allowClear />
            </Form.Item>
            <div className="company-brand-preview" aria-label="Xem trước đầu menu">
              <span className="company-brand-preview__title">{(values.app_title || '').trim() || defaults.app_title}</span>
              {websiteLabel({ website: normalizeWebsite(values.website) }) ? (
                <span className="company-brand-preview__link">{websiteLabel({ website: normalizeWebsite(values.website) })}</span>
              ) : null}
            </div>
          </Form>
          {data?.updated_at && (
            <Text type="secondary" style={{ fontSize: 12 }}>
              Cập nhật {formatTime(data.updated_at)}{data.updated_by ? ` bởi ${data.updated_by}` : ''}.
            </Text>
          )}
        </Card>
      </Col>
      <Col xs={24} xl={10}>
        <Card
          className="glass"
          loading={loading}
          title={<Space size={8}><PictureOutlined /><span>Logo</span></Space>}
          extra={canEdit && dirty ? (
            <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={unavailable} onClick={save}>Lưu</Button>
          ) : null}
        >
          <Paragraph type="secondary">
            Dùng cho trang Đăng nhập, biểu tượng tab trình duyệt và đầu báo cáo.
            PNG nền trong suốt cho đẹp nhất; nhận PNG / JPG / WEBP ≤ 2 MB, tự thu nhỏ còn cạnh dài 512 px.
          </Paragraph>
          <div className="company-logo-preview">
            <div className="company-logo-preview__box company-logo-preview__box--light">
              <img src={logoSrc} alt="Logo trên nền sáng" />
              <span>Báo cáo</span>
            </div>
            <div className="company-logo-preview__box company-logo-preview__box--dark">
              <img
                src={logoSrc}
                alt="Logo trên nền tối"
                style={{ maxHeight: Math.min(logoSize, 160), maxWidth: '100%' }}
              />
              <span>Trang Đăng nhập · {logoSize}px</span>
            </div>
          </div>
          <div className="company-logo-size">
            <Text>Cỡ logo trang Đăng nhập (chiều cao)</Text>
            <Slider
              min={data?.logo_size_range?.[0] || 40}
              max={data?.logo_size_range?.[1] || 200}
              step={2}
              value={logoSize}
              disabled={!canEdit || unavailable}
              tooltip={{ formatter: (v) => `${v}px` }}
              marks={{ [data?.logo_size_default || 76]: 'Mặc định' }}
              onChange={(value) => { setLogoSize(value); setDirty(true) }}
            />
            <Text type="secondary" style={{ fontSize: 12 }}>
              Điện thoại tự thu nhỏ còn 80%. Bấm <b>Lưu</b> để áp dụng.
            </Text>
          </div>
          {canEdit && !unavailable && (
            <Space wrap style={{ marginTop: 16 }}>
              <Upload accept="image/png,image/jpeg,image/webp" beforeUpload={uploadLogo} showUploadList={false} maxCount={1}>
                <Button icon={<UploadOutlined />} loading={uploading}>Tải logo mới</Button>
              </Upload>
              {data?.has_logo && (
                <Popconfirm
                  title="Dùng lại logo mặc định?"
                  description="Logo đã tải lên sẽ bị xóa."
                  okText="Đồng ý"
                  cancelText="Hủy"
                  onConfirm={resetLogo}
                >
                  <Button icon={<UndoOutlined />} disabled={uploading}>Logo mặc định</Button>
                </Popconfirm>
              )}
            </Space>
          )}
          {!data?.has_logo && data && (
            <Text type="secondary" style={{ display: 'block', marginTop: 8, fontSize: 12 }}>Đang dùng logo mặc định.</Text>
          )}
        </Card>
      </Col>
    </Row>
  )
}
