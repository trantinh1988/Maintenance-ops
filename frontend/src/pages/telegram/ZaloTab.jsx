import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Col, Dropdown, Form, Input, InputNumber, Modal, Row, Space, Switch, Table, Tooltip, Typography, message } from 'antd'
import {
  CheckCircleOutlined, DeleteOutlined, DownOutlined, LinkOutlined, MessageOutlined, ReloadOutlined, SaveOutlined, SendOutlined,
  TeamOutlined,
} from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'
import { ChannelGuide, KV, errorText, fromNow } from './shared'

const { Text } = Typography

/** Loại tin thử (zalo_service.TEST_KINDS) — để biết Zalo hiện tin ra sao và giới hạn ở đâu. */
const TEST_ITEMS = [
  { key: 'text', label: 'Tin thử (kiểm tra nhắn trước)' },
  { key: 'format', label: 'Định dạng chữ (9 tin)' },
  { key: 'card', label: 'Thẻ việc mẫu (trả lời A1 / A2 / A3)' },
  { key: 'length', label: 'Độ dài 2000 / 2001 ký tự' },
  { key: 'burst', label: 'Nhiều tin liên tiếp…' },
  { key: 'photo', label: 'Gửi ảnh…' },
]

const REFRESH_MS = 10000

/** Kết quả lượt hỏi gần nhất của luồng nhận tin (zalo_service.poller_status). */
const POLL_MODE_LABEL = {
  poll: 'hỏi được',
  network: 'không kết nối được Zalo',
  error: 'Zalo báo lỗi',
  inactive: 'đang tắt nhận tin',
  no_token: 'chưa có token',
  webhook: 'đang dùng webhook',
  not_ready: 'chưa có bảng dữ liệu',
}

const GUIDE = [
  <>Trên app Zalo, tìm <b>Zalo Bot Manager</b> → <b>Tạo bot</b> (tên phải bắt đầu bằng «Bot»), nhận token.</>,
  <>Dán token vào ô <b>Token bot</b> bên dưới, bật <b>Bật bot Zalo</b>, bấm <b>Lưu</b> rồi <b>Kiểm tra bot</b>.</>,
  <>Liên kết nhân viên: Nhân sự → sửa hồ sơ → khối Zalo → <b>Lấy mã liên kết</b> → nhân viên nhắn mã 6 số cho bot.</>,
  <>Người có cả Telegram và Zalo chỉ nhận ở kênh chính (chọn trên hồ sơ). Lịch gửi và loại việc theo mục <b>Gửi việc</b>.</>,
  <>Zalo không có nút bấm: tin việc kèm dòng «Trả lời mã: A1 = …», nhân viên nhắn mã để Bắt đầu / Hoàn thành / gửi ảnh / ghi chú.</>,
]

/**
 * Mục Kênh Zalo (thử nghiệm), cùng khung với mục Telegram: hướng dẫn · Kết nối bot (token, bật bot, Kiểm tra,
 * Xóa token) | Nhận tin (long polling / webhook) · Người đã nhắn bot + gửi thử. Nhật ký Zalo ở mục Nhật ký gửi.
 * Lịch gửi / loại việc dùng chung mục Gửi việc. onChanged = báo trang tải lại tình trạng Zalo (thẻ đầu trang).
 */
