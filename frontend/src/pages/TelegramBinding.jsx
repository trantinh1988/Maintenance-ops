import { useEffect, useState } from 'react'
import { Button, Card, Form, Input, message, Space, Typography, Alert } from 'antd'
import { CopyOutlined, LinkOutlined, ReloadOutlined } from '@ant-design/icons'
import api from '../utils/api'

export default function TelegramBinding() {
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [me, setMe] = useState(null)
  const [link, setLink] = useState('')

  const loadMe = async () => {
    try {
      setLoading(true)
      const res = await api.get('/users/me/')
      setMe(res?.data || null)
    } catch (e) {
      message.error(e.response?.data?.detail || e.message || 'Không tải được thông tin người dùng')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadMe()
  }, [])

  const onGenerate = async () => {
    try {
      setGenerating(true)
      const res = await api.post('/telegram/generate-token/', {})
      const newLink = res?.data?.link || ''
      setLink(newLink)
      message.success('Đã tạo link liên kết Telegram. Mở link để hoàn tất.')
    } catch (e) {
      message.error(e.response?.data?.detail || e.message || 'Tạo link thất bại')
    } finally {
      setGenerating(false)
    }
  }

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(link || '')
      message.success('Đã copy link')
    } catch {
      message.error('Không thể copy tự động. Vui lòng copy thủ công.')
    }
  }

  const chatId = me?.telegram_chat_id
  const isLinked = chatId !== null && chatId !== undefined

  return (
    <div style={{ padding: 24, maxWidth: 860 }}>
      <Card
        title={
          <Space>
            <LinkOutlined />
            Liên kết Telegram
          </Space>
        }
        extra={
          <Space>
            <Button icon={<ReloadOutlined />} onClick={loadMe}>
              Làm mới
            </Button>
          </Space>
        }
      >
        {isLinked ? (
          <Alert
            type="success"
            showIcon
            message="Đã liên kết thành công"
            description={`telegram_chat_id: ${chatId}`}
            style={{ marginBottom: 16 }}
          />
        ) : (
          <Alert
            type="warning"
            showIcon
            message="Chưa liên kết"
            description="Bạn cần tạo link liên kết và mở trên Telegram để gắn chat_id vào tài khoản hệ thống."
            style={{ marginBottom: 16 }}
          />
        )}

        <Form layout="vertical">
          <Form.Item>
            <Button type="primary" icon={<LinkOutlined />} loading={generating} onClick={onGenerate} disabled={generating}>
              Tạo link liên kết
            </Button>
          </Form.Item>

          <Form.Item label="Link liên kết (mở trên Telegram)">
            <Input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Chưa có link"
              disabled={!link}
              addonAfter={
                <Button icon={<CopyOutlined />} onClick={onCopy} disabled={!link} />
              }
            />
          </Form.Item>

          <Typography.Text type="secondary">
            Khi bạn mở link, bot Telegram sẽ nhận token từ /start và lưu `telegram_chat_id` (token dùng 1 lần).
            Sau đó bạn có thể dùng lệnh <code>/done &lt;task_id&gt;</code> để cập nhật trạng thái task.
          </Typography.Text>
        </Form>
      </Card>
    </div>
  )
}

