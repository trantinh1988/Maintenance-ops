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
  quickEdit = false,
}, ref) => {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const inputRef = useRef(null)
  const committing = useRef(false)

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
    if (committing.current) return
    committing.current = true
    setEditing(false)
    try {
      if (draft !== value && onSave) {
        await onSave(draft)
      }
    } finally {
      committing.current = false
    }
  }

  const cancel = () => {
    setDraft(value)
    setEditing(false)
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      commit()
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      cancel()
    }
  }

  const beginEdit = (e) => {
    e?.stopPropagation?.()
    if (editable) setEditing(true)
  }

  if (!editable) {
    return (
      <span
        className="wbs-cell-readonly"
        style={{ color: '#000000' }}
        title={displayValue ?? value ?? undefined}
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
        onDoubleClick={beginEdit}
        onClick={(e) => {
          if (quickEdit && isFocused) beginEdit(e)
        }}
        title="Double-click hoặc Enter để sửa"
      >
        {displayValue ?? value ?? '—'}
      </span>
    )
  }

  if (type === 'date') {
    return (
      <DatePicker
        size="small"
        className="wbs-inline-input"
        value={draft ? dayjs(draft) : null}
        format={format}
        style={{ width: '100%' }}
        open
        autoFocus
        onChange={(d) => setDraft(d ? d.format('YYYY-MM-DD') : null)}
        onOpenChange={(open) => {
          if (!open) commit()
        }}
        onKeyDown={handleKeyDown}
      />
    )
  }

  if (type === 'number') {
    return (
      <InputNumber
        ref={inputRef}
        size="small"
        className="wbs-inline-input"
        min={0}
        max={100}
        value={draft}
        style={{ width: '100%' }}
        autoFocus
        onChange={(v) => setDraft(v ?? 0)}
        onBlur={commit}
        onKeyDown={handleKeyDown}
        onClick={(e) => e.stopPropagation()}
      />
    )
  }

  if (type === 'select') {
    return (
      <Select
        ref={inputRef}
        size="small"
        className="wbs-inline-input"
        mode={multi ? 'multiple' : undefined}
        value={draft}
        options={options}
        style={{ width: '100%' }}
        open
        autoFocus
        onChange={(v) => setDraft(v)}
        onBlur={commit}
        onKeyDown={handleKeyDown}
      />
    )
  }

  return (
    <Input
      ref={inputRef}
      size="small"
      className="wbs-inline-input"
      value={draft ?? ''}
      autoFocus
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={handleKeyDown}
    />
  )
})

InlineEditCell.displayName = 'InlineEditCell'

export default InlineEditCell
