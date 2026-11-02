import { useEffect, useState } from 'react'
import { Button, Card, Checkbox, Col, Form, InputNumber, Row, Select, Switch, Typography, message } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import api from '../../../../utils/api'
import { StatusTag } from '../../../../components/ui'

const { Text } = Typography
const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/**
 * Bật ghi nhận OT, loại ngày được bắt đầu OT, người phụ trách áp dụng (chạy thử), nhắc trong phiên.
 * Một bản duy nhất, có hiệu lực ngay (không theo phiên bản như thông số tính giờ bên dưới).
 * API cũ hr/overtime-review/settings/ — trước đây sửa ở Chấm công → Ngoài giờ → Cài đặt OT.
 */
export default function OperationCard({ onSaved }) {
  const [form] = Form.useForm()
  const [data, setData] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const enabled = Form.useWatch('enabled', form)

  useEffect(() => {
    let alive = true
    api.get('/hr/overtime-review/settings/')
      .then((res) => {
        if (!alive) return
        setData(res.data)
        form.setFieldsValue(res.data.settings)
        setDirty(false)
      })
      .catch((err) => message.error(errorText(err, 'Không tải được phần Bật / áp dụng OT')))
    return () => { alive = false }
  }, [form])

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const res = await api.put('/hr/overtime-review/settings/', { ...values, pilot_lead_ids: values.pilot_lead_ids || [] })
      setData(res.data)
      form.setFieldsValue(res.data.settings)
      setDirty(false)
      message.success(res.data.settings.enabled ? 'Đã lưu — ghi nhận OT đang BẬT' : 'Đã lưu — ghi nhận OT đang TẮT')
      onSaved?.()
    } catch (err) {
      if (!err?.errorFields) message.error(errorText(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  const canEdit = Boolean(data?.can_edit)
  return (
    <Card
      className="glass ot-card"
      title="Bật ghi nhận OT & phạm vi áp dụng"
      loading={!data}
      extra={data ? <StatusTag tone={enabled ? 'success' : 'neutral'}>{enabled ? 'Đang bật' : 'Đang tắt'}</StatusTag> : null}
    >
      <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
        <Row gutter={16}>
          <Col xs={24} md={8}>
            <Form.Item name="enabled" valuePropName="checked" label="Ghi nhận OT bằng phiếu (Telegram + web)"
              extra="Tắt: không hiện nút OT, không nhắc, không tạo phiếu.">
              <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
            </Form.Item>
          </Col>
          <Col xs={24} md={16}>
            <Form.Item label="Được bắt đầu OT vào"
              extra="Giờ hành chính và ngày nghỉ hằng tuần theo «Khung giờ làm việc» bên dưới; ngày lễ theo thẻ Ngày lễ.">
              <Form.Item name="allow_weekday" valuePropName="checked" noStyle>
                <Checkbox>Ngoài giờ ngày làm việc</Checkbox>
              </Form.Item>
              <Form.Item name="allow_rest_day" valuePropName="checked" noStyle>
                <Checkbox>Ngày nghỉ hằng tuần</Checkbox>
              </Form.Item>
              <Form.Item name="allow_holiday" valuePropName="checked" noStyle>
                <Checkbox>Ngày lễ</Checkbox>
              </Form.Item>
            </Form.Item>
          </Col>
          <Col xs={24} md={12}>
            <Form.Item name="pilot_lead_ids" label="Người phụ trách áp dụng"
              extra="Để trống = mọi người phụ trách. Chọn vài người để chạy thử trước.">
              <Select
                mode="multiple"
                allowClear
                showSearch
                optionFilterProp="label"
                placeholder="Tất cả người phụ trách"
                options={(data?.lead_options || []).map((person) => ({
                  value: person.id,
                  label: person.department ? `${person.name} · ${person.department}` : person.name,
                }))}
              />
            </Form.Item>
          </Col>
          <Col xs={12} md={6}>
            <Form.Item name="remind_idle_hours" label="Nhắc khi phiên không có ảnh / ghi chú sau" rules={[{ required: true }]}>
              <InputNumber min={1} max={24} addonAfter="giờ" style={{ width: '100%' }} />
            </Form.Item>
          </Col>
          <Col xs={12} md={6}>
            <Form.Item name="long_session_hours" label="Gắn cờ phiên dài hơn" rules={[{ required: true }]}>
              <InputNumber min={4} max={48} addonAfter="giờ" style={{ width: '100%' }} />
            </Form.Item>
          </Col>
        </Row>
      </Form>
      {canEdit ? (
        <div className="ot-card__actions">
          <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>Lưu</Button>
          {dirty ? <Text type="warning">Có thay đổi chưa lưu</Text> : null}
        </div>
      ) : null}
    </Card>
  )
}
