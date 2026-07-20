import { Button, Checkbox, Drawer, Form, Input, Select, Space } from 'antd'

const CheckinModal = ({ open, asset, form, onCancel, onOk }) => (
  <Drawer
    rootClassName="materials-drawer"
    title={`Trả kho — ${asset?.name || ''}`}
    open={open}
    onClose={onCancel}
    width="min(520px, 96vw)"
    destroyOnClose
    footer={
      <Space wrap style={{ width: '100%', justifyContent: 'flex-end' }}>
        <Button onClick={onCancel}>Đóng</Button>
        <Button type="primary" onClick={onOk}>
          Xác nhận trả
        </Button>
      </Space>
    }
  >
    <Form form={form} layout="vertical">
      <Form.Item name="condition_in" label="Tình trạng khi trả" initialValue="good">
        <Select
          options={[
            { value: 'good', label: 'Tốt' },
            { value: 'fair', label: 'Khá' },
            { value: 'damaged', label: 'Hư hỏng' },
          ]}
        />
      </Form.Item>
      <Form.Item name="damage_flag" valuePropName="checked" initialValue={false}>
        <Checkbox>Hư hỏng chờ sửa (tự tạo phiếu Sửa chữa)</Checkbox>
      </Form.Item>
      <Form.Item name="replace_flag" valuePropName="checked" initialValue={false}>
        <Checkbox>Hỏng cần thay thế</Checkbox>
      </Form.Item>
      <Form.Item name="handover_notes_in" label="Ghi chú nhận trả">
        <Input.TextArea rows={2} />
      </Form.Item>
    </Form>
  </Drawer>
)

export default CheckinModal
