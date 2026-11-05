import { Button, Form, Space, TimePicker } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'

/** Danh sách khung giờ (bắt đầu – kết thúc), tối đa 4 khung. label tùy chọn; emptyText: hiện khi danh sách rỗng. */
export default function WindowsField({ name, label, disabled, emptyText }) {
  return (
    <Form.Item label={label} className="ot-field">
      <Form.List name={name}>
        {(fields, { add, remove }) => (
          <Space direction="vertical" size={6} style={{ width: '100%' }}>
            {fields.length === 0 && emptyText ? <span className="ot-muted">{emptyText}</span> : null}
            {fields.map((field) => (
              <Space key={field.key} size={6} wrap>
                <Form.Item {...field} noStyle rules={[{ required: true, message: 'Chọn giờ' }]}>
                  <TimePicker.RangePicker format="HH:mm" minuteStep={5} disabled={disabled} allowClear={false} />
                </Form.Item>
                {!disabled ? (
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Bỏ khung giờ"
                    onClick={() => remove(field.name)} />
                ) : null}
              </Space>
            ))}
            {!disabled && fields.length < 4 ? (
              <Button size="small" type="dashed" icon={<PlusOutlined />} onClick={() => add()}>Thêm khung giờ</Button>
            ) : null}
          </Space>
        )}
      </Form.List>
    </Form.Item>
  )
}
