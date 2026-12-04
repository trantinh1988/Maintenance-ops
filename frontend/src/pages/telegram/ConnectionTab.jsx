import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Descriptions, Form, Input, Modal, Space, Typography, message } from 'antd'
import { ApiOutlined, LinkOutlined, RobotOutlined, SaveOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'
import { Section, errorText, formatTime, useTabForm } from './shared'

const { Text } = Typography

const toForm = (settings) => ({ bot_token: '', app_base_url: settings.app_base_url || '' })

const confirm = (options) => new Promise((resolve) => {
  Modal.confirm({ ...options, onOk: () => resolve(true), onCancel: () => resolve(false) })
})

/**
 * Tab Kết nối bot. Token không bao giờ trả về giao diện (chỉ bản che); đổi token phải xác nhận vì
 * nhân viên đã liên kết bot cũ phải Start lại bot mới. Chỉ quyền Sửa thấy ô nhập.
 */
export default function ConnectionTab({ settings, canEdit, onSave, onReload, onDirtyChange }) {
  const { form, dirty, setDirty, reset } = useTabForm({ settings, toForm, onDirtyChange })
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [webhook, setWebhook] = useState(null)
  const [webhookBusy, setWebhookBusy] = useState(false)

  const loadWebhook = useCallback(async () => {
    try {
      const response = await api.get('/system/telegram/webhook/')
      setWebhook(getResponseObject(response))
    } catch {
      setWebhook(null)
    }
  }, [])

  useEffect(() => {
    if (settings?.bot_token_set) loadWebhook()
  }, [settings?.bot_token_set, settings?.bot_username, loadWebhook])

  const save = async () => {
    try {
      const values = await form.validateFields()
      const payload = { app_base_url: (values.app_base_url || '').trim() }
      const token = (values.bot_token || '').trim()
      if (token) {
        const ok = await confirm({
          title: settings?.bot_token_set ? 'Đổi sang bot khác?' : 'Lưu token bot?',
          content: settings?.bot_token_set
            ? `Webhook của bot cũ sẽ tắt. ${settings?.linked_count || 0} nhân viên đang liên kết bot cũ phải bấm Start với bot mới mới nhận được tin.`
            : 'Sau khi lưu, bấm «Kiểm tra bot» để lấy tên bot.',
          okText: 'Lưu token',
          okButtonProps: { danger: Boolean(settings?.bot_token_set) },
          cancelText: 'Hủy',
        })
        if (!ok) return
        payload.bot_token = token
      }
      setSaving(true)
      const next = await onSave(payload)
      reset(next)
      if (next?.token_changed) {
        Modal.warning({
          title: 'Đã đổi bot Telegram',
          content: `Bấm «Kiểm tra bot» để lấy tên bot mới. ${next.linked_count || 0} nhân viên cần liên kết lại ở trang Nhân viên.`,
        })
      } else {
        message.success('Đã lưu kết nối bot')
      }
    } catch (error) {
      if (!error?.errorFields) message.error(errorText(error, 'Không lưu được kết nối bot'))
    } finally {
      setSaving(false)
    }
  }

  const checkBot = async () => {
    setChecking(true)
    try {
      const response = await api.post('/system/telegram/check/')
      const data = getResponseObject(response)
      message.success(data?.bot_username ? `Đã kết nối @${data.bot_username}` : 'Đã kết nối bot')
    } catch (error) {
      message.error(errorText(error, 'Không kết nối được bot'))
    } finally {
      setChecking(false)
      onReload?.()
    }
  }

  const changeWebhook = async (action) => {
    if (dirty) {
      message.warning('Có thay đổi chưa lưu. Bấm Lưu trước.')
      return
    }
    const ok = await confirm(action === 'set'
      ? {
        title: 'Bật webhook?',
        content: `Telegram sẽ gửi lượt bấm về ${webhook?.expected_url || 'địa chỉ ứng dụng'}. Máy chủ ở địa chỉ đó phải chạy bản có webhook (hệ thống tự kiểm tra trước khi bật).`,
        okText: 'Bật webhook',
        cancelText: 'Hủy',
      }
      : {
        title: 'Tắt webhook?',
        content: 'Bot chuyển sang tự hỏi Telegram (long polling qua telegram-poller). Lượt bấm đang chờ được giữ lại.',
        okText: 'Tắt webhook',
        cancelText: 'Hủy',
      })
    if (!ok) return
    setWebhookBusy(true)
    try {
      const response = await api.post('/system/telegram/webhook/', { action })
      setWebhook(getResponseObject(response))
      message.success(action === 'set' ? 'Đã bật webhook' : 'Đã tắt webhook')
    } catch (error) {
      message.error(errorText(error, 'Không đổi được webhook'))
    } finally {
      setWebhookBusy(false)
    }
  }

  const webhookTag = () => {
    if (!webhook) return <StatusTag tone="neutral">Chưa rõ</StatusTag>
    if (webhook.active) return <StatusTag tone="success">Webhook</StatusTag>
    if (webhook.url) return <StatusTag tone="danger">Webhook sai địa chỉ</StatusTag>
    return <StatusTag tone="info">Long polling</StatusTag>
  }

  return (
    <div className="tg-stack">
      <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
        <Card
          className="glass"
          title={(
            <Space size={8} wrap>
              <RobotOutlined />
              <span>Bot Telegram</span>
              {settings?.bot_ok
                ? <StatusTag tone="success">{settings?.bot_username ? `@${settings.bot_username}` : 'Đã kết nối'}</StatusTag>
                : <StatusTag tone="warning">{settings?.bot_token_set ? 'Chưa kiểm tra' : 'Chưa có token'}</StatusTag>}
              {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
            </Space>
          )}
          extra={canEdit ? (
            <Space size={8}>
              <Button size="small" icon={<ApiOutlined />} loading={checking} disabled={!settings?.bot_token_set || dirty}
                onClick={checkBot}>
                Kiểm tra bot
              </Button>
              <Button size="small" type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
                Lưu
              </Button>
            </Space>
          ) : null}
        >
          <Descriptions size="small" column={{ xs: 1, sm: 2 }} className="tg-desc">
            <Descriptions.Item label="Token">{settings?.bot_token_set ? settings.bot_token_masked : 'Chưa có'}</Descriptions.Item>
            <Descriptions.Item label="Kiểm tra lần cuối">{formatTime(settings?.bot_checked_at)}</Descriptions.Item>
          </Descriptions>
          {canEdit ? (
            <Form.Item
              name="bot_token"
              label={settings?.bot_token_set ? 'Đổi token bot' : 'Token bot'}
              tooltip="Lấy từ BotFather. Để trống nếu không đổi. Token được mã hóa và không bao giờ hiện lại."
              rules={[{ pattern: /^$|^\d+:[A-Za-z0-9_-]+$/, message: 'Token dạng 123456:ABC…' }]}
            >
              <Input.Password placeholder="123456:ABC..." autoComplete="new-password" visibilityToggle={false} />
            </Form.Item>
          ) : null}
          <Form.Item
            name="app_base_url"
            label="Địa chỉ ứng dụng trong tin"
            tooltip="Địa chỉ gốc, ví dụ https://baotri.congty.vn. Nhân viên mở link trong tin bằng địa chỉ này; webhook cũng dùng địa chỉ này."
            rules={[{ pattern: /^$|^https?:\/\/[^\s/?#@]+\/?$/, message: 'Chỉ nhập http(s)://tên-miền, không kèm đường dẫn' }]}
            style={{ marginBottom: 0 }}
          >
            <Input placeholder="https://" />
          </Form.Item>
        </Card>
      </Form>

      {settings?.bot_token_set ? (
        <Card
          className="glass"
          title={<Space size={8} wrap><LinkOutlined /><span>Nhận lượt bấm và lệnh /start</span>{webhookTag()}</Space>}
          extra={canEdit ? (
            webhook?.active || webhook?.url
              ? <Button size="small" loading={webhookBusy} onClick={() => changeWebhook('delete')}>Tắt webhook</Button>
              : <Button size="small" type="primary" ghost loading={webhookBusy} onClick={() => changeWebhook('set')}>Bật webhook</Button>
          ) : null}
        >
          <Section title="Hai cách nhận">
            <Text type="secondary">
              <b>Long polling</b> (mặc định): container telegram-poller giữ kết nối tới Telegram, phản hồi ~1 giây, không cần địa chỉ công khai.
              {' '}<b>Webhook</b>: Telegram gọi thẳng về máy chủ qua https. Mỗi bot chỉ một nơi nhận — máy test phải dùng bot riêng.
            </Text>
          </Section>
          {webhook?.url ? (
            <Descriptions size="small" column={1} className="tg-desc">
              <Descriptions.Item label="Địa chỉ webhook">{webhook.url}</Descriptions.Item>
              <Descriptions.Item label="Đang chờ">{webhook.pending_update_count} update</Descriptions.Item>
            </Descriptions>
          ) : null}
          {webhook?.last_error_message ? (
            <Alert type="error" showIcon style={{ marginTop: 8 }}
              message={`Lỗi gần nhất: ${webhook.last_error_message}`}
              description={formatTime(webhook.last_error_at)} />
          ) : null}
        </Card>
      ) : null}
    </div>
  )
}
