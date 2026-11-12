import { useEffect, useState } from 'react'
import { Col, Form, Input, InputNumber, Modal, Radio, Row, Segmented, Select, message } from 'antd'
import api, { getResponseObject } from '../../../utils/api'
import LoginThemePreview from './LoginThemePreview'

const apiError = (err, fallback) => err?.response?.data?.detail || fallback

const EMPTY = {
  name: '', calendar: 'solar', day: 1, month: 1, repeat: 'yearly', year: new Date().getFullYear(),
  span_days: 1, days_before: 3, days_after: 0, decor: 'festive', greeting: '',
}

/**
 * Thêm / sửa chủ đề riêng (tên, ngày dương / âm, hằng năm hoặc một năm, số ngày, hình trang trí, lời chào).
 * Thêm = POST /system/login-theme/themes/; sửa = PUT /system/login-theme/ với một chủ đề.
 * Ảnh nền tải ở bảng sau khi đã tạo.
 */
export default function CustomThemeModal({ open, theme, decors, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const values = Form.useWatch([], form) || {}

  useEffect(() => {
    if (!open) return
    form.setFieldsValue(theme ? {
      ...EMPTY,
      ...theme,
      repeat: theme.year ? 'once' : 'yearly',
      year: theme.year || EMPTY.year,
    } : EMPTY)
  }, [open, theme, form])

  const submit = async () => {
    const data = await form.validateFields()
    const body = { ...data, year: data.repeat === 'once' ? data.year : null }
    delete body.repeat
    setSaving(true)
    try {
      const response = theme
        ? await api.put('/system/login-theme/', { themes: [{ key: theme.key, ...body }] })
        : await api.post('/system/login-theme/themes/', body)
      onSaved(getResponseObject(response))
      message.success(theme ? 'Đã lưu chủ đề' : 'Đã thêm chủ đề')
    } catch (err) {
      message.error(apiError(err, 'Không lưu được chủ đề'))
    } finally {
      setSaving(false)
    }
  }

  const lunar = values.calendar === 'lunar'

  return (
    <Modal
      open={open}
      title={theme ? `Sửa chủ đề: ${theme.name}` : 'Thêm chủ đề'}
      okText={theme ? 'Lưu' : 'Thêm'}
      cancelText="Hủy"
      confirmLoading={saving}
      onOk={submit}
      onCancel={onClose}
      width={880}
      forceRender
    >
      <Row gutter={[16, 0]}>
        <Col xs={24} md={12}>
          <Form form={form} layout="vertical" initialValues={EMPTY}>
            <Form.Item name="name" label="Tên chủ đề" rules={[{ required: true, whitespace: true, message: 'Nhập tên chủ đề' }]}>
              <Input maxLength={100} placeholder="Ví dụ: Kỷ niệm 15 năm thành lập" />
            </Form.Item>
            <Form.Item name="calendar" label="Lịch">
              <Segmented options={[{ value: 'solar', label: 'Dương lịch' }, { value: 'lunar', label: 'Âm lịch' }]} />
            </Form.Item>
            <Row gutter={12}>
              <Col span={8}>
                <Form.Item name="day" label="Ngày" rules={[{ required: true, message: 'Nhập ngày' }]}>
                  <InputNumber min={1} max={lunar ? 30 : 31} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="month" label="Tháng" rules={[{ required: true, message: 'Nhập tháng' }]}>
                  <InputNumber min={1} max={12} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={8}>
                <Form.Item name="span_days" label="Số ngày lễ" tooltip="Dịp kéo dài mấy ngày (ví dụ Tết 3 ngày)">
                  <InputNumber min={1} max={15} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="repeat" label="Lặp lại">
              <Radio.Group>
                <Radio value="yearly">Hằng năm</Radio>
                <Radio value="once">Chỉ một năm</Radio>
              </Radio.Group>
            </Form.Item>
            {values.repeat === 'once' && (
              <Form.Item name="year" label="Năm" rules={[{ required: true, message: 'Nhập năm' }]}>
                <InputNumber min={2000} max={2100} style={{ width: '100%' }} />
              </Form.Item>
            )}
            <Row gutter={12}>
              <Col span={12}>
                <Form.Item name="days_before" label="Hiện trước (ngày)">
                  <InputNumber min={0} max={60} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="days_after" label="Hiện sau (ngày)">
                  <InputNumber min={0} max={60} style={{ width: '100%' }} />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="decor" label="Hình trang trí">
              <Select options={decors} />
            </Form.Item>
            <Form.Item name="greeting" label="Lời chào">
              <Input maxLength={150} placeholder="Hiện dưới logo trang Đăng nhập" />
            </Form.Item>
          </Form>
        </Col>
        <Col xs={24} md={12}>
          <div style={{ position: 'sticky', top: 0 }}>
            <LoginThemePreview theme={{ decor: values.decor || 'festive', greeting: values.greeting, image_url: theme?.image_url }} />
          </div>
        </Col>
      </Row>
    </Modal>
  )
}
