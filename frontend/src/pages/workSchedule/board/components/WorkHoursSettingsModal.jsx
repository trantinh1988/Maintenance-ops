import { useEffect, useState } from 'react'
import { Alert, Checkbox, Form, InputNumber, Modal, Select, TimePicker, message } from 'antd'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import {
  DEFAULT_AFTER_HOURS_GRACE_MINUTES,
  DEFAULT_AUTO_BREAK_MIN_OT_MINUTES,
  DEFAULT_LUNCH_BREAK_MINUTES,
} from '../../../../utils/sundayOvertimeUtils'

/**
 * Ngưỡng OT tự tính của Lịch công tác. Giờ hành chính, ngày nghỉ, nghỉ trưa chỉ xem: nguồn duy nhất là
 * Nhân sự → Cài đặt OT (backend ghi lại vào WorkScheduleSettings khi bản cài đặt có hiệu lực).
 */
export default function WorkHoursSettingsModal({ open, config, onClose, onSave }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    form.setFieldsValue({
      businessHourStart: dayjs().hour(config.businessHourStart).minute(0).second(0),
      businessHourEnd: dayjs().hour(config.businessHourEnd).minute(0).second(0),
      afterHoursGraceMinutes: config.afterHoursGraceMinutes ?? DEFAULT_AFTER_HOURS_GRACE_MINUTES,
      saturdayOff: config.saturdayOff === true,
      sundayOff: config.sundayOff !== false,
      defaultLunchBreakMinutes: config.defaultLunchBreakMinutes ?? DEFAULT_LUNCH_BREAK_MINUTES,
      autoBreakMinOtMinutes: config.autoBreakMinOtMinutes ?? DEFAULT_AUTO_BREAK_MIN_OT_MINUTES,
    })
  }, [open, config, form])

  const submit = async () => {
    try {
      const values = await form.validateFields()
      setSaving(true)
      await onSave({
        businessHourStart: values.businessHourStart.hour(),
        businessHourEnd: values.businessHourEnd.hour(),
        afterHoursGraceMinutes: values.afterHoursGraceMinutes,
        saturdayOff: values.saturdayOff,
        sundayOff: values.sundayOff,
        defaultLunchBreakMinutes: values.defaultLunchBreakMinutes,
        autoBreakMinOtMinutes: values.autoBreakMinOtMinutes,
      })
      message.success('Đã lưu khung giờ hành chính')
      onClose()
    } catch (error) {
      if (error?.errorFields) return
      message.error(error?.response?.data?.detail || error?.response?.data?.business_hour_end?.[0] || 'Lỗi khi lưu cài đặt')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      title="Giờ hành chính & OT tự tính"
      open={open}
      onCancel={onClose}
      onOk={submit}
      okText="Lưu"
      cancelText="Hủy"
      confirmLoading={saving}
      width={520}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="Giờ hành chính, ngày nghỉ và nghỉ trưa sửa ở Nhân sự → Cài đặt OT."
        action={<Link to="/hr/ot-settings?tab=rules">Mở Cài đặt OT</Link>}
      />
      <Form form={form} layout="vertical">
        <Form.Item
          label="Giờ bắt đầu hành chính"
          name="businessHourStart"
          rules={[{ required: true, message: 'Chọn giờ bắt đầu' }]}
          extra="Việc bắt đầu trước giờ này (ngày làm việc) được tính ngoài giờ."
        >
          <TimePicker format="HH:mm" minuteStep={60} style={{ width: '100%' }} disabled />
        </Form.Item>
        <Form.Item
          label="Giờ kết thúc hành chính"
          name="businessHourEnd"
          rules={[{ required: true, message: 'Chọn giờ kết thúc' }]}
          extra="Việc kết thúc sau giờ này (ngày làm việc) được tính ngoài giờ."
        >
          <TimePicker format="HH:mm" minuteStep={60} style={{ width: '100%' }} disabled />
        </Form.Item>
        <Form.Item
          label="Ngưỡng ngoài giờ sau giờ hành chính"
          name="afterHoursGraceMinutes"
          rules={[{ required: true, message: 'Chọn ngưỡng' }]}
          extra="Chỉ tính OT ngày thường khi kết thúc ≥ giờ hành chính + ngưỡng này."
        >
          <Select options={[30, 45, 60].map((m) => ({ value: m, label: `${m} phút` }))} />
        </Form.Item>
        <Form.Item name="saturdayOff" valuePropName="checked">
          <Checkbox disabled>Thứ Bảy là ngày nghỉ (mặc định Thứ Bảy làm việc như Thứ 2–6)</Checkbox>
        </Form.Item>
        <Form.Item name="sundayOff" valuePropName="checked">
          <Checkbox disabled>Chủ nhật là ngày nghỉ (tự tính ngoài giờ — không áp dụng Đội ngoài)</Checkbox>
        </Form.Item>
        <Form.Item
          label="Nghỉ mặc định trừ khỏi OT (phút)"
          name="defaultLunchBreakMinutes"
          rules={[{ required: true, message: 'Nhập phút nghỉ mặc định' }]}
          extra="Dùng khi trừ nghỉ Tự động (vd. Chủ nhật làm cả ca trừ nghỉ trưa)."
        >
          <InputNumber min={0} max={240} step={15} style={{ width: '100%' }} addonAfter="phút" disabled />
        </Form.Item>
        <Form.Item
          label="OT dài tối thiểu để tự trừ nghỉ (phút)"
          name="autoBreakMinOtMinutes"
          rules={[{ required: true, message: 'Nhập ngưỡng' }]}
          extra="Ngày nghỉ: tự trừ nghỉ nếu phủ cả khung giờ hành chính hoặc OT ≥ ngưỡng này."
        >
          <InputNumber min={0} max={1440} step={30} style={{ width: '100%' }} addonAfter="phút" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
