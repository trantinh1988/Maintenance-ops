import { useCallback, useEffect, useState } from 'react'
import { Alert, Button, Card, Checkbox, InputNumber, Select, Space, Switch, TimePicker, Typography, message } from 'antd'
import { BellOutlined, SaveOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getResponseObject } from '../../utils/api'
import { StatusTag } from '../../components/ui'
import { WORK_KINDS, errorText } from './shared'

const { Text } = Typography

const comparable = ({ candidates, ...rest }) => rest

/**
 * Nhắc việc qua bot (services/telegram_reminders.py): nhắc người phụ trách bấm Bắt đầu, báo quản lý,
 * nhắc cập nhật cuối ngày (ghi chú · ảnh · Đã làm hôm nay). Lưu riêng, không chung nút Lưu của mục Gửi việc.
 */
export default function ReminderCard({ canEdit }) {
  const [saved, setSaved] = useState(undefined)
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    try {
      const response = await api.get('/system/telegram/reminders/')
      const settings = getResponseObject(response)?.settings ?? null
      setSaved(settings)
      setDraft(settings)
    } catch {
      setSaved(null)
      message.error('Không tải được cài đặt nhắc việc')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const dirty = Boolean(draft && saved)
    && JSON.stringify(comparable(draft)) !== JSON.stringify(comparable(saved))
  const patch = (value) => setDraft((current) => ({ ...current, ...value }))

  const save = async () => {
    setSaving(true)
    try {
      const response = await api.put('/system/telegram/reminders/', comparable(draft))
      const settings = getResponseObject(response)?.settings ?? draft
      setSaved(settings)
      setDraft(settings)
      message.success('Đã lưu cài đặt nhắc việc')
    } catch (error) {
      message.error(errorText(error, 'Không lưu được cài đặt nhắc việc'))
    } finally {
      setSaving(false)
    }
  }

  const disabled = !canEdit || !draft
  const kindsValue = draft?.kinds?.length ? draft.kinds : WORK_KINDS.map((item) => item.kind)
  const people = (draft?.candidates || []).map((person) => ({
    value: person.id,
    label: `${person.name}${person.channel === 'zalo' ? ' (Zalo)' : ''}`,
  }))

  return (
    <Card
      className="glass"
      style={{ marginTop: 16 }}
      loading={saved === undefined}
      title={(
        <Space size={8} wrap>
          <BellOutlined />
          <span>Nhắc việc</span>
          {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : null}
        </Space>
      )}
      extra={canEdit && draft ? (
        <Space size={8}>
          {dirty ? <Button size="small" onClick={() => setDraft(saved)}>Hoàn tác</Button> : null}
          <Button size="small" type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>
            Lưu
          </Button>
        </Space>
      ) : null}
    >
      {saved === null ? (
        <Alert type="warning" showIcon message="Máy chủ chưa cập nhật CSDL (migrate) cho phần nhắc việc." />
      ) : draft ? (
        <>
          <Text type="secondary" className="tg-intro">
            Bot chỉ nhắc người phụ trách, chỉ việc có lịch hôm nay trên lưới phân công. Tin có sẵn nút để bấm ngay.
            Bảo trì cùng công trình gom một tin như tin việc hằng ngày.
          </Text>

          <div className="tg-setting">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Nhắc bấm Bắt đầu</div>
              <div className="tg-setting-desc">
                Tới giờ làm (giờ bắt đầu trên phiếu, không có thì giờ vào ca) cộng số phút dưới mà việc vẫn «Chờ thực hiện»
                → một tin nhắc kèm nút Bắt đầu. Chỉ ngày đầu của việc; những ngày sau nằm trong tin cuối ngày.
              </div>
            </div>
            <Switch checked={draft.start_enabled} disabled={disabled} onChange={(value) => patch({ start_enabled: value })} />
          </div>

          <div className="tg-setting">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Nhắc sau giờ làm</div>
            </div>
            <InputNumber
              min={0}
              max={240}
              addonAfter="phút"
              disabled={disabled || !draft.start_enabled}
              value={draft.start_delay_minutes}
              onChange={(value) => patch({ start_delay_minutes: value ?? 0 })}
            />
          </div>

          <div className="tg-setting">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Báo quản lý khi vẫn chưa bắt đầu</div>
              <div className="tg-setting-desc">Sau số phút dưới kể từ tin nhắc mà vẫn chưa bắt đầu → một tin cho người nhận đã chọn.</div>
            </div>
            <Switch
              checked={draft.escalate_enabled}
              disabled={disabled || !draft.start_enabled}
              onChange={(value) => patch({ escalate_enabled: value })}
            />
          </div>

          {draft.start_enabled && draft.escalate_enabled ? (
            <div className="tg-setting tg-setting-block">
              <Space wrap size={8} style={{ width: '100%' }}>
                <InputNumber
                  min={10}
                  max={480}
                  addonBefore="Sau"
                  addonAfter="phút"
                  disabled={disabled}
                  value={draft.escalate_minutes}
                  onChange={(value) => patch({ escalate_minutes: value ?? 60 })}
                />
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="Người nhận (đã liên kết Telegram / Zalo)"
                  style={{ minWidth: 280, flex: 1 }}
                  disabled={disabled}
                  value={draft.escalate_user_ids}
                  options={people}
                  onChange={(value) => patch({ escalate_user_ids: value })}
                />
              </Space>
            </div>
          ) : null}

          <div className="tg-setting">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Nhắc cập nhật cuối ngày</div>
              <div className="tg-setting-desc">
                Mỗi người phụ trách một tin / ngày: việc còn mở có lịch hôm nay mà thiếu ghi chú, ảnh hiện trường hoặc
                «Đã làm hôm nay» (ngày cuối: Xác nhận hoàn thành). Đủ cả thì không nhắc.
              </div>
            </div>
            <Switch checked={draft.day_end_enabled} disabled={disabled} onChange={(value) => patch({ day_end_enabled: value })} />
          </div>

          <div className="tg-setting">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Giờ nhắc cuối ngày</div>
            </div>
            <TimePicker
              format="HH:mm"
              minuteStep={5}
              allowClear={false}
              disabled={disabled || !draft.day_end_enabled}
              value={draft.day_end_time ? dayjs(draft.day_end_time, 'HH:mm') : null}
              onChange={(value) => patch({ day_end_time: value ? value.format('HH:mm') : '17:00' })}
            />
          </div>

          <div className="tg-setting tg-setting-block">
            <div className="tg-setting-text">
              <div className="tg-setting-label">Loại việc được nhắc</div>
            </div>
            <Checkbox.Group
              disabled={disabled || !(draft.start_enabled || draft.day_end_enabled)}
              value={kindsValue}
              onChange={(value) => patch({ kinds: value.length === WORK_KINDS.length ? [] : value })}
              options={WORK_KINDS.map((item) => ({ value: item.kind, label: item.label }))}
            />
          </div>
        </>
      ) : null}
    </Card>
  )
}
