import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Col, Form, Input, InputNumber, Popconfirm, Row, Select, Space, Switch, Table, Typography, message } from 'antd'
import { ApiOutlined, DashboardOutlined, DeleteOutlined, KeyOutlined, SaveOutlined, TranslationOutlined } from '@ant-design/icons'
import AssistantIcon from '../features/dataAssistant/AssistantIcon'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../utils/api'
import useIsMobile from '../hooks/useIsMobile'
import { PageToolbar, ReloadButton, StatusTag } from '../components/ui'
import { useModulePermission } from '../hooks/useModulePermission'
import PushSettingsCard from './systemSettings/PushSettingsCard'

const { Text, Paragraph } = Typography

const TASKS = {
  translate: { field: 'gemini_model', key: 'model', label: 'Model dịch', short: 'Dịch' },
  ocr: { field: 'gemini_ocr_model', key: 'ocr_model', label: 'Model OCR (PDF scan)', short: 'OCR' },
  chat: { field: 'gemini_chat_model', key: 'chat_model', label: 'Model Trợ lý tra cứu', short: 'Trợ lý' },
}

const TASK_HINTS = {
  translate: 'Tự động ưu tiên Flash-Lite (15 lượt / phút, 500 lượt / ngày) — dịch tốn nhiều lượt nhất.',
  ocr: 'Tự động ưu tiên Flash (đọc ảnh, bảng tốt hơn; 5 lượt / phút, 20 lượt / ngày — mỗi trang 1 lượt), hết lượt thì xuống Flash-Lite.',
  chat: 'Tự động ưu tiên Flash-Lite: mỗi câu hỏi tốn 2–4 lượt (gọi hàm đọc dữ liệu rồi tổng hợp). Flash chỉ 20 lượt / ngày ≈ 6 câu nên để dự phòng.',
}

/** Trạng thái model → tông màu (constants/statusTones). */
const STATUS_TONE = {
  ok: 'success',
  unknown: 'neutral',
  slow: 'warning',
  quota_day: 'danger',
  retired: 'neutral',
}

const SWITCH_REASON = {
  slow: 'không phản hồi',
  retired: 'đã bị Google ngừng',
  quota_day: 'đã hết lượt hôm nay',
}

const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '')

const apiError = (err, fallback) => err?.response?.data?.detail || fallback

const limitsLabel = (limits) => (limits ? ` · ${limits[0]}/phút · ${limits[1]}/ngày` : '')

function modelOptions(gemini, task) {
  const resolved = gemini?.resolved?.[task]
  const label = (gemini?.models || []).find((item) => item.value === resolved)?.label || resolved
  return [
    { value: 'auto', label: `Tự động (khuyên dùng)${resolved ? ` — đang dùng ${label}` : ''}` },
    ...(gemini?.models || []).map((item) => ({ value: item.value, label: `${item.label}${limitsLabel(item.limits)}` })),
  ]
}

function KeyStatus({ gemini }) {
  if (!gemini?.has_key) return <StatusTag tone="neutral">Chưa nhập key</StatusTag>
  if (gemini.key_ok === true) return <StatusTag tone="success">Key hoạt động</StatusTag>
  if (gemini.key_ok === false) return <StatusTag tone="danger">Key không hợp lệ</StatusTag>
  return <StatusTag tone="warning">Chưa kiểm tra</StatusTag>
}

