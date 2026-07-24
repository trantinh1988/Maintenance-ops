import { useState, useEffect } from 'react'
import { Drawer, Form, Select, DatePicker, Input, Alert, Tag, Button, Space } from 'antd'
import dayjs from 'dayjs'
import useIsMobile from '../../../hooks/useIsMobile'

const { RangePicker } = DatePicker
const { TextArea } = Input
const { Option } = Select

const LEAVE_TYPE_OPTIONS = [
  { value: 'MORNING',   label: 'Nghỉ nửa buổi sáng',  color: 'gold' },
  { value: 'AFTERNOON', label: 'Nghỉ nửa buổi chiều', color: 'orange' },
  { value: 'FULL_DAY',  label: 'Nghỉ cả ngày',         color: 'red' },
  { value: 'MULTI_DAY', label: 'Nghỉ nhiều ngày',       color: 'volcano' },
]

/** Đếm ngày nghỉ trong khoảng, không tính Chủ nhật. */
const countWorkingLeaveDays = (start, end) => {
  if (!start || !end) return 0
  let count = 0
  let d = start.startOf('day')
  const last = end.startOf('day')
  while (d.isBefore(last) || d.isSame(last, 'day')) {
    if (d.day() !== 0) count++
    d = d.add(1, 'day')
  }
  return count
}

/**
 * Drawer tạo / sửa đơn nghỉ phép.
 * Props:
 *   open            - boolean
 *   employees       - array [{ id, full_name, department }]
 *   initialEmployee - số id (nếu tạo từ row nhân viên)
 *   initialDate     - dayjs (nếu click từ ô bảng chấm công)
 *   initialRecord   - object leave (chế độ sửa)
 *   onConfirm(data) - fn async
 *   onCancel()
 */
const LeaveRequestModal = ({
  open,
  employees = [],
  initialEmployee,
  initialDate,
  initialRecord,
  onConfirm,
  onCancel,
}) => {
  const isMobile = useIsMobile()
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [leaveType, setLeaveType] = useState('FULL_DAY')
  const isEdit = Boolean(initialRecord?.id)

  useEffect(() => {
    if (!open) return
    form.resetFields()
    if (initialRecord) {
      const type = initialRecord.leave_type || 'FULL_DAY'
      setLeaveType(type)
      const start = initialRecord.start_date ? dayjs(initialRecord.start_date) : null
      const end = initialRecord.end_date ? dayjs(initialRecord.end_date) : start
      form.setFieldsValue({
        employee: initialRecord.employee,
        leave_type: type,
        reason: initialRecord.reason || '',
        single_date: type === 'MULTI_DAY' ? undefined : start,
        date_range: type === 'MULTI_DAY' && start && end ? [start, end] : undefined,
      })
      return
    }
    setLeaveType('FULL_DAY')
    if (initialEmployee) form.setFieldValue('employee', initialEmployee)
    if (initialDate) {
      form.setFieldValue('single_date', initialDate)
      form.setFieldValue('date_range', [initialDate, initialDate])
    }
  }, [open, initialEmployee, initialDate, initialRecord, form])

  const handleTypeChange = (val) => {
    setLeaveType(val)
    form.setFieldsValue({ single_date: undefined, date_range: undefined })
  }

  const handleOk = async () => {
    try {
      const values = await form.validateFields()
      setLoading(true)

      let start_date, end_date
      if (values.leave_type === 'MULTI_DAY') {
        start_date = values.date_range[0].format('YYYY-MM-DD')
        end_date   = values.date_range[1].format('YYYY-MM-DD')
      } else {
        const d = values.single_date.format('YYYY-MM-DD')
        start_date = d
        end_date   = d
      }

      await onConfirm({
        employee:   values.employee,
        leave_type: values.leave_type,
        start_date,
        end_date,
        reason:     values.reason || '',
      })
      form.resetFields()
    } catch {
      // validation handled by Form
    } finally {
      setLoading(false)
    }
  }

  const isMultiDay = leaveType === 'MULTI_DAY'
  const isSingleDay = !isMultiDay

  return (
    <Drawer
      title={isEdit ? 'Sửa đơn nghỉ phép' : 'Tạo đơn nghỉ phép'}
      open={open}
      onClose={() => { form.resetFields(); onCancel() }}
      className="mnt-form-drawer"
      width={isMobile ? '100%' : 'min(520px, 96vw)'}
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={() => { form.resetFields(); onCancel() }}>Đóng</Button>
          <Button type="primary" loading={loading} onClick={handleOk}>
            {isEdit ? 'Lưu' : 'Tạo đơn'}
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" initialValues={{ leave_type: 'FULL_DAY' }}>
        <Form.Item
          name="employee"
          label="Nhân viên"
          rules={[{ required: true, message: 'Chọn nhân viên' }]}
        >
          <Select
            showSearch
            placeholder="Tìm kiếm nhân viên..."
            optionFilterProp="label"
            disabled={isEdit}
            options={employees.map(e => ({
              value: e.id,
              label: `${e.full_name}${e.department ? ` (${e.department})` : ''}`,
            }))}
          />
        </Form.Item>

        <Form.Item name="leave_type" label="Loại nghỉ phép">
          <Select onChange={handleTypeChange}>
            {LEAVE_TYPE_OPTIONS.map(o => (
              <Option key={o.value} value={o.value}>
                <Tag color={o.color} style={{ margin: 0, marginRight: 8 }}>{o.label.split(' ')[1]?.[0] || 'V'}</Tag>
                {o.label}
              </Option>
            ))}
          </Select>
        </Form.Item>

        {isSingleDay && (
          <Form.Item
            name="single_date"
            label="Ngày nghỉ"
            rules={[{ required: true, message: 'Chọn ngày nghỉ' }]}
          >
            <DatePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
          </Form.Item>
        )}

        {isMultiDay && (
          <Form.Item
            name="date_range"
            label="Từ ngày – Đến ngày"
            rules={[{ required: true, message: 'Chọn khoảng ngày nghỉ' }]}
          >
            <RangePicker format="DD/MM/YYYY" style={{ width: '100%' }} />
          </Form.Item>
        )}

        {isMultiDay && (
          <Form.Item noStyle shouldUpdate={(prev, cur) => prev.date_range !== cur.date_range}>
            {({ getFieldValue }) => {
              const range = getFieldValue('date_range')
              if (!range?.[0] || !range?.[1]) return null
              const total = countWorkingLeaveDays(range[0], range[1])
              const calendarDays = range[1].diff(range[0], 'day') + 1
              const sundays = calendarDays - total
              return (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message={`Tổng số ngày nghỉ: ${total}${sundays > 0 ? ` (trừ ${sundays} Chủ nhật)` : ''}`}
                  description="Các ngày liền kề (kể cả qua Chủ nhật) sẽ được gộp thành 1 đơn nghỉ phép."
                />
              )
            }}
          </Form.Item>
        )}

        <Form.Item name="reason" label="Lý do nghỉ phép">
          <TextArea rows={2} placeholder="Lý do (bệnh, việc gia đình, du lịch...)" maxLength={300} showCount />
        </Form.Item>
      </Form>

      {leaveType === 'MORNING' && (
        <Alert type="info" showIcon message="Nghỉ nửa buổi sáng sẽ ghi ký hiệu S trên bảng chấm công." style={{ marginTop: 8 }} />
      )}
      {leaveType === 'AFTERNOON' && (
        <Alert type="info" showIcon message="Nghỉ nửa buổi chiều sẽ ghi ký hiệu C trên bảng chấm công." style={{ marginTop: 8 }} />
      )}
    </Drawer>
  )
}

export default LeaveRequestModal
