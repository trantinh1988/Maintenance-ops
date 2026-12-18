import { Button, Drawer, Form, Input, Select, Space } from 'antd'

const AssetFormModal = ({ open, editing, categories, form, onOk, onCancel }) => (
  <Drawer
    rootClassName="materials-drawer"
    title={editing ? 'Sửa thiết bị' : 'Thêm thiết bị vào loại'}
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
      <Form.Item name="category" label="Loại công cụ - dụng cụ" rules={[{ required: true, message: 'Chọn loại' }]}>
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
      <Form.Item name="notes" label="Ghi chú">
        <Input.TextArea rows={2} />
      </Form.Item>
    </Form>
  </Drawer>
)

export default AssetFormModal
