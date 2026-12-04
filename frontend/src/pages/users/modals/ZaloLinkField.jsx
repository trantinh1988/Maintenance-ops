import { useCallback, useEffect, useState } from 'react'
import { Button, Form, Popconfirm, Radio, Space, Typography, message } from 'antd'
import { MessageOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../../utils/api'

const errorText = (error, fallback) => error?.response?.data?.detail || fallback

/**
 * Liên kết bot Zalo trên hồ sơ nhân viên (backend services/zalo_link.py).
 * Zalo không có link «Start» như Telegram: bấm «Lấy mã liên kết» → mã 6 số (dùng một lần, 24 giờ) →
 * nhân viên nhắn mã cho bot trên Zalo. Có cả Telegram + Zalo thì chọn kênh chính (chỉ nhận ở một kênh).
 * `onChange(status)` báo trạng thái mới cho form cha (để khối Telegram biết kênh chính).
 */
const ZaloLinkField = ({ userId, onChange }) => {
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState('')

  const apply = useCallback((data) => {
    setStatus(data)
    onChange?.(data)
  }, [onChange])

  useEffect(() => {
    let cancelled = false
    setStatus(null)
    if (!userId) return undefined
    api.get(`/users/${userId}/zalo/`)
      .then((response) => { if (!cancelled) apply(getResponseObject(response)) })
      .catch(() => { if (!cancelled) setStatus(null) })
    return () => { cancelled = true }
  }, [userId, apply])

  const run = async (action, extra = {}, done) => {
    setBusy(action)
    try {
      const response = await api.post(`/users/${userId}/zalo/`, { action, ...extra })
      const data = getResponseObject(response)
      if (action === 'test') message.success(data?.detail || 'Đã gửi tin thử qua Zalo')
      else {
        apply(data)
        if (done) message.success(done)
      }
    } catch (error) {
      message.error(errorText(error, 'Không thực hiện được'))
    } finally {
      setBusy('')
    }
  }

  if (!status || status.ready === false) return null

  const both = status.linked && status.has_telegram
  return (
    <Form.Item
      label="Zalo"
      tooltip="Bấm «Lấy mã liên kết», rồi nhân viên mở chat với bot Zalo của công ty và nhắn đúng mã 6 số. Mã dùng một lần, hết hạn sau 24 giờ."
      extra={both ? 'Nhân viên đã liên kết cả Telegram và Zalo — chỉ nhận tin công việc ở kênh chính.' : null}
    >
      <Space direction="vertical" size={8} style={{ width: '100%' }}>
        <Typography.Text>
          {status.linked
            ? `Đã liên kết${status.display_name ? ` (${status.display_name})` : ''}`
            : 'Chưa liên kết'}
        </Typography.Text>
        {status.code ? (
          <Typography.Text type="secondary">
            Mã liên kết:{' '}
            <Typography.Text strong copyable={{ text: status.code }} style={{ fontSize: 18, letterSpacing: 2 }}>
              {status.code}
            </Typography.Text>
            {status.bot_name ? ` · nhắn mã này cho bot «${status.bot_name}» trên Zalo` : ' · nhắn mã này cho bot trên Zalo'}
            {status.code_expires_at ? ` · hết hạn ${dayjs(status.code_expires_at).format('HH:mm DD/MM')}` : ''}
          </Typography.Text>
        ) : null}
        {!status.bot_ready ? (
          <Typography.Text type="secondary">Bot Zalo chưa bật hoặc chưa có token (Hệ thống → Telegram → tab Zalo / Gửi việc → Kênh gửi).</Typography.Text>
        ) : null}
        {both ? (
          <Radio.Group
            size="small"
            value={status.prefer ? 'zalo' : 'telegram'}
            disabled={!status.can_manage || busy === 'prefer'}
            onChange={(event) => run('prefer', { prefer: event.target.value === 'zalo' }, 'Đã đổi kênh chính')}
            optionType="button"
            options={[
              { value: 'telegram', label: 'Nhận qua Telegram' },
              { value: 'zalo', label: 'Nhận qua Zalo' },
            ]}
          />
        ) : null}
        {status.can_manage === false ? (
          <Typography.Text type="secondary">
            Chỉ quản trị viên được liên kết / hủy liên kết Zalo cho tài khoản đăng nhập và hồ sơ của tài khoản quản lý.
          </Typography.Text>
        ) : (
          <Space wrap>
            <Button icon={<MessageOutlined />} loading={busy === 'link'} disabled={!status.bot_ready}
              onClick={() => run('link')}>
              {status.code ? 'Cấp mã mới' : (status.linked ? 'Liên kết Zalo khác' : 'Lấy mã liên kết')}
            </Button>
            <Button loading={busy === 'test'} disabled={!status.linked} onClick={() => run('test')}>
              Gửi thử
            </Button>
            {status.linked ? (
              <Popconfirm
                title="Hủy liên kết Zalo?"
                description="Nhân viên sẽ không nhận tin việc qua Zalo nữa."
                okText="Hủy liên kết"
                cancelText="Không"
                okButtonProps={{ danger: true }}
                onConfirm={() => run('unlink', {}, 'Đã hủy liên kết Zalo')}
              >
                <Button danger loading={busy === 'unlink'}>Hủy liên kết</Button>
              </Popconfirm>
            ) : null}
          </Space>
        )}
      </Space>
    </Form.Item>
  )
}

export default ZaloLinkField
