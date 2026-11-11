import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Modal, Space, Spin, Switch, Typography, message } from 'antd'
import {
  disablePush, enablePush, isIos, loadPushState, sendTestPush,
} from '../../utils/webPush'

const { Text } = Typography

function errorText(err) {
  const detail = err?.response?.data?.detail
  return String(detail || err?.message || err || 'Có lỗi, vui lòng thử lại')
}

const CATEGORY_HINTS = {
  mine: 'Khi bạn được giao phụ trách một việc (sự cố, sửa chữa, bảo trì, hạng mục nhỏ, dự án)',
  new: 'Sự cố, sửa chữa, bảo trì, hạng mục nhỏ, dự án mới và giao việc trong các mục bạn được xem',
  done: 'Khi sự cố, sửa chữa, bảo trì, hạng mục nhỏ, dự án chuyển sang hoàn thành',
  updates: 'Ảnh hiện trường, «Đã làm ngày này» của người phụ trách — nhiều tin, dành cho người theo dõi',
}

function SupportNotice({ support }) {
  if (support === 'ios_install') {
    return (
      <Alert
        type="info"
        showIcon
        message="iPhone / iPad: thêm ứng dụng vào Màn hình chính"
        description={(
          <ol style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            <li>Mở trang này bằng Safari, bấm nút Chia sẻ (ô vuông có mũi tên lên).</li>
            <li>Chọn «Thêm vào MH chính» rồi «Thêm».</li>
            <li>Mở ứng dụng từ biểu tượng mới trên Màn hình chính, đăng nhập và bật lại ở đây.</li>
          </ol>
        )}
      />
    )
  }
  if (support === 'insecure') {
    return <Alert type="warning" showIcon message="Thông báo đẩy chỉ hoạt động khi mở ứng dụng qua https://" />
  }
  return (
    <Alert
      type="warning"
      showIcon
      message="Trình duyệt này không hỗ trợ thông báo đẩy"
      description={isIos() ? 'Cần iOS 16.4 trở lên.' : 'Dùng Chrome, Edge, Firefox hoặc Safari bản mới.'}
    />
  )
}

/** Bật / tắt thông báo đẩy của chuông trên thiết bị đang dùng. */
export default function PushSettingsModal({ open, onClose }) {
  const [state, setState] = useState(null)
  const [categories, setCategories] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const reload = useCallback(async () => {
    setError('')
    try {
      const next = await loadPushState()
      setState(next)
      setCategories(next.categories || [])
    } catch (err) {
      setError(errorText(err))
    }
  }, [])

  useEffect(() => {
    if (open) reload()
  }, [open, reload])

  const run = async (fn, done) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      if (done) message.success(done)
      await reload()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (checked) => (checked
    ? run(() => enablePush(categories.length ? categories : state.config.defaults, state.config.public_key),
      'Đã bật thông báo trên thiết bị này')
    : run(disablePush, 'Đã tắt thông báo trên thiết bị này'))

  const changeCategories = (next) => {
    setCategories(next)
    if (state?.subscribed) run(() => enablePush(next, state.config.public_key))
  }

  const blocked = Boolean(state && (!state.config.enabled || !state.config.allowed))
  const ready = state?.support === 'ok' && !blocked
  const denied = state?.permission === 'denied'

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="Thông báo trên thiết bị này"
      footer={<Button onClick={onClose}>Đóng</Button>}
      destroyOnClose
    >
      {!state && !error ? (
        <div style={{ textAlign: 'center', padding: 24 }}><Spin /></div>
      ) : (
        <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Text type="secondary">
            Nhận thông báo của chuông ngay trên màn hình điện thoại / máy tính, kể cả khi đã đóng ứng dụng.
            Mỗi thiết bị bật riêng.
          </Text>

          {state && !state.config.enabled && (
            <Alert type="warning" showIcon message="Quản trị viên đang tắt thông báo đẩy cho toàn hệ thống" />
          )}
          {state && state.config.enabled && !state.config.allowed && (
            <Alert
              type="warning"
              showIcon
              message="Vai trò của bạn chưa được nhận thông báo đẩy"
              description="Nhờ quản trị viên tích ô «Thông báo đẩy» cho vai trò của bạn (Quản trị viên → Vai trò)."
            />
          )}
          {state && !blocked && state.support !== 'ok' && <SupportNotice support={state.support} />}

          {ready && denied && (
            <Alert
              type="warning"
              showIcon
              message="Trình duyệt đang chặn thông báo của trang này"
              description="Bấm biểu tượng ổ khóa cạnh địa chỉ trang → Thông báo → Cho phép, rồi mở lại cửa sổ này."
            />
          )}

          {ready && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontWeight: 600 }}>Nhận thông báo đẩy</div>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {state.subscribed ? 'Đang bật trên thiết bị này' : 'Đang tắt'}
                </Text>
              </div>
              <Switch checked={state.subscribed} loading={busy} disabled={denied} onChange={toggle} />
            </div>
          )}

          {ready && (
            <div>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Nhận những gì</div>
              {state.config.only_mine && (
                <Text type="secondary" style={{ display: 'block', fontSize: 12, marginBottom: 8 }}>
                  Vai trò của bạn chỉ nhận thông báo việc giao cho chính bạn.
                </Text>
              )}
              <Checkbox.Group
                value={categories}
                onChange={changeCategories}
                disabled={busy || denied}
                style={{ width: '100%' }}
              >
                <Space direction="vertical" size={8} style={{ width: '100%' }}>
                  {state.config.categories.map((cat) => (
                    <Checkbox key={cat.key} value={cat.key}>
                      <div>{cat.label}</div>
                      <Text type="secondary" style={{ fontSize: 12 }}>{CATEGORY_HINTS[cat.key]}</Text>
                    </Checkbox>
                  ))}
                </Space>
              </Checkbox.Group>
            </div>
          )}

          {ready && state.subscribed && (
            <Space wrap>
              <Button onClick={() => run(sendTestPush, 'Đã gửi — kiểm tra thông báo trên thiết bị')} loading={busy}>
                Gửi thử
              </Button>
              {state.lastError && <Text type="danger" style={{ fontSize: 12 }}>Lần gửi trước lỗi: {state.lastError}</Text>}
            </Space>
          )}

          {error && <Alert type="error" showIcon message={error} />}
        </Space>
      )}
    </Modal>
  )
}
