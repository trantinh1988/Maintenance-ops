import { Checkbox, Form, Input, Modal, Select } from 'antd'

const CheckinModal = ({ open, asset, form, onCancel, onOk }) => (
  <Modal
    rootClassName="materials-modal"
    title={`Trả kho — ${asset?.name || ''}`}
    open={open}
    onCancel={onCancel}
    onOk={onOk}
    okText="Xác nhận trả"
    width={520}
    destroyOnClose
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
  </Modal>
)

export default CheckinModal
