import { useEffect, useMemo, useState } from 'react'
import {
  Alert, Button, Checkbox, Drawer, Dropdown, Form, InputNumber, Select, Spin, Switch, Tag, TimePicker, Typography,
  message,
} from 'antd'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { channelLabel } from '../../utils/botChannel'
import { FormDrawerFooter, FormSection } from '../../components/ui'
import { REPORT_KINDS } from './reportModel'

/**
 * Cài đặt tự gửi báo cáo tổng hợp qua bot Telegram / Zalo (backend services/work_report_bot.py).
 * Ngày = hôm nay tính tới lúc gửi (gồm việc từ trước chưa xong), tuần = tuần trước (T2 → CN), tháng = tháng trước.
 * Mỗi người nhận một báo cáo theo quyền của chính họ.
 */
const fmtNext = (iso) => (iso ? dayjs(iso).format('HH:mm, dd DD/MM/YYYY') : null)
const TEST_LABEL = { day: 'hôm nay', week: 'tuần trước', month: 'tháng trước' }

const AutoSendDrawer = ({ open, onClose, isMobile }) => {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setLoading(true)
    setError('')
    api.get('/work-report/bot/')
      .then((res) => {
        setData(res.data)
        const s = res.data.settings
        form.setFieldsValue({
          ...s,
          send_time: dayjs(s.send_time, 'HH:mm'),
          daily_time: dayjs(s.daily_time || '17:30', 'HH:mm'),
          kinds: s.kinds?.length ? s.kinds : REPORT_KINDS.map((k) => k.key),
        })
      })
      .catch((err) => setError(err?.response?.data?.detail || 'Không tải được cài đặt.'))
      .finally(() => setLoading(false))
  }, [open, form])

  const daily = Form.useWatch('daily_enabled', form)
  const weekly = Form.useWatch('weekly_enabled', form)
  const monthly = Form.useWatch('monthly_enabled', form)
  const recipientIds = Form.useWatch('recipient_ids', form) || []

  const recipients = useMemo(() => data?.recipients || [], [data])
  const unlinked = recipients.filter((r) => recipientIds.includes(r.id) && !r.linked)

  const save = async () => {
    const values = await form.validateFields()
    const kinds = values.kinds?.length === REPORT_KINDS.length ? [] : values.kinds
    setSaving(true)
    try {
      const res = await api.put('/work-report/bot/', {
        ...values,
        kinds,
        send_time: values.send_time ? values.send_time.format('HH:mm') : '07:30',
        daily_time: values.daily_time ? values.daily_time.format('HH:mm') : '17:30',
      })
      setData((d) => ({ ...d, settings: res.data.settings }))
      message.success('Đã lưu cài đặt gửi tự động')
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không lưu được')
    } finally {
      setSaving(false)
    }
  }

  const sendTest = async (frequency) => {
    setTesting(true)
    try {
      await api.post('/work-report/bot/test/', { frequency })
      message.success(`Đã gửi báo cáo ${TEST_LABEL[frequency]} cho bạn`)
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không gửi được')
    } finally {
      setTesting(false)
    }
  }

  const settings = data?.settings
  const weekdays = data?.weekdays || []
  const nextLines = [
    settings?.next_day && `Báo cáo ngày: ${fmtNext(settings.next_day)}`,
    settings?.next_week && `Báo cáo tuần: ${fmtNext(settings.next_week)}`,
    settings?.next_month && `Báo cáo tháng: ${fmtNext(settings.next_month)}`,
  ].filter(Boolean)

  return (
    <Drawer
      title="Gửi báo cáo tự động qua bot"
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 520}
      placement={isMobile ? 'bottom' : 'right'}
      height={isMobile ? '92%' : undefined}
      destroyOnClose
      footer={(
        <FormDrawerFooter summary={nextLines.length ? nextLines.join(' · ') : 'Chưa bật gửi tự động'}>
          <Dropdown
            menu={{
              items: [
                { key: 'day', label: 'Báo cáo hôm nay' },
                { key: 'week', label: 'Báo cáo tuần trước' },
                { key: 'month', label: 'Báo cáo tháng trước' },
              ],
              onClick: ({ key }) => sendTest(key),
            }}
          >
            <Button loading={testing} disabled={loading}>Gửi thử cho tôi</Button>
          </Dropdown>
          <Button type="primary" onClick={save} loading={saving} disabled={loading || !!error}>Lưu</Button>
        </FormDrawerFooter>
      )}
    >
      {error ? <Alert type="error" showIcon message={error} /> : null}
      <Spin spinning={loading}>
        <Form form={form} layout="vertical" requiredMark={false}>
          <FormSection
            title="Lịch gửi"
            tooltip="Ngày = việc tính tới lúc gửi trong ngày (gồm việc từ trước chưa xong), gửi mỗi ngày theo giờ riêng. Tuần = Thứ Hai → Chủ nhật tuần trước; tháng = tháng trước, gửi lúc «Giờ gửi tuần / tháng» — máy chủ tắt đúng ngày gửi thì gửi bù trong 2 ngày sau."
          >
            <div className="wr-bot-row">
              <Form.Item name="daily_enabled" valuePropName="checked" label="Báo cáo ngày">
                <Switch />
              </Form.Item>
              <Form.Item name="daily_time" label="Giờ gửi">
                <TimePicker disabled={!daily} format="HH:mm" minuteStep={5} allowClear={false} inputReadOnly={isMobile} />
              </Form.Item>
              <Form.Item name="daily_skip_sunday" valuePropName="checked" label=" ">
                <Checkbox disabled={!daily}>Bỏ Chủ nhật</Checkbox>
              </Form.Item>
            </div>
            <div className="wr-bot-row">
              <Form.Item name="weekly_enabled" valuePropName="checked" label="Báo cáo tuần">
                <Switch />
              </Form.Item>
              <Form.Item name="weekly_weekday" label="Gửi vào">
                <Select
                  disabled={!weekly}
                  style={{ minWidth: 130 }}
                  options={weekdays.map((label, value) => ({ value, label }))}
                />
              </Form.Item>
            </div>
            <div className="wr-bot-row">
              <Form.Item name="monthly_enabled" valuePropName="checked" label="Báo cáo tháng">
                <Switch />
              </Form.Item>
              <Form.Item name="monthly_day" label="Ngày gửi" tooltip="Ngày 1–28 hằng tháng">
                <InputNumber disabled={!monthly} min={1} max={28} addonBefore="Ngày" style={{ width: 130 }} />
              </Form.Item>
            </div>
            <Form.Item name="send_time" label="Giờ gửi tuần / tháng">
              <TimePicker format="HH:mm" minuteStep={5} allowClear={false} inputReadOnly={isMobile} />
            </Form.Item>
          </FormSection>
          <FormSection title="Nội dung" tooltip="Ảnh bảng số liệu: mỗi loại việc một dòng Tổng · Lên lịch · Đang làm · Đã xong · Quá hạn · Đúng hạn, kèm link mở báo cáo đầy đủ.">
            <Form.Item
              name="kinds"
              label="Loại việc"
              rules={[{ required: true, type: 'array', min: 1, message: 'Chọn ít nhất một loại việc' }]}
            >
              <Checkbox.Group options={REPORT_KINDS.map((k) => ({ value: k.key, label: k.label }))} />
            </Form.Item>
          </FormSection>
          <FormSection
            title="Người nhận"
            tooltip="Chỉ tài khoản có quyền Xem Báo cáo tổng hợp. Mỗi người nhận số liệu theo quyền của chính họ (khối không được xem bị bỏ, doanh thu chỉ khi có quyền Doanh thu)."
          >
            <Form.Item name="recipient_ids">
              <Select
                mode="multiple"
                placeholder="Chọn người nhận"
                optionFilterProp="label"
                options={recipients.map((r) => ({
                  value: r.id,
                  label: r.name,
                  desc: r.linked ? channelLabel(r.channel) || 'Đã liên kết' : 'Chưa liên kết bot',
                  linked: r.linked,
                }))}
                optionRender={(opt) => (
                  <span>
                    {opt.data.label}{' '}
                    <Tag color={opt.data.linked ? 'blue' : 'orange'} style={{ marginInlineStart: 4 }}>
                      {opt.data.desc}
                    </Tag>
                  </span>
                )}
              />
            </Form.Item>
            {unlinked.length ? (
              <Alert
                type="warning"
                showIcon
                message={`${unlinked.map((r) => r.name).join(', ')} chưa liên kết Telegram / Zalo nên sẽ không nhận được.`}
              />
            ) : null}
          </FormSection>
          {settings?.updated_by_name ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              Lưu lần cuối bởi {settings.updated_by_name} · {dayjs(settings.updated_at).format('HH:mm DD/MM/YYYY')}
            </Typography.Text>
          ) : null}
        </Form>
      </Spin>
    </Drawer>
  )
}

export default AutoSendDrawer
