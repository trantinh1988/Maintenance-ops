import { Form, Input, Select } from 'antd'
import { BulbOutlined } from '@ant-design/icons'
import { wishOptions } from './greetingModel'

/** Ô «Lời chúc» + chọn nhanh từ ngân hàng lời chúc của loại thiệp (chọn = điền vào ô, vẫn sửa tiếp được). */
export default function WishField({ form, settings, kind, placeholder, label = 'Lời chúc' }) {
  const options = wishOptions(settings, kind)
  const own = options.filter((o) => o.group === 'own')
  const bank = options.filter((o) => o.group === 'bank')
  const groups = [
    own.length ? { label: 'Lời chúc của công ty', options: own } : null,
    bank.length ? { label: 'Gợi ý có sẵn', options: bank } : null,
  ].filter(Boolean)
  return (
    <Form.Item label={label} tooltip="Chọn từ gợi ý hoặc tự viết. Ô trống = lời chúc mặc định ở Cài đặt.">
      {groups.length ? (
        <Select
          className="gr-wish-pick" value={null} placeholder={<span><BulbOutlined /> Chọn lời chúc gợi ý ({options.length})</span>}
          options={groups} showSearch optionFilterProp="label"
          optionRender={(opt) => <div className="gr-wish-opt">{opt.label}</div>}
          onChange={(text) => form.setFieldValue('message', text)}
        />
      ) : null}
      <Form.Item name="message" noStyle>
        <Input.TextArea maxLength={400} showCount autoSize={{ minRows: 3, maxRows: 7 }} placeholder={placeholder} />
      </Form.Item>
    </Form.Item>
  )
}
