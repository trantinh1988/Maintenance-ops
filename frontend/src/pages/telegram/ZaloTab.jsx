import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Dropdown, Form, Input, InputNumber, Modal, Space, Switch, Table, Tooltip, Typography, message } from 'antd'
import { CheckCircleOutlined, DownOutlined, ReloadOutlined, SendOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'
import { Section, errorText, formatTime, fromNow } from './shared'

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

const KIND_LABEL = {
  'message.text.received': 'Chữ',
  'message.image.received': 'Ảnh',
  'message.sticker.received': 'Sticker',
  'message.voice.received': 'Ghi âm',
  'message.unsupported.received': 'Loại khác',
  reply_code: 'Trả lời mã',
  photo: 'Ảnh',
  test_text: 'Tin thử',
  test_format: 'Định dạng',
  test_card: 'Thẻ việc',
  test_length: 'Độ dài',
  test_burst: 'Liên tiếp',
}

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

/**
 * Tab Zalo (thử nghiệm): token, kiểm tra bot, cách nhận tin, người đã nhắn bot + gửi thử, nhật ký đến / đi.
 * Chưa gửi việc thật — mục đích là biết Zalo làm được gì (nhắn trước sau 24 giờ, định dạng, hạn mức, ảnh).
 */
const ZaloTab = ({ canEdit, workActive }) => {
  const [form] = Form.useForm()
  const [cfg, setCfg] = useState(null)
  const [chats, setChats] = useState([])
  const [logs, setLogs] = useState({ count: 0, results: [] })
  const [busy, setBusy] = useState('')
  const [askTest, setAskTest] = useState(null)
  const [testValue, setTestValue] = useState({ count: 30, url: '' })
  const [result, setResult] = useState(null)

  const loadAll = useCallback(async (quiet = false) => {
    try {
      const res = await api.get('/system/zalo/')
      const data = getResponseObject(res)
      setCfg(data)
      if (!data?.ready) return
      const [c, l] = await Promise.all([api.get('/system/zalo/chats/'), api.get('/system/zalo/logs/?limit=50')])
      setChats(getResponseObject(c)?.results || [])
      setLogs(getResponseObject(l) || { count: 0, results: [] })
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
    if (cfg?.ready) form.setFieldsValue({ is_active: cfg.is_active })
  }, [cfg?.ready, cfg?.is_active])

  const run = async (key, fn, ok) => {
    setBusy(key)
    try {
      const out = await fn()
      if (ok) message.success(typeof ok === 'function' ? ok(out) : ok)
      await loadAll(true)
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
      ? <StatusTag tone="success">Máy chủ tự hỏi Zalo (long polling)</StatusTag>
      : <StatusTag tone={cfg.is_active ? 'warning' : 'neutral'}>{cfg.is_active ? 'Chưa nhận — poller chưa chạy' : 'Đang tắt'}</StatusTag>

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

  const logColumns = [
    { title: 'Lúc', dataIndex: 'created_at', width: 140, render: formatTime },
    {
      title: 'Chiều', dataIndex: 'direction', width: 70,
      render: (value) => <StatusTag tone={value === 'in' ? 'info' : 'neutral'}>{value === 'in' ? 'Đến' : 'Đi'}</StatusTag>,
    },
    { title: 'Người', dataIndex: 'display_name', width: 160, render: (v, r) => v || r.chat_id },
    { title: 'Loại', dataIndex: 'kind', width: 110, render: (v) => KIND_LABEL[v] || v || '—' },
    {
      title: 'Nội dung',
      dataIndex: 'text',
      render: (value, row) => (
        <div className="zl-log-text">
          {value ? <div>{value.length > 160 ? `${value.slice(0, 160)}…` : value}</div> : null}
          {row.photo_url ? <Text type="secondary" style={{ fontSize: 12 }}>Ảnh: {row.photo_url.slice(0, 80)}…</Text> : null}
          {row.detail ? <Text type={row.ok ? 'secondary' : 'danger'} style={{ fontSize: 12, display: 'block' }}>{row.detail}</Text> : null}
        </div>
      ),
    },
    {
      title: 'Kết quả', dataIndex: 'ok', width: 90,
      render: (value, row) => <StatusTag tone={value ? 'success' : 'danger'}>{value ? (row.ms != null ? `${row.ms} ms` : 'OK') : 'Lỗi'}</StatusTag>,
    },
  ]

  return (
    <div>
      {workActive === false ? (
        <Alert
          type="warning" showIcon style={{ marginBottom: 16 }}
          message="Đang tắt gửi tin công việc"
          description="Tin việc (theo giờ, gửi ngay khi lưu lưới, đổi lịch) qua cả Telegram lẫn Zalo dùng chung công tắc «Bật bot gửi tin» và các công tắc theo loại việc ở tab Gửi việc. Bật ở đó rồi bấm Lưu."
        />
      ) : null}
      <Alert
        type="info" showIcon style={{ marginBottom: 16 }}
        message="Bot Zalo gửi việc cho nhân viên đã liên kết Zalo"
        description={(
          <ol style={{ margin: 0, paddingLeft: 18 }}>
            <li>Trên app Zalo, tìm <b>Zalo Bot Manager</b> → <b>Tạo bot</b> (tên phải bắt đầu bằng «Bot»). Dán token bên dưới, bật «Bật bot Zalo», bấm Lưu.</li>
            <li>Liên kết nhân viên: Nhân sự → sửa hồ sơ → khối Zalo → «Lấy mã liên kết» → nhân viên nhắn mã 6 số cho bot.</li>
            <li>Người có cả Telegram và Zalo chỉ nhận ở kênh chính (chọn trên hồ sơ). Lịch gửi và loại việc theo tab Gửi việc.</li>
            <li>Zalo không có nút bấm: tin việc kèm dòng «Trả lời mã: A1 = …», nhân viên nhắn mã để Bắt đầu / Hoàn thành / gửi ảnh / ghi chú.</li>
          </ol>
        )}
      />

      <Section title="Kết nối bot Zalo">
        <Form form={form} layout="vertical" disabled={!canEdit}>
          <Form.Item
            name="bot_token" label="Token bot"
            tooltip="Lưu mã hóa trên máy chủ, không hiện lại. Để trống = giữ token cũ."
            extra={cfg.has_token ? (cfg.token_readable ? 'Đã có token.' : 'Token đã lưu không giải mã được (đổi SECRET_KEY?) — nhập lại.') : null}
          >
            <Input.Password placeholder={cfg.has_token ? '•••••• (đã lưu)' : 'Dán token Zalo gửi cho bạn'} autoComplete="off" />
          </Form.Item>
          <Form.Item name="is_active" label="Bật bot Zalo" valuePropName="checked"
            tooltip="Bật = máy chủ nhận tin người dùng nhắn bot và gửi tin công việc qua Zalo (cùng công tắc Zalo ở tab Gửi việc → Kênh gửi).">
            <Switch />
          </Form.Item>
          {canEdit ? (
            <Space wrap>
              <Button type="primary" onClick={save} loading={busy === 'save'}>Lưu</Button>
              <Button icon={<CheckCircleOutlined />} onClick={check} loading={busy === 'check'} disabled={!cfg.has_token}>Kiểm tra bot</Button>
              {cfg.has_token ? <Button danger onClick={removeToken}>Xóa token</Button> : null}
            </Space>
          ) : null}
        </Form>

        <div className="zl-status">
          <div><Text type="secondary">Bot:</Text>{' '}
            {cfg.bot_ok ? <StatusTag tone="success">{cfg.bot_name || 'Hoạt động'}</StatusTag>
              : <StatusTag tone={cfg.has_token ? 'warning' : 'neutral'}>{cfg.has_token ? 'Chưa kiểm tra / lỗi' : 'Chưa có token'}</StatusTag>}
            {cfg.bot_checked_at ? <Text type="secondary"> · kiểm tra {fromNow(cfg.bot_checked_at)}</Text> : null}
          </div>
          <div><Text type="secondary">Nhận tin:</Text> {receive}
            {cfg.last_update_at ? <Text type="secondary"> · tin cuối {fromNow(cfg.last_update_at)}</Text> : null}
            {canEdit && cfg.is_active && !cfg.webhook_on && !cfg.poller_alive
              ? <Button size="small" icon={<ReloadOutlined />} style={{ marginLeft: 8 }} onClick={poll} loading={busy === 'poll'}>Lấy tin mới</Button>
              : null}
          </div>
          {cfg.is_active && !cfg.webhook_on && !cfg.poller_alive ? (
            <Text type="secondary" style={{ fontSize: 12 }}>
              Máy chủ chưa tự nhận tin: khởi động lại container telegram-poller (docker compose restart telegram-poller), hoặc bấm «Lấy tin mới».
            </Text>
          ) : null}
          {cfg.poller_status ? (
            <Text type="secondary" style={{ fontSize: 12 }}>
              Lượt hỏi Zalo gần nhất: {fromNow(cfg.poller_status.at)} · {POLL_MODE_LABEL[cfg.poller_status.mode] || cfg.poller_status.mode}
              {cfg.poller_status.seconds != null ? ` · ${cfg.poller_status.seconds} giây` : ''}
              {cfg.poller_status.error ? <Text type="danger" style={{ fontSize: 12 }}> · {cfg.poller_status.error}</Text> : null}
            </Text>
          ) : null}
          <div>
            <Text type="secondary">Webhook:</Text>{' '}
            {cfg.webhook_possible
              ? <Text code>{cfg.webhook_url}</Text>
              : <Text type="secondary">cần «Địa chỉ ứng dụng» https ở tab Kết nối bot — máy local dùng cách tự hỏi Zalo</Text>}
            {canEdit && cfg.has_token ? (
              <Space size={6} style={{ marginLeft: 8 }} wrap>
                {cfg.webhook_on
                  ? <Button size="small" onClick={() => webhook('delete')} loading={busy === 'wh-delete'}>Tắt webhook</Button>
                  : <Button size="small" onClick={() => webhook('set')} disabled={!cfg.webhook_possible} loading={busy === 'wh-set'}>Bật webhook</Button>}
                {cfg.webhook_on ? <Button size="small" onClick={() => webhook('test')} loading={busy === 'wh-test'}>Zalo gửi thử webhook</Button> : null}
              </Space>
            ) : null}
          </div>
        </div>
      </Section>

      <Section title={`Người đã nhắn bot (${chats.length})`}>
        <Table
          size="small" rowKey="chat_id" columns={chatColumns} dataSource={chats} pagination={false}
          scroll={{ x: 640 }}
          locale={{ emptyText: 'Chưa ai nhắn bot. Nhờ người dùng tìm bot trên Zalo và gửi một tin.' }}
        />
      </Section>

      <Section title={`Nhật ký tin (${logs.count})`} extra={<Text type="secondary" style={{ fontSize: 12 }}>Tự cập nhật mỗi 10 giây</Text>}>
        <Table size="small" rowKey="id" columns={logColumns} dataSource={logs.results} pagination={false} scroll={{ x: 800 }} />
      </Section>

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
