import { useEffect, useRef, useState, useImperativeHandle, forwardRef } from 'react'
import { DatePicker, Input, InputNumber, Select } from 'antd'
import dayjs from 'dayjs'

const InlineEditCell = forwardRef(({
  value,
  displayValue,
  type = 'text',
  editable = true,
  options = [],
  multi = false,
  onSave,
  format = 'DD/MM/YYYY',
  isFocused = false,
  editSignal = 0,
  onEditingChange,
}, ref) => {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const inputRef = useRef(null)

  useImperativeHandle(ref, () => ({
    startEdit: () => {
      if (editable) setEditing(true)
    },
    cancelEdit: () => {
      setDraft(value)
      setEditing(false)
    },
  }))

  useEffect(() => {
    if (!editing) setDraft(value)
  }, [value, editing])

  useEffect(() => {
    if (editing && inputRef.current?.focus) {
      inputRef.current.focus()
    }
  }, [editing])

  useEffect(() => {
    onEditingChange?.(editing)
  }, [editing, onEditingChange])

  useEffect(() => {
    if (isFocused && editSignal > 0 && editable && !editing) {
      setEditing(true)
    }
  }, [editSignal, isFocused, editable, editing])

  const commit = async () => {
    setEditing(false)
    if (draft !== value && onSave) {
      await onSave(draft)
    }
  }

  const cancel = () => {
    setDraft(value)
    setEditing(false)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      commit()
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
  }

  if (!editable) {
    return (
      <span
        className="wbs-cell-readonly"
        style={{ color: '#000000' }}
        title={nodeTitle(displayValue ?? value)}
      >
        {displayValue ?? value ?? '—'}
      </span>
    )
  }

  if (!editing) {
    return (
      <span
        className={`wbs-cell-display${isFocused ? ' wbs-cell-focused' : ''}`}
        style={{ color: '#000000' }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          setEditing(true)
        }}
        title="Enter hoặc double-click để sửa"
      >
        {displayValue ?? value ?? '—'}
      </span>
    )
  }

  const commonProps = {
    ref: inputRef,
    size: 'small',
    className: 'wbs-inline-input',
    onBlur: commit,
    onKeyDown: handleKeyDown,
  }

  if (type === 'date') {
    return (
      <DatePicker
        {...commonProps}
        value={draft ? dayjs(draft) : null}
        format={format}
        style={{ width: '100%' }}
        open
        onChange={(d) => setDraft(d ? d.format('YYYY-MM-DD') : null)}
      />
    )
  }

  if (type === 'number') {
    return (
      <InputNumber
        {...commonProps}
        min={0}
        max={100}
        value={draft}
        style={{ width: '100%' }}
        onChange={(v) => setDraft(v ?? 0)}
      />
    )
  }

  if (type === 'select') {
    return (
      <Select
        {...commonProps}
        mode={multi ? 'multiple' : undefined}
        value={draft}
        options={options}
        style={{ width: '100%' }}
        open
        onChange={(v) => setDraft(v)}
      />
    )
  }

  return (
    <Input
      {...commonProps}
      value={draft ?? ''}
      onChange={(e) => setDraft(e.target.value)}
    />
  )
})

InlineEditCell.displayName = 'InlineEditCell'

const nodeTitle = (v) => (v != null && v !== '' ? String(v) : undefined)

export default InlineEditCell
