import { AutoComplete } from 'antd'

/**
 * Ô chữ «Công trình» (building_name) có gợi ý danh mục công trình — dùng với useWorkSite. Đặt trong Form.Item
 * `name={fields.name}`; `ws` = kết quả useWorkSite. onSelect / onChange / onBlur thêm của form (vd. Hạng mục nhỏ
 * dò hạng mục gần nhất) gọi sau phần của danh mục.
 */
export default function SiteNameInput({ value, onChange, ws, placeholder, disabled, id, onSelect, onTextChange, onBlur }) {
  return (
    <AutoComplete
      id={id}
      value={value}
      disabled={disabled}
      allowClear
      style={{ width: '100%' }}
      placeholder={placeholder || 'Tìm trong danh mục hoặc nhập tên mới'}
      options={ws.options}
      filterOption={ws.filterOption}
      onSelect={(v, option) => {
        ws.onSelect(v, option)
        onSelect?.(option?.site?.name ?? v, option)
      }}
      onChange={(v) => {
        onChange?.(v)
        ws.onChange(v)
        onTextChange?.(v)
      }}
      onBlur={() => {
        ws.onBlur()
        onBlur?.()
      }}
    />
  )
}
