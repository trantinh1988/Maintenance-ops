import { useEffect, useState } from 'react'
import { Button, DatePicker, Form, InputNumber, Switch, Typography, message } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import api, { getResponseObject } from '../../../../utils/api'
import { StatusTag } from '../../../../components/ui'
import { SettingRow, SettingSection } from './SettingRow'
import { defaultEffective, disablePastDays, formatDay, payFromForm, payToForm } from '../otSettingsModel'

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
        ...payFromForm(values),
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
      <SettingSection
        title="Nghỉ bù từ giờ OT"
        desc={(
          <>
            Giờ OT bắt đầu tính từ hết giờ hành chính (ngày thường 17:00, Thứ Bảy 16:00). Chỉ khi nhân viên nghỉ bù
            trên bảng chấm công thì giờ OT ngày thường của tháng mới được dùng: giờ OT cần = giờ hành chính của ca nghỉ
            ÷ hệ số ngày thường, OT trước dùng trước; phần còn lại giữ hệ số. Không nghỉ bù = OT thường. Ngày nghỉ / lễ
            không dùng cho nghỉ bù. Tắt = không cho nghỉ bù từ OT, toàn bộ giờ OT tính công tác phí.
          </>
        )}
      >
        <SettingRow title="Cho nghỉ bù từ giờ OT" help="Bật thì bảng chấm công hiện B / BS / BC cho người còn đủ giờ OT ngày thường.">
          <Form.Item name="convert_enabled" valuePropName="checked" className="ot-field">
            <Switch checkedChildren="Bật" unCheckedChildren="Tắt" />
          </Form.Item>
        </SettingRow>
        <SettingRow title="Giờ OT dùng cho mỗi ca nghỉ bù"
          help="Giờ ca lấy theo giờ hành chính ở tab Quy định tính OT, vào đúng ngày nghỉ bù. Ví dụ hệ số 1,5, OT 3,5h:">
          <div className="ot-comp-examples">
            <div><b>BS</b> ca sáng 08:00–11:30 (T2–T7): 3,5h ÷ 1,5 = 2,33h → còn 1,17h × 1,5</div>
            <div><b>BC</b> ca chiều 13:00–17:00 (T2–T6): 4h ÷ 1,5 = 2,67h → còn 0,83h × 1,5</div>
            <div><b>BC</b> ca chiều 13:00–16:00 (Thứ 7): 3h ÷ 1,5 = 2h → còn 1,5h × 1,5</div>
            <div><b>B</b> cả ngày = ca sáng + ca chiều (T2–T6: 7,5h ÷ 1,5 = 5h)</div>
          </div>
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
