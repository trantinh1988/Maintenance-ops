import { Button, Checkbox, Drawer, Form, Input, Space } from 'antd'

const CategoryFormModal = ({ open, editing, form, onOk, onCancel }) => (
  <Drawer
    rootClassName="materials-drawer"
    title={editing ? 'Sửa loại công cụ - dụng cụ' : 'Thêm loại công cụ - dụng cụ'}
    open={open}
    onClose={onCancel}
    width="min(520px, 96vw)"
    destroyOnClose
    footer={
      <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
        <Button onClick={onCancel}>Đóng</Button>
        <Button type="primary" onClick={onOk}>
          Lưu
        </Button>
      </Space>
    }
  >
    <Form form={form} layout="vertical">
      <Form.Item name="name" label="Tên loại" rules={[{ required: true, message: 'VD: Máy Khoan' }]}>
        <Input placeholder="Máy Khoan" />
      </Form.Item>
      <Form.Item name="code" label="Mã loại (tuỳ chọn)">
        <Input placeholder="MK, THANG…" />
      </Form.Item>
      <Form.Item name="description" label="Mô tả">
        <Input.TextArea rows={2} />
      </Form.Item>
      <Form.Item
        name="stays_on_site"
        valuePropName="checked"
        extra="Dùng cho thang, giàn giáo, máy lớn: khi xuất, thiết bị mặc định cố định tại công trình trên phiếu thay vì đi theo người mượn."
      >
        <Checkbox>Để tại công trình</Checkbox>
      </Form.Item>
    </Form>
  </Drawer>
)

export default CategoryFormModal
