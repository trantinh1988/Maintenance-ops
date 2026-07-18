import { useEffect, useState } from 'react'
import { Alert, DatePicker, Form, Input, Modal, Select } from 'antd'
import dayjs from 'dayjs'

const { TextArea } = Input

export default function IncidentTransferModal({
  open,
  users = [],
  form,
  confirming = false,
  onCancel,
  onSubmit,
}) {
  const [submitting, setSubmitting] = useState(false)
  const busy = confirming || submitting

  useEffect(() => {
    if (!open) return
    if (!form.getFieldValue('execution_date')) {
      form.setFieldsValue({
        execution_date: dayjs().hour(8).minute(0).second(0).millisecond(0),
      })
    }
  }, [open, form])

  const handleFinish = async (values) => {
    setSubmitting(true)
    try {
      await onSubmit?.(values)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      title="Chuyển giao sự cố"
      open={open}
      onCancel={busy ? undefined : onCancel}
      onOk={() => form.submit()}
      okText="Chuyển giao"
      cancelText="Hủy"
      confirmLoading={busy}
      width={560}
      destroyOnClose
      zIndex={1200}
      maskClosable={!busy}
      getContainer={() => document.body}
    >
      <Form form={form} layout="vertical" onFinish={handleFinish} disabled={busy}>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Đồng bộ Công việc sự cố"
          description="Cần chọn Thời gian thực hiện. Sau khi chuyển, task sẽ hiện ở Điều phối công việc → Công việc sự cố (và vẫn ở trang Sự cố)."
        />
        {users.length === 0 ? (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            message="Không có nhân viên kỹ thuật khả dụng để chuyển giao"
            description="Cần có tài khoản role technician đang hoạt động."
          />
        ) : null}
        <Form.Item
          name="to_user_id"
          label="Chuyển cho nhân viên"
          rules={[{ required: true, message: 'Vui lòng chọn nhân viên' }]}
        >
          <Select
            placeholder="Chọn nhân viên nhận sự cố"
            showSearch
            optionFilterProp="label"
            options={users.map((user) => ({
              value: user.id,
              label: user.full_name || user.username || `User #${user.id}`,
            }))}
          />
        </Form.Item>
        <Form.Item
          name="execution_date"
          label="Thời gian thực hiện"
          rules={[{ required: true, message: 'Vui lòng chọn thời gian thực hiện' }]}
          extra="Bắt buộc để task hiện trên trang Công việc sự cố"
        >
          <DatePicker
            showTime={{ format: 'HH:mm' }}
            format="DD/MM/YYYY HH:mm"
            style={{ width: '100%' }}
            placeholder="Chọn ngày giờ thực hiện"
          />
        </Form.Item>
        <Form.Item
          name="reason"
          label="Lý do chuyển giao"
          rules={[{ required: true, message: 'Vui lòng nhập lý do' }]}
        >
          <TextArea rows={3} placeholder="Lý do chuyển giao sự cố" />
        </Form.Item>
        <Form.Item name="work_progress" label="Tiến độ đã làm">
          <TextArea rows={3} placeholder="Mô tả công việc đã thực hiện (tuỳ chọn)" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
