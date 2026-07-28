import { useEffect, useRef, useState } from 'react'
import { AutoComplete, Input } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import './filterKeywordSuggest.css'

export const filterSuggestOption = (inputValue, option) =>
  String(option?.value ?? '')
    .toLowerCase()
    .includes(String(inputValue || '').toLowerCase().trim())

/**
 * Debounced keyword autocomplete — same UX as Hạng mục nhỏ.
 *
 * Icon is outside AutoComplete: antd AutoComplete + Input.prefix
 * collapses left padding so the placeholder overlaps the magnifier.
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
    <div className="filter-keyword-suggest">
      <SearchOutlined className="filter-keyword-suggest__icon" aria-hidden />
      <AutoComplete
        className="filter-keyword-suggest__control"
        style={{ width: '100%' }}
        value={draft}
        options={(options || []).map((name) => ({ value: name }))}
        filterOption={filterSuggestOption}
        size={size}
        onChange={handleChange}
        onSelect={commit}
        onBlur={() => commit(draft)}
      >
        <Input placeholder={placeholder} allowClear={allowClear} size={size} />
      </AutoComplete>
    </div>
  )
}

export default FilterKeywordSuggest
