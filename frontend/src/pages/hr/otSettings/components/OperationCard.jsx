import { useEffect, useState } from 'react'
import { Button, Checkbox, Form, InputNumber, Select, Switch, Typography, message } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import api from '../../../../utils/api'
import { StatusTag } from '../../../../components/ui'
import { SettingRow, SettingSection } from './SettingRow'

const { Text } = Typography
const errorText = (err, fallback) => err?.response?.data?.detail || fallback

/**
 * Tab «Bật & phạm vi»: bật ghi nhận OT, loại ngày được bắt đầu OT, người phụ trách áp dụng (chạy thử),
 * nhắc trong phiếu đang chạy. Một bản duy nhất, có hiệu lực ngay (không theo phiên bản như Quy định tính OT).
 * API cũ hr/overtime-review/settings/ — trước đây sửa ở Chấm công → Ngoài giờ → Cài đặt OT.
 */
export default function OperationCard({ onSaved, onStatus, onDirtyChange }) {
  const [form] = Form.useForm()
  const [data, setData] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const enabled = Form.useWatch('enabled', form)

  useEffect(() => {
    let alive = true
    api.get('/hr/overtime-review/settings/')
      .then((res) => {
        if (!alive) return
        setData(res.data)
        form.setFieldsValue(res.data.settings)
        setDirty(false)
        onStatus?.(Boolean(res.data.settings?.enabled))
      })
      .catch((err) => message.error(errorText(err, 'Không tải được phần Bật & phạm vi OT')))
    return () => { alive = false }
  }, [form, onStatus])

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const res = await api.put('/hr/overtime-review/settings/', { ...values, pilot_lead_ids: values.pilot_lead_ids || [] })
      setData(res.data)
      form.setFieldsValue(res.data.settings)
      setDirty(false)
      onStatus?.(Boolean(res.data.settings.enabled))
      message.success(res.data.settings.enabled ? 'Đã lưu — ghi nhận OT đang BẬT' : 'Đã lưu — ghi nhận OT đang TẮT')
      onSaved?.()
    } catch (err) {
      if (!err?.errorFields) message.error(errorText(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  const canEdit = Boolean(data?.can_edit)
  const hours = (min, max) => <InputNumber min={min} max={max} addonAfter="giờ" className="ot-input-number" />

  return (
    <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
      <SettingSection
        title="Bật ghi nhận OT"
        desc="Có hiệu lực ngay khi lưu, không theo «Áp dụng từ ngày» như Quy định tính OT."
        extra={data ? <StatusTag tone={enabled ? 'success' : 'neutral'}>{enabled ? 'Đang bật' : 'Đang tắt'}</StatusTag> : null}
      >
        {!data ? <div className="ot-loading" /> : (
          <>
            <SettingRow title="Ghi nhận OT bằng phiếu"
              help="Bật: hiện nút OT trên Telegram và Bảng công việc, gửi nhắc, tạo phiếu OT. Tắt: không nút, không nhắc, không tạo phiếu mới.">
              <Form.Item name="enabled" valuePropName="checked" className="ot-field">
                <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
              </Form.Item>
            </SettingRow>
            <SettingRow title="Được bắt đầu OT vào"
              help="Giờ hành chính và ngày nghỉ hằng tuần theo tab Quy định tính OT; ngày lễ theo tab Ngày lễ.">
              <div className="ot-checks">
                <Form.Item name="allow_weekday" valuePropName="checked" noStyle>
                  <Checkbox>Ngoài giờ hành chính ngày làm việc</Checkbox>
                </Form.Item>
                <Form.Item name="allow_rest_day" valuePropName="checked" noStyle>
                  <Checkbox>Ngày nghỉ hằng tuần</Checkbox>
                </Form.Item>
                <Form.Item name="allow_holiday" valuePropName="checked" noStyle>
                  <Checkbox>Ngày lễ</Checkbox>
                </Form.Item>
              </div>
            </SettingRow>
            <SettingRow title="Người phụ trách được dùng OT"
              help="Để trống = mọi người phụ trách. Chọn vài người để chạy thử trước khi áp dụng toàn công ty.">
              <Form.Item name="pilot_lead_ids" className="ot-field">
                <Select
                  mode="multiple"
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="Tất cả người phụ trách"
                  options={(data?.lead_options || []).map((person) => ({
                    value: person.id,
                    label: person.department ? `${person.name} · ${person.department}` : person.name,
                  }))}
                />
              </Form.Item>
            </SettingRow>
          </>
        )}
      </SettingSection>

      <SettingSection title="Theo dõi phiếu đang OT"
        desc="Áp dụng cho phiếu đã bắt đầu, chưa bấm Xong việc.">
        {!data ? <div className="ot-loading" /> : (
          <>
            <SettingRow title="Nhắc khi phiếu không có cập nhật"
              help="Phiếu đang OT quá số giờ này mà không có ảnh hay ghi chú mới thì bot Telegram nhắc người làm.">
              <Form.Item name="remind_idle_hours" rules={[{ required: true, message: 'Nhập số' }]} className="ot-field">
                {hours(1, 24)}
              </Form.Item>
            </SettingRow>
            <SettingRow title="Gắn cờ phiếu OT quá dài"
              help="Một người OT quá số giờ này trong một phiếu thì gắn cờ để quản lý xem lại trước khi duyệt.">
              <Form.Item name="long_session_hours" rules={[{ required: true, message: 'Nhập số' }]} className="ot-field">
                {hours(4, 48)}
              </Form.Item>
            </SettingRow>
          </>
        )}
      </SettingSection>

      {canEdit ? (
        <div className="ot-savebar">
          <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>Lưu</Button>
          {dirty ? <Text type="warning">Có thay đổi chưa lưu</Text> : <Text type="secondary">Đã lưu</Text>}
        </div>
      ) : null}
    </Form>
  )
}
