import { useEffect, useRef, useState } from 'react'
import { AutoComplete, Input } from 'antd'
import { SearchOutlined } from '@ant-design/icons'

export const filterSuggestOption = (inputValue, option) =>
  String(option?.value ?? '')
    .toLowerCase()
    .includes(String(inputValue || '').toLowerCase().trim())

/**
 * Debounced keyword autocomplete — same UX as Hạng mục nhỏ.
 */
const FilterKeywordSuggest = ({
  value,
  options = [],
  placeholder,
  onCommit,
  size = 'middle',
  allowClear = true,
}) => {
  const [draft, setDraft] = useState(value || '')
  const debounceRef = useRef(null)

  useEffect(() => {
    setDraft(value || '')
  }, [value])

  useEffect(
    () => () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    },
    [],
  )

  const commit = (next) => {
    const normalized = (next || '').trim() || null
    onCommit(normalized)
  }

  const handleChange = (next) => {
    setDraft(next)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => commit(next), 350)
  }

  return (
    <AutoComplete
      style={{ width: '100%' }}
      value={draft}
      options={(options || []).map((name) => ({ value: name }))}
      placeholder={placeholder}
      filterOption={filterSuggestOption}
      size={size}
      onChange={handleChange}
      onSelect={commit}
      onBlur={() => commit(draft)}
    >
      <Input
        prefix={<SearchOutlined style={{ color: '#bbb' }} />}
        allowClear={allowClear}
        size={size}
      />
    </AutoComplete>
  )
}

export default FilterKeywordSuggest