const ZaloTab = ({ canEdit, workActive, onChanged }) => {
  const [form] = Form.useForm()
  const [cfg, setCfg] = useState(null)
  const [chats, setChats] = useState([])
  const [busy, setBusy] = useState('')
  const [dirty, setDirty] = useState(false)
  const [askTest, setAskTest] = useState(null)
  const [testValue, setTestValue] = useState({ count: 30, url: '' })
  const [result, setResult] = useState(null)

  const loadAll = useCallback(async (quiet = false) => {
    try {
      const res = await api.get('/system/zalo/')
      const data = getResponseObject(res)
      setCfg(data)
      if (!data?.ready) return
      const c = await api.get('/system/zalo/chats/')
      setChats(getResponseObject(c)?.results || [])
    } catch (error) {
      if (!quiet) message.error(errorText(error, 'Không tải được cài đặt Zalo'))
    }
  }, [])

  useEffect(() => {
    loadAll()
    const timer = setInterval(() => loadAll(true), REFRESH_MS)
    return () => clearInterval(timer)
  }, [loadAll])

  useEffect(() => {
    if (cfg?.ready && !dirty) form.setFieldsValue({ is_active: cfg.is_active })
  }, [cfg?.ready, cfg?.is_active])

  const run = async (key, fn, ok) => {
    setBusy(key)
    try {
      const out = await fn()
      if (ok) message.success(typeof ok === 'function' ? ok(out) : ok)
      await loadAll(true)
      onChanged?.()
      return out
    } catch (error) {
      message.error(errorText(error, 'Không thực hiện được'))
      await loadAll(true)
      return null
    } finally {
      setBusy('')
    }
  }

  const save = async () => {
    const values = form.getFieldsValue()
    const patch = { is_active: !!values.is_active }
    const token = (values.bot_token || '').trim()
    if (token) patch.bot_token = token
    const out = await run('save', async () => getResponseObject(await api.put('/system/zalo/', patch)), 'Đã lưu')
    if (out) {
      form.setFieldValue('bot_token', '')
      setDirty(false)
      if (out.token_changed) run('check', async () => getResponseObject(await api.post('/system/zalo/check/')),
        (data) => `Bot hoạt động: ${data?.bot_name || 'OK'}`)
    }
  }

  const removeToken = () => Modal.confirm({
    title: 'Xóa token bot Zalo?',
    content: 'Bot ngừng nhận và gửi tin cho tới khi nhập token mới.',
    okText: 'Xóa token', okButtonProps: { danger: true }, cancelText: 'Hủy',
    onOk: () => run('save', () => api.put('/system/zalo/', { bot_token: '', is_active: false }), 'Đã xóa token'),
  })

  const check = () => run('check', async () => getResponseObject(await api.post('/system/zalo/check/')),
    (data) => `Bot hoạt động: ${data?.bot_name || 'OK'} (${data?.ms ?? '?'} ms)`)

  const webhook = (action) => {
    const go = () => run(`wh-${action}`, async () => getResponseObject(await api.post('/system/zalo/webhook/', { action })),
      action === 'test' ? (data) => `Zalo trả: ${JSON.stringify(data?.result)}` : 'Đã cập nhật webhook')
    if (action === 'set') {
      Modal.confirm({
        title: 'Bật webhook Zalo?',
        content: `Zalo sẽ gửi tin tới ${cfg?.webhook_url}. Máy chủ phải truy cập được từ Internet qua https.`,
        okText: 'Bật', cancelText: 'Hủy', onOk: go,
      })
    } else go()
  }

  const poll = () => run('poll', async () => getResponseObject(await api.post('/system/zalo/poll/')),
    (data) => `Nhận ${data?.handled ?? 0} tin mới`)

  const sendTest = async (chat, kind, extra = {}) => {
    const out = await run(`test-${chat.chat_id}`, async () => getResponseObject(
      await api.post('/system/zalo/test-send/', { chat_id: chat.chat_id, kind, ...extra }),
    ))
    if (out) setResult({ chat, kind, ...out })
  }

  const onTestMenu = (chat) => ({ key }) => {
    if (key === 'burst' || key === 'photo') {
      setAskTest({ chat, kind: key })
      return
    }
    sendTest(chat, key)
  }

  if (!cfg) return null
  if (!cfg.ready) {
    return (
      <Alert type="warning" showIcon message="Chưa có bảng dữ liệu Zalo"
        description="Chạy migrate (docker compose run --rm migrator) rồi tải lại trang." />
    )
  }

  const receive = cfg.webhook_on
    ? <StatusTag tone="success">Webhook</StatusTag>
    : cfg.poller_alive
      ? <StatusTag tone="success">Long polling</StatusTag>
      : <StatusTag tone={cfg.is_active ? 'warning' : 'neutral'}>{cfg.is_active ? 'Chưa nhận' : 'Đang tắt'}</StatusTag>

  const chatColumns = [
    {
      title: 'Người nhắn bot',
      dataIndex: 'display_name',
      render: (value, row) => (
        <div>
          <div>{value || '(không tên)'}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>{row.chat_type || ''} · {row.chat_id}</Text>
        </div>
      ),
    },
    {
      title: 'Tin cuối người đó gửi',
      dataIndex: 'last_in_at',
      render: (value, row) => (
        <Space size={6} wrap>
          <span>{fromNow(value)}</span>
          {row.hours_since_in != null && row.hours_since_in >= 24
            ? <Tooltip title="Bấm Gửi thử → Tin thử để biết bot có nhắn trước được sau 24 giờ không"><StatusTag tone="warning">≥ 24 giờ</StatusTag></Tooltip>
            : null}
        </Space>
      ),
    },
    {
      title: 'Tin bot gửi gần nhất',
      dataIndex: 'last_out_at',
      render: (value, row) => (value
        ? <Space size={6}><span>{fromNow(value)}</span><StatusTag tone={row.last_out_ok ? 'success' : 'danger'}>{row.last_out_ok ? 'Tới nơi' : 'Lỗi'}</StatusTag></Space>
        : '—'),
    },
    {
      title: '',
      key: 'actions',
      width: 130,
      render: (_, row) => (canEdit ? (
        <Dropdown menu={{ items: TEST_ITEMS, onClick: onTestMenu(row) }} trigger={['click']}>
          <Button size="small" icon={<SendOutlined />} loading={busy === `test-${row.chat_id}`}>
            Gửi thử <DownOutlined />
          </Button>
        </Dropdown>
      ) : null),
    },
  ]

  const botTag = cfg.bot_ok
    ? <StatusTag tone="success">{cfg.bot_name || 'Hoạt động'}</StatusTag>
    : <StatusTag tone={cfg.has_token ? 'warning' : 'neutral'}>{cfg.has_token ? 'Chưa kiểm tra' : 'Chưa có token'}</StatusTag>
  const notReceiving = cfg.is_active && !cfg.webhook_on && !cfg.poller_alive

  return (
    <div className="tg-stack">
      {workActive === false ? (
        <Alert
          type="warning" showIcon
          message="Đang tắt gửi tin công việc"
          description="Tin việc qua cả Telegram lẫn Zalo dùng chung công tắc «Bật bot gửi tin» và các công tắc theo loại việc ở mục Gửi việc. Bật ở đó rồi bấm Lưu."
        />
      ) : null}

      <ChannelGuide title="Cách thiết lập bot Zalo" steps={GUIDE} defaultOpen={!cfg.bot_ok} />

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
            <Card
              className="glass tg-fill"
              title={(
                <Space size={8} wrap>
                  <MessageOutlined />
                  <span>Kết nối bot</span>
                  {botTag}
                  {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
                </Space>
              )}
            >
              <KV label="Bot">{cfg.bot_name || '—'}</KV>
              <KV label="Token">
                {cfg.has_token
                  ? (cfg.token_readable ? 'Đã lưu (mã hóa)' : <Text type="danger">Không giải mã được (đổi SECRET_KEY?) — nhập lại</Text>)
                  : 'Chưa có'}
              </KV>
              <KV label="Kiểm tra lần cuối">{cfg.bot_checked_at ? fromNow(cfg.bot_checked_at) : '—'}</KV>
              <Form.Item
                name="bot_token" label={cfg.has_token ? 'Đổi token bot' : 'Token bot'}
                className="tg-token-input"
                tooltip="Lưu mã hóa trên máy chủ, không hiện lại. Để trống = giữ token cũ."
              >
                <Input.Password placeholder={cfg.has_token ? '•••••• (đã lưu)' : 'Dán token Zalo gửi cho bạn'} autoComplete="off" />
              </Form.Item>
              <div className="tg-setting">
                <div className="tg-setting-text">
                  <div className="tg-setting-label">Bật bot Zalo</div>
                  <div className="tg-setting-desc">Nhận tin nhân viên nhắn bot và gửi tin công việc qua Zalo (cùng công tắc Kênh Zalo ở mục Gửi việc).</div>
                </div>
                <Form.Item name="is_active" valuePropName="checked" noStyle>
                  <Switch />
                </Form.Item>
              </div>
              {canEdit ? (
                <div className="tg-card-actions">
                  {cfg.has_token
                    ? <Button danger icon={<DeleteOutlined />} disabled={!!busy} onClick={removeToken}>Xóa token</Button>
                    : <span />}
                  <Space size={8} wrap>
                    <Button icon={<CheckCircleOutlined />} onClick={check} loading={busy === 'check'} disabled={!cfg.has_token || dirty}>
                      Kiểm tra bot
                    </Button>
                    <Button type="primary" icon={<SaveOutlined />} onClick={save} loading={busy === 'save'} disabled={!dirty}>
                      Lưu
                    </Button>
                  </Space>
                </div>
              ) : null}
            </Card>
          </Form>
        </Col>

        <Col xs={24} xl={12}>
          <Card className="glass tg-fill" title={<Space size={8} wrap><LinkOutlined /><span>Nhận tin</span>{receive}</Space>}>
            <KV label="Cách nhận">
              {cfg.webhook_on ? 'Webhook — Zalo gọi thẳng về máy chủ qua https' : 'Long polling — máy chủ tự hỏi Zalo (telegram-poller)'}
            </KV>
            <KV label="Tin cuối">{cfg.last_update_at ? fromNow(cfg.last_update_at) : 'chưa có'}</KV>
            {cfg.poller_status ? (
              <KV label="Lượt hỏi gần nhất">
                {fromNow(cfg.poller_status.at)} · {POLL_MODE_LABEL[cfg.poller_status.mode] || cfg.poller_status.mode}
                {cfg.poller_status.seconds != null ? ` · ${cfg.poller_status.seconds} giây` : ''}
                {cfg.poller_status.error ? <div className="tg-hint">{cfg.poller_status.error}</div> : null}
              </KV>
            ) : null}
            <KV label="Webhook">
              {cfg.webhook_possible
                ? <Text code className="tg-break">{cfg.webhook_url}</Text>
                : <Text type="secondary">Cần «Địa chỉ ứng dụng» https ở mục Gửi việc — máy local dùng long polling</Text>}
            </KV>
            {notReceiving ? (
              <Alert type="warning" showIcon style={{ marginTop: 8 }}
                message="Máy chủ chưa tự nhận tin"
                description="Khởi động lại container telegram-poller (docker compose restart telegram-poller), hoặc bấm «Lấy tin mới»." />
            ) : null}
            {canEdit && cfg.has_token ? (
              <div className="tg-card-actions">
                {notReceiving
                  ? <Button icon={<ReloadOutlined />} onClick={poll} loading={busy === 'poll'}>Lấy tin mới</Button>
                  : <span />}
                <Space size={8} wrap>
                  {cfg.webhook_on ? <Button onClick={() => webhook('test')} loading={busy === 'wh-test'}>Zalo gửi thử webhook</Button> : null}
                  {cfg.webhook_on
                    ? <Button onClick={() => webhook('delete')} loading={busy === 'wh-delete'}>Tắt webhook</Button>
                    : <Button type="primary" ghost onClick={() => webhook('set')} disabled={!cfg.webhook_possible} loading={busy === 'wh-set'}>Bật webhook</Button>}
                </Space>
              </div>
            ) : null}
          </Card>
        </Col>
      </Row>

      <Card
        className="glass"
        title={<Space size={8}><TeamOutlined /><span>Người đã nhắn bot</span><Text type="secondary" style={{ fontWeight: 400 }}>{chats.length}</Text></Space>}
        extra={<Text type="secondary" style={{ fontSize: 12 }}>Tự cập nhật mỗi 10 giây</Text>}
      >
        <Table
          size="small" rowKey="chat_id" columns={chatColumns} dataSource={chats} pagination={false}
          scroll={{ x: 640 }}
          locale={{ emptyText: 'Chưa ai nhắn bot. Nhờ người dùng tìm bot trên Zalo và gửi một tin.' }}
        />
      </Card>

      <Modal
        open={!!askTest}
        title={askTest?.kind === 'photo' ? 'Gửi ảnh thử' : 'Gửi nhiều tin liên tiếp'}
        okText="Gửi" cancelText="Hủy"
        onCancel={() => setAskTest(null)}
        onOk={() => {
          const { chat, kind } = askTest
          setAskTest(null)
          sendTest(chat, kind, kind === 'photo' ? { url: testValue.url } : { count: testValue.count })
        }}
      >
        {askTest?.kind === 'photo' ? (
          <>
            <p>Zalo tự tải ảnh từ link, nên link phải là https công khai (ví dụ ảnh trên một trang web).</p>
            <Input value={testValue.url} placeholder="https://…/anh.jpg"
              onChange={(e) => setTestValue((v) => ({ ...v, url: e.target.value }))} />
          </>
        ) : (
          <>
            <p>Gửi liên tục để xem Zalo có giới hạn số tin không (tối đa 50).</p>
            <InputNumber min={1} max={50} value={testValue.count}
              onChange={(count) => setTestValue((v) => ({ ...v, count: count || 30 }))} />
          </>
        )}
      </Modal>

      <Modal
        open={!!result} title={`Kết quả gửi thử — ${result?.chat?.display_name || ''}`}
        onCancel={() => setResult(null)} footer={<Button onClick={() => setResult(null)}>Đóng</Button>}
      >
        {result ? (
          <>
            <p>
              Gửi {result.sent} tin · <Text type="success">{result.ok} tới nơi</Text>
              {result.failed ? <> · <Text type="danger">{result.failed} lỗi</Text></> : null} · {result.seconds} giây.
              {' '}Mở Zalo trên điện thoại để xem tin hiện ra sao.
            </p>
            <ul className="zl-result">
              {result.results.map((item, index) => (
                <li key={index}>
                  <StatusTag tone={item.ok ? 'success' : 'danger'}>{item.ok ? `${item.ms} ms` : 'Lỗi'}</StatusTag>{' '}
                  {item.title}{item.error ? <Text type="danger"> — {item.error}</Text> : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </Modal>
    </div>
  )
}

export default ZaloTab
