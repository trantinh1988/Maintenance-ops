import { useEffect, useState } from 'react'
import { Button, DatePicker, Form, InputNumber, Typography, message } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../../../utils/api'
import { StatusTag } from '../../../../components/ui'
import { SettingRow, SettingSection } from './SettingRow'
import { defaultEffective, disablePastDays, formatDay, payToForm } from '../otSettingsModel'

const { Text } = Typography

/** Tab «Hệ số lương» (đặc tả 11.7) — chỉ quyền «Sửa hệ số lương» (Nhân sự / Kế toán). Phiên bản riêng. */
export default function PayRateCard({ data, canEdit, onSaved, onDirtyChange }) {
  const [form] = Form.useForm()
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const current = data?.pay?.current

  useEffect(() => {
    if (!current) return
    form.setFieldsValue({ ...payToForm(current), effective_from: defaultEffective() })
    setDirty(false)
  }, [current, form])

  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  const save = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      const response = await api.post('/hr/ot-settings/pay/', {
        ...values,
        effective_from: values.effective_from.format('YYYY-MM-DD'),
      })
      setDirty(false)
      message.success('Đã lưu hệ số lương OT')
      onSaved(getResponseObject(response))
    } catch (error) {
      if (!error?.errorFields) message.error(error?.response?.data?.detail || 'Không lưu được hệ số lương')
    } finally {
      setSaving(false)
    }
  }

  const upcoming = data?.pay?.upcoming || []
  const rate = (name, percent = false) => (
    <Form.Item name={name} className="ot-field">
      <InputNumber min={0} max={percent ? 300 : 10} step={0.1} className="ot-input-number"
        addonAfter={percent ? '%' : '× lương giờ'} />
    </Form.Item>
  )

  return (
    <Form form={form} layout="vertical" disabled={!canEdit} onValuesChange={() => setDirty(true)}>
      <SettingSection
        title="Hệ số lương OT"
        desc={(
          <>
            Đang áp dụng {current?.saved ? `từ ${formatDay(current.effective_from)}` : 'giá trị mặc định'}
            {upcoming.length ? ` · đã lên lịch: ${upcoming.map((row) => formatDay(row.effective_from)).join(', ')}` : ''}.
            {' '}Loại ngày (thường / nghỉ / lễ) theo tab Quy định tính OT và tab Ngày lễ.
          </>
        )}
        extra={canEdit ? null : <StatusTag tone="neutral">Chỉ Nhân sự / Kế toán sửa</StatusTag>}
      >
        <SettingRow title="OT ngày làm việc" help="Giờ OT ngoài giờ hành chính của ngày làm việc bình thường.">
          {rate('weekday_rate')}
        </SettingRow>
        <SettingRow title="OT ngày nghỉ hằng tuần" help="Làm vào ngày nghỉ hằng tuần (vd. Chủ nhật).">
          {rate('rest_day_rate')}
        </SettingRow>
        <SettingRow title="OT ngày lễ" help="Đối chiếu Bộ luật Lao động 2019, Điều 98. Để trống = chưa áp dụng.">
          {rate('holiday_rate')}
        </SettingRow>
        <SettingRow title="Phụ cấp làm đêm"
          help="Cộng thêm cho phút OT trong khung giờ đêm (Nghị định 145/2020/NĐ-CP). Để trống = chưa áp dụng.">
          {rate('night_allowance_percent', true)}
        </SettingRow>
      </SettingSection>
      {canEdit ? (
        <div className="ot-savebar">
          <Form.Item name="effective_from" label="Áp dụng từ ngày" rules={[{ required: true, message: 'Chọn ngày' }]} className="ot-field">
            <DatePicker format="DD/MM/YYYY" disabledDate={disablePastDays} allowClear={false} />
          </Form.Item>
          <Button type="primary" icon={<SaveOutlined />} loading={saving} disabled={!dirty} onClick={save}>Lưu hệ số</Button>
          {dirty ? <StatusTag tone="warning">Chưa lưu</StatusTag> : <Text type="secondary">Phiếu cũ không bị tính lại</Text>}
        </div>
      ) : null}
    </Form>
  )
}
