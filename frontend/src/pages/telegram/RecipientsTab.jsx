import { useState } from 'react'
import { Button, Card, Col, Form, InputNumber, Row, Select, Space, Typography, message } from 'antd'
import { AlertOutlined, SaveOutlined, SendOutlined, TeamOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'
import WatchersCard from './WatchersCard'
import { Section, SettingSwitch, errorText, useTabForm } from './shared'

const { Text } = Typography

const FIELDS = [
  'notify_lead', 'notify_executor', 'notify_on_change', 'notify_warehouse', 'warehouse_reminder',
  'alert_enabled', 'alert_disk_percent', 'alert_user_ids',
]

const toForm = (settings) => Object.fromEntries(FIELDS.map((key) => [key, settings[key]]))

/** Tab Người nhận: ai nhận tin việc, người giám sát, cảnh báo hệ thống, công cụ - dụng cụ. */
export default function RecipientsTab({ settings, canEdit, onSave, onDirtyChange, onLogsChanged }) {
  const { form, dirty, setDirty, reset } = useTabForm({ settings, toForm, onDirtyChange })
  const [saving, setSaving] = useState(false)
  const [alertTesting, setAlertTesting] = useState(false)

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const next = await onSave(values)
      reset(next)
      message.success('Đã lưu người nhận')
    } catch (error) {
      if (!error?.errorFields) message.error(errorText(error, 'Không lưu được người nhận'))
    } finally {
      setSaving(false)
    }
  }

  const testAlert = async () => {
    if (dirty) {
      message.warning('Lưu thay đổi trước khi gửi thử cảnh báo')
      return
    }
    setAlertTesting(true)
    try {
      const response = await api.post('/system/telegram/alert-test/')
      message.success(`Đã gửi tin thử cho ${getResponseObject(response)?.sent || 0} người`)
      onLogsChanged?.()
    } catch (error) {
      message.error(errorText(error, 'Không gửi được tin thử'))
    } finally {
      setAlertTesting(false)
    }
  }

  const alertOptions = (settings?.alert_candidates || []).map((user) => ({
    value: user.id,
    label: user.username ? `${user.name} (@${user.username})` : user.name,
  }))

  return (
    <div className="tg-stack">
      <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
        <Card
          className="glass"
          title={(
            <Space size={8} wrap>
              <TeamOutlined />
              <span>Người nhận tin việc</span>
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
          <Row gutter={[24, 0]}>
            <Col xs={24} lg={12}>
              <Section title="Theo vai trò trên phiếu">
                <SettingSwitch name="notify_lead" label="Người phụ trách"
                  desc="Nhận việc mình phụ trách, kèm nút Đang làm / Hoàn thành (dự án: tiến độ)." />
                <SettingSwitch name="notify_executor" label="Người thực hiện"
                  desc="Nhận việc được phân trong ngày, link mở Bảng công việc." />
                <SettingSwitch name="notify_on_change" label="Đổi ca hoặc rút khỏi lưới"
                  desc="Báo người bị đổi ca hoặc rút khỏi phân công; người phụ trách nhận tin ai được thêm / rút / đổi ca trên lưới." />
              </Section>
              <Section title="Công cụ - Dụng cụ">
                <SettingSwitch name="notify_warehouse" label="Mượn / trả công cụ - dụng cụ"
                  desc="Người mượn nhận tin khi xuất kho, nhận trả, gia hạn, chuyển thiết bị." />
                <SettingSwitch name="warehouse_reminder" label="Nhắc trả công cụ - dụng cụ hằng ngày"
                  desc="Từ giờ gửi việc, tối đa một tin nhắc mỗi ngày cho người có thiết bị quá hạn (cần bật mục trên)." />
              </Section>
            </Col>
            <Col xs={24} lg={12}>
              <Section
                title={<Space size={6}><AlertOutlined />Cảnh báo hệ thống</Space>}
                extra={canEdit ? (
                  <Button size="small" icon={<SendOutlined />} loading={alertTesting} disabled={!settings?.alert_enabled}
                    onClick={testAlert}>
                    Gửi thử
                  </Button>
                ) : null}
              >
                <Text type="secondary" className="tg-intro">
                  Backup lỗi / trễ / treo, tác vụ nền ngừng, ổ đĩa sắp đầy, Redis, Google Drive.
                </Text>
                <SettingSwitch name="alert_enabled" label="Gửi cảnh báo hệ thống" />
                <Form.Item name="alert_disk_percent" label="Ngưỡng ổ đĩa (%)"
                  rules={[{ type: 'number', min: 50, max: 99, message: 'Từ 50 đến 99' }]}>
                  <InputNumber min={50} max={99} style={{ width: 140 }} />
                </Form.Item>
                {canEdit ? (
                  <Form.Item name="alert_user_ids" label="Người nhận cảnh báo"
                    tooltip="Chỉ hiện nhân viên đang làm việc và đã liên kết Telegram." style={{ marginBottom: 0 }}>
                    <Select mode="multiple" allowClear showSearch optionFilterProp="label"
                      placeholder="Chọn người nhận cảnh báo" options={alertOptions}
                      notFoundContent="Chưa có ai liên kết Telegram" />
                  </Form.Item>
                ) : (
                  <Form.Item label="Người nhận cảnh báo" style={{ marginBottom: 0 }}>
                    <Text>{(settings?.alert_recipients || []).join(', ') || 'Chưa chọn'}</Text>
                  </Form.Item>
                )}
              </Section>
            </Col>
          </Row>
        </Card>
      </Form>

      <WatchersCard canEdit={canEdit} />
    </div>
  )
}
