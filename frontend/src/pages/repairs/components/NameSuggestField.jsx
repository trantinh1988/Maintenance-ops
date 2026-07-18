import { AutoComplete, Typography } from 'antd'
import { filterSuggestOption } from '../utils'

const { Text } = Typography

/**
 * Tìm từ danh sách có sẵn hoặc nhập giá trị mới (free text).
 * Dùng với Form.Item — nhận value/onChange từ Form.
 */
export default function NameSuggestField({
  value,
  onChange,
  options = [],
  placeholder = 'Tìm hoặc nhập mới',
  disabled = false,
  hint,
  id,
}) {
  const suggestOptions = options
    .filter(Boolean)
    .map((name) => ({ value: name }))

  return (
    <div>
      <AutoComplete
        id={id}
        value={value}
        onChange={onChange}
        options={suggestOptions}
        placeholder={placeholder}
        filterOption={filterSuggestOption}
        allowClear
        disabled={disabled}
        style={{ width: '100%' }}
      />
      {hint ? (
        <Text type="secondary" style={{ display: 'block', marginTop: 4, fontSize: 12 }}>
          {hint}
        </Text>
      ) : null}
    </div>
  )
}
