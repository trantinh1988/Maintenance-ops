import { useEffect, useMemo, useState } from 'react'
import { Alert, Button, Form, Input, InputNumber, Modal, Select, Space, TimePicker, message } from 'antd'
import dayjs from 'dayjs'
import {
  buildOvertimeNotePayload,
  formatOtPreviewLabel,
  isOffDayDate,
  OVERNIGHT_RANGE_HINT,
  previewOtHours,
} from '../../../../utils/sundayOvertimeUtils'
import { saveJobDayOt } from '../otNotes'

/** Ghi / xóa giờ OT của một việc trong một ngày (chỉ Kỹ thuật — Đội ngoài không có OT). */
export default function OtNoteModal({ target, scheduleConfig, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const open = Boolean(target)
  const dateStr = target?.day?.date
  const offDay = useMemo(() => (dateStr ? isOffDayDate(dateStr, scheduleConfig) : false), [dateStr, scheduleConfig])

  useEffect(() => {
    if (!open) return
    form.setFieldsValue({
      range: [dayjs('17:00', 'HH:mm'), dayjs('20:00', 'HH:mm')],
      breakMode: offDay ? 'auto' : 'none',
      breakMinutes: 0,
      note: '',
    })
  }, [open, offDay, form])

  const range = Form.useWatch('range', form)
  const breakMode = Form.useWatch('breakMode', form)
  const breakMinutes = Form.useWatch('breakMinutes', form)
  const preview = range?.[0] && range?.[1]
    ? previewOtHours({
      timeFrom: range[0], timeTo: range[1], breakMode: breakMode || 'auto', breakMinutes, isOffDay: offDay, config: scheduleConfig,
    })
    : null

  const run = async (payload) => {
    setSaving(true)
    try {
      await saveJobDayOt(target.job, dateStr, payload)
      message.success(payload ? 'Đã ghi giờ OT' : 'Đã xóa OT ngày này')
      onSaved?.()
    } catch (err) {
      message.error(err?.response?.data?.detail || 'Không lưu được giờ OT')
    } finally {
      setSaving(false)
    }
  }

  const submit = async () => {
    const values = await form.validateFields()
    const [from, to] = values.range
    await run(buildOvertimeNotePayload({
      timeFrom: from.format('HH:mm'),
      timeTo: to.format('HH:mm'),
      note: values.note || '',
      breakMode: values.breakMode || 'auto',
      breakMinutes: values.breakMinutes,
    }))
  }

  const job = target?.job
  return (
    <Modal
      title={dateStr ? `Giờ OT — ${dayjs(dateStr).format('DD/MM/YYYY')}` : 'Giờ OT'}
      open={open}
      onCancel={onClose}
      destroyOnClose
      width={500}
      footer={(
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <Button danger loading={saving} onClick={() => run(null)}>Xóa OT ngày này</Button>
          <Space>
            <Button onClick={onClose}>Hủy</Button>
            <Button type="primary" loading={saving} onClick={submit}>Lưu</Button>
          </Space>
        </div>
      )}
    >
      {job ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message={`${job.source_label}: ${job.title || job.site_name || ''}`}
          description="Áp dụng cho mọi nhân viên Kỹ thuật có tên trên lưới việc này ngày đó. Việc đang dùng Phiên OT thì giờ lấy từ phiên, không theo ô này."
        />
      ) : null}
      <Form form={form} layout="vertical">
        <Form.Item
          label="Khoảng thời gian OT"
          name="range"
          rules={[{ required: true, message: 'Chọn khoảng thời gian OT' }]}
          extra={OVERNIGHT_RANGE_HINT}
        >
          <TimePicker.RangePicker order={false} format="HH:mm" minuteStep={15} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label="Cách trừ nghỉ" name="breakMode">
          <Select
            options={[
              { value: 'auto', label: 'Tự động (ngày nghỉ dài / full ca)' },
              { value: 'manual', label: 'Nhập tay số phút nghỉ' },
              { value: 'none', label: 'Không trừ nghỉ' },
            ]}
          />
        </Form.Item>
        {breakMode === 'manual' ? (
          <Form.Item label="Phút nghỉ" name="breakMinutes">
            <InputNumber min={0} max={240} step={15} style={{ width: '100%' }} addonAfter="phút" />
          </Form.Item>
        ) : null}
        <Form.Item label="Ghi chú" name="note">
          <Input.TextArea rows={2} maxLength={500} placeholder="VD: Thi công ngoài giờ" />
        </Form.Item>
        {preview ? <Alert type="success" showIcon message={formatOtPreviewLabel(preview)} /> : null}
      </Form>
    </Modal>
  )
}
