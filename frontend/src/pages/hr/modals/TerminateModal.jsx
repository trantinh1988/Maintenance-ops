import { useState } from 'react'
import { Drawer, Form, DatePicker, Input, Alert, Space, Typography, Divider, Button } from 'antd'
import { WarningOutlined } from '@ant-design/icons'
import dayjs from 'dayjs'

const { Text } = Typography
const { TextArea } = Input

/**
 * Drawer xác nhận nghỉ việc nhân viên.
 * Props:
 *   open        - boolean
 *   employee    - object { id, full_name, department, role }
 *   onConfirm(values) - fn async, gọi API terminate
 *   onCancel()  - đóng drawer
 */
const TerminateModal = ({ open, employee, onConfirm, onCancel }) => {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)

  const handleOk = async () => {
    try {
      const values = await form.validateFields()
      setLoading(true)
      await onConfirm({
        termination_date: values.termination_date.format('YYYY-MM-DD'),
        reason: values.reason || '',
      })
      form.resetFields()
    } catch (err) {
      // validation error handled by Form
    } finally {
      setLoading(false)
    }
  }

  const handleCancel = () => {
    form.resetFields()
    onCancel()
  }

  return (
    <Drawer
      title={
        <Space>
          <WarningOutlined style={{ color: '#ff4d4f' }} />
          <span>Xác nhận nghỉ việc</span>
        </Space>
      }
      open={open}
      onClose={handleCancel}
      width="min(480px, 96vw)"
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={handleCancel}>Đóng</Button>
          <Button danger type="primary" loading={loading} onClick={handleOk}>
            Xác nhận nghỉ việc
          </Button>
        </Space>
      }
    >
      {employee && (
        <>
          <Alert
            type="warning"
            showIcon
            message="Lưu ý"
            description={
              <span>
                Thao tác này sẽ <Text strong>khóa tài khoản</Text> và đánh dấu nhân viên{' '}
                <Text strong style={{ color: '#ff4d4f' }}>{employee.full_name}</Text> là đã nghỉ việc.
                Hành động này có thể hoàn tác bằng chức năng "Khôi phục".
              </span>
            }
            style={{ marginBottom: 16 }}
          />
          <div style={{ background: '#fafafa', padding: '10px 16px', borderRadius: 8, marginBottom: 16 }}>
            <Space direction="vertical" size={2}>
              <Text type="secondary" style={{ fontSize: 12 }}>Nhân viên</Text>
              <Text strong>{employee.full_name}</Text>
              {employee.department && <Text type="secondary" style={{ fontSize: 12 }}>{employee.department}</Text>}
            </Space>
          </div>
          <Divider style={{ margin: '12px 0' }} />
        </>
      )}
      <Form form={form} layout="vertical">
        <Form.Item
          name="termination_date"
          label="Ngày nghỉ việc chính thức"
          rules={[{ required: true, message: 'Vui lòng chọn ngày nghỉ việc' }]}
          initialValue={dayjs()}
        >
          <DatePicker
            format="DD/MM/YYYY"
            style={{ width: '100%' }}
            placeholder="Chọn ngày nghỉ việc"
          />
        </Form.Item>
        <Form.Item
          name="reason"
          label="Lý do nghỉ việc"
          rules={[{ required: true, message: 'Vui lòng nhập lý do' }]}
        >
          <TextArea
            rows={3}
            placeholder="Nhập lý do nghỉ việc (tự nguyện, hết hợp đồng, sa thải...)"
            maxLength={500}
            showCount
          />
        </Form.Item>
      </Form>
    </Drawer>
  )
}

export default TerminateModal
