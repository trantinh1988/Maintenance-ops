import { useEffect, useRef, useState, useImperativeHandle, forwardRef, useCallback } from 'react'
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
  const draftRef = useRef(value)
  const savedRef = useRef(value)
  const inputRef = useRef(null)
  const committing = useRef(false)

  const updateDraft = useCallback((next) => {
    draftRef.current = next
    setDraft(next)
  }, [])

  useEffect(() => {
    savedRef.current = value
  }, [value])

  useImperativeHandle(ref, () => ({
    startEdit: () => {
      if (editable) setEditing(true)
    },
    cancelEdit: () => {
      updateDraft(value)
      setEditing(false)
    },
  }))

  useEffect(() => {
    if (!editing) updateDraft(value)
  }, [value, editing, updateDraft])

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

  const commit = useCallback(async (nextValue) => {
    if (committing.current) return
    committing.current = true
    const next = nextValue !== undefined ? nextValue : draftRef.current
    setEditing(false)
    try {
      if (next === savedRef.current || !onSave) return
      await onSave(next)
      savedRef.current = next
    } catch {
      // Revert draft so deferred onOpenChange commit does not retry the same invalid value
      updateDraft(savedRef.current)
    } finally {
      committing.current = false
    }
  }, [onSave, updateDraft])

  const cancel = () => {
    updateDraft(value)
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
        onChange={(d) => {
          // Commit with the picked value immediately — do not rely on draft state.
          const next = d ? d.format('YYYY-MM-DD') : null
          updateDraft(next)
          void commit(next)
        }}
        onOpenChange={(open) => {
          if (!open) {
            // Ant Design may fire onOpenChange(false) before onChange; defer so
            // the selected value is written to draftRef first when a date was picked.
            setTimeout(() => {
              void commit()
            }, 0)
          }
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
        onChange={(v) => updateDraft(v ?? 0)}
        onBlur={() => void commit()}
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
        onChange={(v) => {
          updateDraft(v)
          void commit(v)
        }}
        onBlur={() => void commit()}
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
      onChange={(e) => updateDraft(e.target.value)}
      onBlur={() => void commit()}
      onKeyDown={handleKeyDown}
    />
  )
})

InlineEditCell.displayName = 'InlineEditCell'

export default InlineEditCell