/** Bảng hạn mức gói miễn phí + lượt hệ thống đã dùng hôm nay (đếm phía ứng dụng, không gồm AI Studio). */
function QuotaCard({ gemini, loading }) {
  const isMobile = useIsMobile()
  const quota = gemini?.quota
  const columns = [
    {
      title: 'Model',
      dataIndex: 'label',
      render: (value, row) => (
        <Space size={4} wrap>
          <span>{value}</span>
          {(row.tasks || []).map((task) => <StatusTag key={task} tone="info">{TASKS[task]?.short}</StatusTag>)}
        </Space>
      ),
    },
    {
      title: 'Hạn mức',
      key: 'limits',
      width: 130,
      render: (_value, row) => (row.rpd ? `${row.rpm}/phút · ${row.rpd}/ngày` : 'Không rõ'),
    },
    {
      title: 'Hôm nay',
      key: 'used',
      width: 110,
      render: (_value, row) => (row.rpd ? `${row.used_today}/${row.rpd}` : row.used_today || '—'),
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 140,
      render: (value, row) => <StatusTag tone={STATUS_TONE[value] || 'neutral'}>{row.status_label}</StatusTag>,
    },
  ]
  return (
    <Card
      className="glass"
      loading={loading}
      title={<Space size={8}><DashboardOutlined /><span>Hạn mức gói miễn phí</span></Space>}
    >
      {quota && (
        <Paragraph type="secondary">
          Hôm nay còn khoảng <b>{quota.translate_left}</b> lượt dịch, <b>{quota.ocr_left}</b> trang OCR
          và <b>{quota.chat_left ?? '—'}</b> lượt cho Trợ lý tra cứu (mỗi lô dịch / trang OCR / bước trả lời = 1 lượt;
          các việc dùng chung hạn mức của cùng một model). Đặt lại lúc <b>{quota.reset_at}</b> giờ Việt Nam.
          Số "Hôm nay" chỉ đếm lượt hệ thống này gửi — dùng key ở nơi khác (AI Studio) thì lượt thật còn ít hơn.
        </Paragraph>
      )}
      <Table
        size="small"
        rowKey="model"
        columns={isMobile ? columns.filter((column) => column.key !== 'limits') : columns}
        dataSource={gemini?.catalog || []}
        pagination={false}
        scroll={{ x: true }}
      />
    </Card>
  )
}

/** Trợ lý tra cứu (nút trên header): bật / tắt, giới hạn câu hỏi, phần hạn mức Gemini dành cho trợ lý. */
function AssistantCard({ assistant, loading }) {
  if (assistant && assistant.available === false) return null
  return (
    <Card
      className="glass"
      loading={loading}
      title={(
        <Space size={8} wrap>
          <AssistantIcon />
          <span>Trợ lý tra cứu</span>
          {assistant && (assistant.enabled
            ? <StatusTag tone="success">Đang bật</StatusTag>
            : <StatusTag tone="neutral">Đang tắt</StatusTag>)}
        </Space>
      )}
    >
      <Paragraph type="secondary">
        Hỏi số liệu bằng tiếng Việt từ nút <AssistantIcon /> trên header. Trợ lý <b>chỉ đọc</b>: gọi các hàm xem / thống kê
        dựng sẵn qua kết nối CSDL chỉ đọc, trả lời theo quyền xem của người hỏi. Ai được dùng: tab Vai trò → Trợ lý tra cứu.
      </Paragraph>
      <Form.Item name="assistant_enabled" label="Bật Trợ lý tra cứu" valuePropName="checked">
        <Switch />
      </Form.Item>
      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item name="assistant_user_daily_limit" label="Số câu hỏi / người / ngày">
            <InputNumber min={1} max={500} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            name="assistant_daily_budget"
            label="Lượt Gemini / ngày cho trợ lý"
            extra="Chừa phần còn lại của hạn mức Flash-Lite (500 / ngày) cho dịch tài liệu."
          >
            <InputNumber min={10} max={10000} style={{ width: '100%' }} />
          </Form.Item>
        </Col>
      </Row>
      {assistant && (
        <Text type="secondary">
          Hôm nay trợ lý đã dùng <b>{assistant.requests_today}</b>/{assistant.daily_budget} lượt
          {assistant.resolved_model ? ` · đang dùng ${assistant.resolved_model}` : ''}
          {assistant.env_model ? ` (đặt cứng bằng biến môi trường GEMINI_CHAT_MODEL)` : ''}.
        </Text>
      )}
    </Card>
  )
}

