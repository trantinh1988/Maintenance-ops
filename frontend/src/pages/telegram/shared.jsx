import { useEffect, useRef, useState } from 'react'
import { Collapse, Form, Switch } from 'antd'
import { QuestionCircleOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

/** Loại việc: công tắc gửi tin, công tắc gửi ngay khi lưu, nút trên tin. */
export const WORK_KINDS = [
  { kind: 'incident', label: 'Sự cố', notify: 'notify_incident', immediate: 'incident_immediate', buttons: 'Đang làm → Đã làm hôm nay → Hoàn thành · Ghi chú · Ảnh' },
  { kind: 'maintenance', label: 'Bảo trì', notify: 'notify_maintenance', immediate: 'maintenance_immediate', buttons: 'Đang làm → Đã làm hôm nay → Hoàn thành · Ghi chú · Ảnh' },
  { kind: 'repair', label: 'Sửa chữa', notify: 'notify_repair', immediate: 'repair_immediate', buttons: 'Đang làm → Đã làm hôm nay → Hoàn thành · Ghi chú · Ảnh' },
  { kind: 'construction', label: 'Hạng mục nhỏ', notify: 'notify_construction', immediate: 'construction_immediate', buttons: 'Đang làm → Đã làm hôm nay → Hoàn thành · Ghi chú · Ảnh' },
  { kind: 'project', label: 'Dự án', notify: 'notify_project', immediate: 'project_immediate', buttons: 'Tiến độ % · Ghi chú · Ảnh (phụ trách dự án) · Đã làm hôm nay (người làm)' },
]

/** Loại tin trong nhật ký (TelegramMessageLog.KIND_CHOICES) */
export const LOG_KINDS = [
  { value: '', label: 'Mọi loại tin' },
  { value: 'scheduled', label: 'Theo giờ' },
  { value: 'immediate', label: 'Gửi ngay' },
  { value: 'change', label: 'Đổi lịch' },
  { value: 'removal', label: 'Rút phân công' },
  { value: 'watch', label: 'Giám sát' },
  { value: 'reminder', label: 'Nhắc việc' },
  { value: 'account', label: 'Tài khoản / mật khẩu' },
  { value: 'action', label: 'Bấm nút trên tin' },
  { value: 'alert', label: 'Cảnh báo hệ thống' },
  { value: 'warehouse', label: 'Mượn / trả công cụ - dụng cụ' },
  { value: 'test', label: 'Tin thử' },
]

export const LOG_STATUSES = [
  { value: '', label: 'Mọi kết quả' },
  { value: 'sent', label: 'Đã gửi' },
  { value: 'failed', label: 'Lỗi' },
  { value: 'skipped', label: 'Bỏ qua' },
]

/** Kết quả gửi tin → tông màu theo ý nghĩa */
export const STATUS_TONE = { sent: 'success', skipped: 'warning', failed: 'danger' }

export const formatTime = (value) => (value ? dayjs(value).format('HH:mm DD/MM/YYYY') : '—')

export const fromNow = (value) => {
  if (!value) return 'chưa có'
  const seconds = Math.max(0, dayjs().diff(dayjs(value), 'second'))
  if (seconds < 60) return `${seconds} giây trước`
  if (seconds < 3600) return `${Math.floor(seconds / 60)} phút trước`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} giờ trước`
  return formatTime(value)
}

export const errorText = (error, fallback) => error?.response?.data?.detail || fallback

/** Một dòng cài đặt: nhãn + mô tả bên trái, công tắc bên phải. */
export const SettingSwitch = ({ name, label, desc, disabled }) => (
  <div className="tg-setting">
    <div className="tg-setting-text">
      <div className="tg-setting-label">{label}</div>
      {desc ? <div className="tg-setting-desc">{desc}</div> : null}
    </div>
    <Form.Item name={name} valuePropName="checked" noStyle>
      <Switch disabled={disabled} />
    </Form.Item>
  </div>
)

/** Cặp nhãn – giá trị (thẻ tình trạng của các mục kênh, Tổng quan). */
export const KV = ({ label, children }) => (
  <div className="tg-kv">
    <span className="tg-kv-label">{label}</span>
    <span className="tg-kv-value">{children}</span>
  </div>
)

/** Hướng dẫn thiết lập kênh: thu gọn, mở sẵn khi kênh chưa kết nối. */
export const ChannelGuide = ({ title, steps, defaultOpen }) => (
  <Collapse
    size="small"
    className="tg-guide"
    defaultActiveKey={defaultOpen ? ['guide'] : []}
    items={[{
      key: 'guide',
      label: <span className="tg-tab-label"><QuestionCircleOutlined />{title}</span>,
      children: <ol className="tg-guide-steps">{steps.map((step, index) => <li key={index}>{step}</li>)}</ol>,
    }]}
  />
)

export const Section = ({ title, children, extra }) => (
  <div className="tg-section">
    <div className="tg-section-head">
      <div className="tg-section-title">{title}</div>
      {extra}
    </div>
    {children}
  </div>
)

/**
 * Form của một tab: nạp lại từ cài đặt khi chưa sửa, báo "có thay đổi" lên trang.
 * toForm(settings) → giá trị form; save trả về cài đặt mới (hoặc ném lỗi).
 */
export function useTabForm({ settings, toForm, onDirtyChange }) {
  const [form] = Form.useForm()
  const [dirty, setDirtyState] = useState(false)
  const notify = useRef(onDirtyChange)
  notify.current = onDirtyChange

  const setDirty = (value) => {
    setDirtyState(value)
    notify.current?.(value)
  }

  useEffect(() => {
    if (settings && !dirty) form.setFieldsValue(toForm(settings))
    // toForm là hàm thuần theo settings; chỉ nạp lại khi cài đặt đổi.
  }, [settings])

  const reset = (next) => {
    form.resetFields()
    form.setFieldsValue(toForm(next || settings || {}))
    setDirty(false)
  }

  return { form, dirty, setDirty, reset }
}
