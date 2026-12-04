import { useState } from 'react'
import { Button, Card, Col, Form, Row, Select, Space, Switch, TimePicker, Typography, message } from 'antd'
import { SaveOutlined, SendOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import { StatusTag } from '../../components/ui'
import { Section, WORK_KINDS, errorText, useTabForm } from './shared'
import CleanupCard from './CleanupCard'

const { Text } = Typography

const toForm = (settings) => {
  const parsed = dayjs(settings.send_time || '06:30', 'HH:mm')
  const values = {
    is_active: settings.is_active,
    send_time: parsed.isValid() ? parsed : dayjs('06:30', 'HH:mm'),
    send_target: settings.send_target || 'today',
  }
  WORK_KINDS.forEach(({ notify, immediate }) => {
    values[notify] = settings[notify]
    values[immediate] = settings[immediate]
  })
  return values
}

/** Tab Gửi việc: lịch gửi + bảng loại việc × (gửi tin, gửi ngay khi lưu, nút trên tin). */
export default function DeliveryTab({ settings, canEdit, onSave, onDirtyChange }) {
  const { form, dirty, setDirty, reset } = useTabForm({ settings, toForm, onDirtyChange })
  const [saving, setSaving] = useState(false)
  const kinds = Form.useWatch([], form) || {}

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const next = await onSave({ ...values, send_time: values.send_time ? values.send_time.format('HH:mm') : '06:30' })
      reset(next)
      message.success('Đã lưu cài đặt gửi việc')
    } catch (error) {
      if (!error?.errorFields) message.error(errorText(error, 'Không lưu được cài đặt'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
    <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
      <Card
        className="glass"
        title={(
          <Space size={8} wrap>
            <SendOutlined />
            <span>Gửi việc cho nhân viên</span>
            {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
          </Space>
        )}
        extra={canEdit ? (
          <Space size={8}>
            {dirty ? <Button size="small" onClick={() => reset()}>Hoàn tác</Button> : null}
            <Button size="small" type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
              Lưu
            </Button>
          </Space>
        ) : null}
      >
        <Section title="Lịch gửi theo giờ">
          <Row gutter={[16, 0]}>
            <Col xs={24} sm={8}>
              <Form.Item name="is_active" label="Bật bot gửi tin" valuePropName="checked"
                tooltip="Áp dụng cho cả Telegram và Zalo. Tắt = không gửi tin nào (kể cả gửi ngay, giám sát).">
                <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
              </Form.Item>
            </Col>
            <Col xs={12} sm={8}>
              <Form.Item name="send_time" label="Giờ gửi" rules={[{ required: true, message: 'Chọn giờ' }]}>
                <TimePicker format="HH:mm" minuteStep={5} style={{ width: '100%' }} allowClear={false} />
              </Form.Item>
            </Col>
            <Col xs={12} sm={8}>
              <Form.Item name="send_target" label="Gửi việc của">
                <Select options={[{ value: 'today', label: 'Hôm nay' }, { value: 'tomorrow', label: 'Ngày mai' }]} />
              </Form.Item>
            </Col>
          </Row>
        </Section>

        <Section title="Theo loại việc">
          <Text type="secondary" className="tg-intro">
            Tin theo giờ gồm việc chưa hoàn thành có người trên lưới phân công đúng ngày gửi.
            Gửi ngay = khi thêm người / ngày vào lưới. Người phụ trách nhận tin kèm nút cập nhật.
          </Text>
          <div className="tg-matrix" role="table" aria-label="Loại việc">
            <div className="tg-matrix-row tg-matrix-head" role="row">
              <span role="columnheader">Loại việc</span>
              <span role="columnheader">Gửi tin</span>
              <span role="columnheader">Gửi ngay khi lưu</span>
              <span role="columnheader">Nút trên tin</span>
            </div>
            {WORK_KINDS.map((item) => (
              <div className="tg-matrix-row" role="row" key={item.kind}>
                <span className="tg-matrix-kind" role="cell">{item.label}</span>
                <span role="cell" data-label="Gửi tin">
                  <Form.Item name={item.notify} valuePropName="checked" noStyle>
                    <Switch size="small" />
                  </Form.Item>
                </span>
                <span role="cell" data-label="Gửi ngay khi lưu">
                  <Form.Item name={item.immediate} valuePropName="checked" noStyle>
                    <Switch size="small" disabled={!canEdit || !kinds[item.notify]} />
                  </Form.Item>
                </span>
                <span role="cell" data-label="Nút trên tin" className="tg-setting-desc">{item.buttons}</span>
              </div>
            ))}
          </div>
        </Section>
      </Card>
    </Form>
    <CleanupCard canEdit={canEdit} />
    </>
  )
}
