import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Col, Form, Input, Modal, Row, Space, Typography, message } from 'antd'
import { ApiOutlined, DeleteOutlined, LinkOutlined, RobotOutlined, SaveOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'
import CleanupCard from './CleanupCard'
import { ChannelGuide, KV, errorText, formatTime, fromNow, useTabForm } from './shared'

const { Text } = Typography

const toForm = () => ({ bot_token: '' })

const confirm = (options) => new Promise((resolve) => {
  Modal.confirm({ ...options, onOk: () => resolve(true), onCancel: () => resolve(false) })
})

const GUIDE = [
  <>Trên Telegram, nhắn <b>@BotFather</b> → <b>/newbot</b> → đặt tên, nhận token dạng <Text code>123456:ABC…</Text>.</>,
  <>Dán token vào ô <b>Token bot</b> bên dưới, bấm <b>Lưu</b> rồi <b>Kiểm tra bot</b>.</>,
  <>Liên kết nhân viên: Nhân sự → sửa hồ sơ → <b>Liên kết Telegram</b> → nhân viên mở link và bấm <b>Start</b>.</>,
  <>Bật <b>Kênh Telegram</b> và lịch gửi ở mục <b>Gửi việc</b>. Mỗi bot chỉ một nơi nhận lượt bấm — máy test phải dùng bot riêng.</>,
]

/**
 * Mục Kênh Telegram: hướng dẫn · Kết nối bot (token, Kiểm tra, Xóa token) | Nhận lượt bấm (webhook / long polling)
 * · Tự dọn tin. Địa chỉ ứng dụng (link trong tin của cả hai kênh) nằm ở mục Gửi việc. Token không bao giờ trả về
 * giao diện (chỉ bản che); đổi / xóa token phải xác nhận vì nhân viên đã liên kết bot cũ phải Start lại bot mới.
 * Chỉ quyền Sửa thấy ô nhập và các nút.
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
    else setWebhook(null)
  }, [settings?.bot_token_set, settings?.bot_username, loadWebhook])

  const save = async () => {
    try {
      const values = await form.validateFields()
      const token = (values.bot_token || '').trim()
      if (!token) {
        reset()
        return
      }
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
      setSaving(true)
      const next = await onSave({ bot_token: token })
      reset(next)
      if (next?.token_changed) {
        Modal.warning({
          title: 'Đã đổi bot Telegram',
          content: `Bấm «Kiểm tra bot» để lấy tên bot mới. ${next.linked_count || 0} nhân viên cần liên kết lại ở trang Nhân viên.`,
        })
      } else {
        message.success('Đã lưu token bot')
      }
    } catch (error) {
      if (!error?.errorFields) message.error(errorText(error, 'Không lưu được token bot'))
    } finally {
      setSaving(false)
    }
  }

  const removeToken = async () => {
    const ok = await confirm({
      title: 'Xóa token bot Telegram?',
      content: 'Webhook của bot tắt, bot ngừng gửi và nhận tin Telegram cho tới khi nhập token mới. '
        + 'Nhân viên có Zalo vẫn nhận tin qua Zalo. Nhập lại đúng bot cũ thì không phải liên kết lại.',
      okText: 'Xóa token',
      okButtonProps: { danger: true },
      cancelText: 'Hủy',
    })
    if (!ok) return
    setSaving(true)
    try {
      const next = await onSave({ clear_token: true })
      reset(next)
      message.success('Đã xóa token bot Telegram')
    } catch (error) {
      message.error(errorText(error, 'Không xóa được token'))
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

  const tokenSet = Boolean(settings?.bot_token_set)
  const botTag = settings?.bot_ok
    ? <StatusTag tone="success">{settings?.bot_username ? `@${settings.bot_username}` : 'Đã kết nối'}</StatusTag>
    : <StatusTag tone={tokenSet ? 'warning' : 'neutral'}>{tokenSet ? 'Chưa kiểm tra' : 'Chưa có token'}</StatusTag>

  const receiveTag = () => {
    if (!tokenSet) return <StatusTag tone="neutral">Chưa có bot</StatusTag>
    if (!webhook) return <StatusTag tone="neutral">Chưa rõ</StatusTag>
    if (webhook.active) return <StatusTag tone="success">Webhook</StatusTag>
    if (webhook.url) return <StatusTag tone="danger">Webhook sai địa chỉ</StatusTag>
    return <StatusTag tone="info">Long polling</StatusTag>
  }

  return (
    <div className="tg-stack">
      <ChannelGuide title="Cách thiết lập bot Telegram" steps={GUIDE} defaultOpen={!settings?.bot_ok} />

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
            <Card
              className="glass tg-fill"
              title={(
                <Space size={8} wrap>
                  <RobotOutlined />
                  <span>Kết nối bot</span>
                  {botTag}
                  {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
                </Space>
              )}
            >
              <KV label="Bot">{settings?.bot_username ? `@${settings.bot_username}` : '—'}</KV>
              <KV label="Token">{tokenSet ? <Text code>{settings.bot_token_masked}</Text> : 'Chưa có'}</KV>
              <KV label="Kiểm tra lần cuối">{formatTime(settings?.bot_checked_at)}</KV>
              {canEdit ? (
                <>
                  <Form.Item
                    name="bot_token"
                    label={tokenSet ? 'Đổi token bot' : 'Token bot'}
                    className="tg-token-input"
                    tooltip="Lấy từ BotFather. Để trống nếu không đổi. Token được mã hóa và không bao giờ hiện lại."
                    rules={[{ pattern: /^$|^\d+:[A-Za-z0-9_-]+$/, message: 'Token dạng 123456:ABC…' }]}
                  >
                    <Input.Password placeholder="123456:ABC..." autoComplete="new-password" visibilityToggle={false} />
                  </Form.Item>
                  <div className="tg-card-actions">
                    {tokenSet ? (
                      <Button danger icon={<DeleteOutlined />} disabled={saving} onClick={removeToken}>Xóa token</Button>
                    ) : <span />}
                    <Space size={8} wrap>
                      <Button icon={<ApiOutlined />} loading={checking} disabled={!tokenSet || dirty} onClick={checkBot}>
                        Kiểm tra bot
                      </Button>
                      <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
                        Lưu
                      </Button>
                    </Space>
                  </div>
                </>
              ) : null}
            </Card>
          </Form>
        </Col>

        <Col xs={24} xl={12}>
          <Card
            className="glass tg-fill"
            title={<Space size={8} wrap><LinkOutlined /><span>Nhận lượt bấm & /start</span>{receiveTag()}</Space>}
          >
            {tokenSet ? (
              <>
                <KV label="Cách nhận">
                  {webhook?.active || webhook?.url ? 'Webhook — Telegram gọi thẳng về máy chủ qua https' : 'Long polling — container telegram-poller tự hỏi Telegram'}
                </KV>
                {webhook?.url ? (
                  <>
                    <KV label="Địa chỉ webhook"><Text code className="tg-break">{webhook.url}</Text></KV>
                    <KV label="Đang chờ">{webhook.pending_update_count} update</KV>
                  </>
                ) : null}
                {webhook?.last_error_message ? (
                  <Alert type="error" showIcon style={{ marginTop: 8 }}
                    message={`Lỗi gần nhất: ${webhook.last_error_message}`}
                    description={`${formatTime(webhook.last_error_at)} (${fromNow(webhook.last_error_at)})`} />
                ) : null}
                <Text type="secondary" className="tg-note">
                  <b>Long polling</b> (mặc định): phản hồi ~1 giây, không cần địa chỉ công khai.
                  {' '}<b>Webhook</b>: cần «Địa chỉ ứng dụng» https ở mục Gửi việc.
                </Text>
                {canEdit ? (
                  <div className="tg-card-actions">
                    <span />
                    {webhook?.active || webhook?.url
                      ? <Button loading={webhookBusy} onClick={() => changeWebhook('delete')}>Tắt webhook</Button>
                      : <Button type="primary" ghost loading={webhookBusy} onClick={() => changeWebhook('set')}>Bật webhook</Button>}
                  </div>
                ) : null}
              </>
            ) : (
              <Text type="secondary">Lưu token bot trước, sau đó chọn cách nhận lượt bấm.</Text>
            )}
          </Card>
        </Col>
      </Row>

      <CleanupCard canEdit={canEdit} />
    </div>
  )
}
