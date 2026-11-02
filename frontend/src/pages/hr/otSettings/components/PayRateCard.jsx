import { useEffect, useState } from 'react'
import { Button, Card, Col, DatePicker, Form, InputNumber, Row, Space, Typography, message } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../../../utils/api'
import { StatusTag } from '../../../../components/ui'
import { defaultEffective, disablePastDays, formatDay, payToForm } from '../otSettingsModel'

const { Text } = Typography

/** Hệ số lương OT (đặc tả 11.7) — chỉ quyền «Sửa hệ số lương» (Nhân sự / Kế toán). */
export default function PayRateCard({ data, canEdit, onSaved }) {
  const [form] = Form.useForm()
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const current = data?.pay?.current

  useEffect(() => {
    if (!current) return
    form.setFieldsValue({ ...payToForm(current), effective_from: defaultEffective() })
    setDirty(false)
  }, [current, form])

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const response = await api.post('/hr/ot-settings/pay/', {
        ...values,
        effective_from: values.effective_from.format('YYYY-MM-DD'),
      })
      setDirty(false)
      message.success('Đã lưu hệ số lương OT')
      onSaved(getResponseObject(response))
    } catch (error) {
      if (!error?.errorFields) message.error(error?.response?.data?.detail || 'Không lưu được hệ số lương')
    } finally {
      setSaving(false)
    }
  }

  const upcoming = data?.pay?.upcoming || []
  const rate = (name, label, extra) => (
    <Col xs={12} md={6}>
      <Form.Item name={name} label={label} extra={extra}>
        <InputNumber min={0} max={name === 'night_allowance_percent' ? 300 : 10} step={0.1} style={{ width: '100%' }}
          addonAfter={name === 'night_allowance_percent' ? '%' : '×'} />
      </Form.Item>
    </Col>
  )

  return (
    <Card className="glass ot-card" title="Hệ số lương"
      extra={canEdit ? null : <StatusTag tone="neutral">Chỉ Nhân sự / Kế toán sửa</StatusTag>}>
      <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
        <Row gutter={12}>
          {rate('weekday_rate', 'Ngày thường')}
          {rate('rest_day_rate', 'Ngày nghỉ hằng tuần')}
          {rate('holiday_rate', 'Ngày lễ', 'Đối chiếu BLLĐ 2019, Điều 98')}
          {rate('night_allowance_percent', 'Phụ cấp giờ đêm', 'Nghị định 145/2020/NĐ-CP')}
        </Row>
        <Text type="secondary">
          Đang áp dụng {current?.saved ? `từ ${formatDay(current.effective_from)}` : 'giá trị mặc định'}
          {upcoming.length ? ` · đã lên lịch: ${upcoming.map((row) => formatDay(row.effective_from)).join(', ')}` : ''}.
        </Text>
        {canEdit ? (
          <Space wrap align="end" size={12} style={{ marginTop: 12 }}>
            <Form.Item name="effective_from" label="Áp dụng từ ngày" rules={[{ required: true, message: 'Chọn ngày' }]} style={{ marginBottom: 0 }}>
              <DatePicker format="DD/MM/YYYY" disabledDate={disablePastDays} allowClear={false} />
            </Form.Item>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>Lưu hệ số</Button>
          </Space>
        ) : null}
      </Form>
    </Card>
  )
}