export default function SystemSettingsPage() {
  // Xem = thấy trạng thái key (không bao giờ thấy key); Sửa = lưu, xóa, kiểm tra (khớp backend system_settings)
  const { canEdit } = useModulePermission('system_settings')
  const [form] = Form.useForm()
  const [gemini, setGemini] = useState(null)
  const [assistant, setAssistant] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [checking, setChecking] = useState(false)
  const [dirty, setDirty] = useState(false)

  const apply = useCallback((data) => {
    const next = data?.gemini || null
    const chat = data?.assistant || null
    setGemini(next)
    setAssistant(chat)
    form.setFieldsValue({
      gemini_api_key: '',
      gemini_model: next?.model || 'auto',
      gemini_ocr_model: next?.ocr_model || 'auto',
      gemini_chat_model: next?.chat_model || 'auto',
      assistant_enabled: chat?.enabled ?? true,
      assistant_user_daily_limit: chat?.user_daily_limit,
      assistant_daily_budget: chat?.daily_budget,
    })
    setDirty(false)
  }, [form])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      apply(getResponseObject(await api.get('/system/settings/')))
    } catch (err) {
      message.error(apiError(err, 'Không tải được cài đặt'))
    } finally {
      setLoading(false)
    }
  }, [apply])

  useEffect(() => { load() }, [load])

  const save = async () => {
    const values = form.getFieldsValue()
    setSaving(true)
    try {
      const response = await api.put('/system/settings/', {
        gemini_api_key: (values.gemini_api_key || '').trim(),
        gemini_model: values.gemini_model,
        gemini_ocr_model: values.gemini_ocr_model,
        gemini_chat_model: values.gemini_chat_model,
        ...(assistant?.available ? {
          assistant_enabled: Boolean(values.assistant_enabled),
          assistant_user_daily_limit: values.assistant_user_daily_limit,
          assistant_daily_budget: values.assistant_daily_budget,
        } : {}),
      })
      apply(getResponseObject(response))
      message.success('Đã lưu cài đặt')
    } catch (err) {
      message.error(apiError(err, 'Không lưu được cài đặt'))
    } finally {
      setSaving(false)
    }
  }

  const clearKey = async () => {
    setSaving(true)
    try {
      apply(getResponseObject(await api.put('/system/settings/', { clear_gemini_key: true })))
      message.success('Đã xóa API key')
    } catch (err) {
      message.error(apiError(err, 'Không xóa được key'))
    } finally {
      setSaving(false)
    }
  }

  const check = async () => {
    if (dirty) {
      message.warning('Lưu cài đặt trước rồi kiểm tra key')
      return
    }
    setChecking(true)
    try {
      const data = getResponseObject(await api.post('/system/settings/gemini-check/'))
      apply(data)
      const result = data?.check || {}
      const speed = result.ping_seconds != null ? ` (trả lời sau ${result.ping_seconds} giây)` : ''
      ;(result.switched || []).forEach((item) => {
        message.warning(`${TASKS[item.task]?.label}: ${item.from} ${SWITCH_REASON[item.reason] || ''} — đã chuyển về Tự động`, 8)
      })
      if (result.ping_seconds == null) {
        message.warning('Key đúng nhưng chưa model dịch nào trả lời kịp — Google có thể đang quá tải hoặc đã hết lượt hôm nay', 8)
      } else {
        message.success(`Key hoạt động · dịch bằng ${data?.gemini?.resolved?.translate}${speed}`)
      }
    } catch (err) {
      if (err?.response?.data?.gemini) apply(err.response.data)
      message.error(apiError(err, 'Không kiểm tra được key'))
    } finally {
      setChecking(false)
    }
  }

  const unavailable = gemini && gemini.available === false

  return (
    <div>
      <PageToolbar
        left={(
          <>
            {canEdit ? (
              <>
                <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save} disabled={unavailable}>
                  Lưu cài đặt
                </Button>
                <Button icon={<ApiOutlined />} loading={checking} onClick={check} disabled={!gemini?.has_key}>
                  Kiểm tra key
                </Button>
              </>
            ) : <StatusTag tone="neutral">Chỉ xem</StatusTag>}
            {dirty ? <StatusTag tone="warning">Có thay đổi chưa lưu</StatusTag> : null}
          </>
        )}
        right={<ReloadButton loading={loading} onClick={load} />}
      />

      {unavailable && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="Máy chủ chưa cập nhật CSDL cho trang Cài đặt"
          description="Báo quản trị viên chạy migrate (python manage.py migrate) rồi tải lại trang."
        />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={14}>
          <Form
            form={form}
            layout="vertical"
            disabled={!canEdit || unavailable}
            onValuesChange={() => setDirty(true)}
          >
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
          <Card
            className="glass"
            loading={loading}
            title={(
              <Space size={8} wrap>
                <TranslationOutlined />
                <span>Google Gemini — dịch tài liệu, OCR PDF scan, Trợ lý tra cứu</span>
                <KeyStatus gemini={gemini} />
              </Space>
            )}
          >
            <Paragraph type="secondary">
              Dùng ở Tài nguyên → Công cụ kỹ thuật → PDF sang Word / Excel (dịch, OCR Gemini) và Trợ lý tra cứu.
              Key được mã hóa khi lưu và không bao giờ hiện lại đầy đủ.
            </Paragraph>
              <Form.Item
                name="gemini_api_key"
                label="Gemini API Key"
                extra={gemini?.has_key
                  ? `Đang dùng key ${gemini.key_masked}. Để trống = giữ key hiện tại; nhập key mới để thay.`
                  : 'Dán key bắt đầu bằng "AIza…" lấy từ Google AI Studio.'}
              >
                <Input.Password
                  prefix={<KeyOutlined />}
                  placeholder={gemini?.has_key ? gemini.key_masked : 'AIza…'}
                  autoComplete="new-password"
                  allowClear
                />
              </Form.Item>
              <Row gutter={16}>
                {Object.entries(TASKS).map(([task, item]) => (
                  <Col xs={24} md={12} key={task}>
                    <Form.Item name={item.field} label={item.label} extra={TASK_HINTS[task]}>
                      <Select showSearch optionFilterProp="label" options={modelOptions(gemini, task)} />
                    </Form.Item>
                  </Col>
                ))}
              </Row>
              {gemini && !gemini.models_discovered && gemini.has_key && (
                <Alert type="info" showIcon message="Bấm Kiểm tra key để lấy danh sách model mà key dùng được." style={{ marginBottom: 12 }} />
              )}
            {canEdit && gemini?.has_key && (
              <Popconfirm
                title="Xóa Gemini API key?"
                description="Công cụ PDF sẽ không dịch / OCR Gemini được cho tới khi nhập key mới."
                okText="Xóa"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
                onConfirm={clearKey}
              >
                <Button danger icon={<DeleteOutlined />} loading={saving}>Xóa key</Button>
              </Popconfirm>
            )}
            {(gemini?.key_checked_at || gemini?.updated_at) && (
              <div style={{ marginTop: 12 }}>
                <Text type="secondary">
                  {gemini.key_checked_at ? `Kiểm tra lần cuối ${formatTime(gemini.key_checked_at)}. ` : ''}
                  {gemini.updated_at ? `Cập nhật ${formatTime(gemini.updated_at)}${gemini.updated_by ? ` bởi ${gemini.updated_by}` : ''}.` : ''}
                </Text>
              </div>
            )}
          </Card>
          <AssistantCard assistant={assistant} loading={loading} />
          </Space>
          </Form>
          {/* Ngoài Form Gemini: thẻ tự lưu bằng nút Lưu riêng (PUT /system/push/) */}
          <div style={{ marginTop: 16 }}>
            <PushSettingsCard canEdit={canEdit} />
          </div>
        </Col>
        <Col xs={24} lg={10}>
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <QuotaCard gemini={gemini} loading={loading} />
            <Card className="glass" title="Lấy API key">
              <ol style={{ paddingLeft: 18, margin: 0 }}>
                <li>Mở <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>, đăng nhập tài khoản Google.</li>
                <li>Bấm <b>Create API key</b>, chọn dự án Google Cloud (hoặc tạo mới).</li>
                <li>Sao chép key, dán vào ô bên cạnh, bấm <b>Lưu cài đặt</b> rồi <b>Kiểm tra key</b>.</li>
              </ol>
              <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
                Nội dung gửi tới Google để dịch / đọc chữ — không dùng cho tài liệu mật.
              </Paragraph>
            </Card>
          </Space>
        </Col>
      </Row>
    </div>
  )
}
