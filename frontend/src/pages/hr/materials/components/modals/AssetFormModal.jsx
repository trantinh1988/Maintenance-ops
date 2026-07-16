import { Form, Input, Modal, Select } from 'antd'

const AssetFormModal = ({ open, editing, categories, form, onOk, onCancel }) => (
  <Modal
    rootClassName="materials-modal"
    title={editing ? 'Sửa thiết bị' : 'Thêm thiết bị vào loại'}
    open={open}
    onCancel={onCancel}
    onOk={onOk}
    okText="Lưu"
    destroyOnClose
  >
    <Form form={form} layout="vertical">
      <Form.Item name="category" label="Loại vật tư" rules={[{ required: true, message: 'Chọn loại' }]}>
        <Select
          showSearch
          optionFilterProp="label"
          options={categories.map((c) => ({ value: c.id, label: c.name }))}
        />
      </Form.Item>
      <Form.Item name="name" label="Tên thiết bị" rules={[{ required: true, message: 'VD: Máy khoan 1' }]}>
        <Input placeholder="Máy khoan 1" />
      </Form.Item>
      <Form.Item name="asset_code" label="Mã kho (để trống = tự sinh)">
        <Input placeholder="TB-2026-0001" disabled={Boolean(editing)} />
      </Form.Item>
      <Form.Item name="model" label="Model">
        <Input />
      </Form.Item>
      <Form.Item name="serial_number" label="Số serial">
        <Input />
      </Form.Item>
      <Form.Item name="notes" label="Ghi chú">
        <Input.TextArea rows={2} />
      </Form.Item>
    </Form>
  </Modal>
)

export default AssetFormModal
