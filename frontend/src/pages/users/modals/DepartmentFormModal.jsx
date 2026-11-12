import { useEffect } from 'react'
import { Drawer, Form, Input, Select, Space, Button } from 'antd'
import { TeamOutlined } from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'

/**
 * Drawer tạo / sửa Phòng ban.
 * Tự quản lý form state; gọi onSave(values) khi submit,
 * gọi onClose() khi huỷ hoặc đóng.
 */
const DepartmentFormModal = ({ open, editingDept, onSave, onClose }) => {
  const isMobile = useIsMobile()
  const [form] = Form.useForm()

  useEffect(() => {
    if (!open) return
    if (editingDept) {
      form.setFieldsValue({
        name: editingDept.name,
        description: editingDept.description || '',
        status: editingDept.status,
      })
    } else {
      form.resetFields()
      form.setFieldsValue({ status: 'active' })
    }
  }, [open, editingDept, form])

  const handleCancel = () => {
    form.resetFields()
    onClose()
  }

  const handleFinish = (values) => {
    // Không reset form ở đây — parent đóng drawer khi API thành công,
    // destroyOnClose sẽ tự reset. Nếu API lỗi, form giữ nguyên để user sửa.
    onSave(values)
  }

  return (
    <Drawer
      title={
        <Space>
          <TeamOutlined style={{ color: 'var(--c-tx-13c2c2)' }} />
          {editingDept ? `Sửa phòng ban: ${editingDept.name}` : 'Thêm phòng ban mới'}
        </Space>
      }
      open={open}
      onClose={handleCancel}
      width={isMobile ? '100%' : 'min(500px, 96vw)'}
      className="mnt-form-drawer"
      destroyOnClose
      footer={
        <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
          <Button onClick={handleCancel}>Đóng</Button>
          <Button type="primary" onClick={() => form.submit()}>
            Lưu
          </Button>
        </Space>
      }
    >
      <Form form={form} layout="vertical" onFinish={handleFinish}>
        <Form.Item
          name="name"
          label="Tên phòng ban"
          rules={[{ required: true, message: 'Vui lòng nhập tên phòng ban' }]}
        >
          <Input placeholder="vd: Kỹ thuật, Kinh doanh, Văn phòng" />
        </Form.Item>
        <Form.Item name="description" label="Mô tả">
          <Input.TextArea rows={3} placeholder="Mô tả ngắn về phòng ban" />
        </Form.Item>
        <Form.Item name="status" label="Trạng thái" rules={[{ required: true }]}>
          <Select>
            <Select.Option value="active">Hoạt động</Select.Option>
            <Select.Option value="inactive">Ngừng hoạt động</Select.Option>
          </Select>
        </Form.Item>
      </Form>
    </Drawer>
  )
}

export default DepartmentFormModal
