import { Form, Input, Modal } from 'antd'

const CategoryFormModal = ({ open, editing, form, onOk, onCancel }) => (
  <Modal
    rootClassName="materials-modal"
    title={editing ? 'Sửa loại vật tư' : 'Thêm loại vật tư'}
    open={open}
    onCancel={onCancel}
    onOk={onOk}
    okText="Lưu"
    destroyOnClose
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
    </Form>
  </Modal>
)

export default CategoryFormModal
