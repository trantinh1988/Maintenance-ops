import { useState } from 'react'
import { Button, Empty, Popconfirm } from 'antd'
import { CopyOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons'
import { copySystemConfig } from '../../copySystemConfig'
import ConfigSecret from '../ConfigSecret'

const ACCENTS = ['#667eea', '#08979c', '#722ed1', '#d46b08', '#1677ff', '#389e0d', '#c41d7f', '#1d39c4']

function accentFor(name) {
  const text = String(name || '')
  let hash = 0
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash + text.charCodeAt(index) * (index + 1)) % ACCENTS.length
  }
  return ACCENTS[hash]
}

function endpoint(record) {
  const host = record.host || '—'
  if (record.port == null || record.port === '') return host
  return `${host}:${record.port}`
}

export default function SystemConfigMobileList({
  items = [],
  loading = false,
  filtering = false,
  canEdit = false,
  canDelete = false,
  revealed,
  onToggleSecret,
  onEdit,
  onDelete,
}) {
  const [openIds, setOpenIds] = useState(() => new Set())

  const toggleOpen = (id) => {
    setOpenIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  if (!items.length) {
    if (loading) return <div style={{ minHeight: 120 }} />
    return (
      <div className="sc-empty">
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description={filtering ? 'Không có cấu hình phù hợp' : 'Chưa có cấu hình'}
        />
      </div>
    )
  }

  return (
    <div className="sc-list">
      {items.map((record) => {
        const open = openIds.has(record.id)
        const note = String(record.note || '').trim()
        return (
          <article
            key={record.id}
            className={`sc-card${open ? ' is-open' : ''}`}
            style={{ '--sc-accent': accentFor(record.system_type_name) }}
          >
            <div className="sc-card-top">
              <span className="sc-card-name" title={record.device_name || undefined}>
                {record.device_name || '—'}
              </span>
              <button
                type="button"
                className="sc-more"
                aria-expanded={open}
                onClick={() => toggleOpen(record.id)}
              >
                {open ? 'Thu gọn' : 'Đầy đủ'}
              </button>
              <div className="sc-card-actions">
                <Button
                  type="text"
                  size="small"
                  icon={<CopyOutlined />}
                  aria-label="Sao chép"
                  onMouseDown={(event) => copySystemConfig(record, event)}
                  onClick={(event) => copySystemConfig(record, event)}
                />
                {(canEdit || canDelete) && (
                  <>
                  {canEdit && (
                    <Button
                      type="text"
                      size="small"
                      icon={<EditOutlined />}
                      aria-label="Sửa"
                      onClick={() => onEdit?.(record)}
                    />
                  )}
                  {canDelete && (
                    <Popconfirm
                      title="Xóa cấu hình này?"
                      onConfirm={() => onDelete?.(record)}
                      okText="Xóa"
                      cancelText="Hủy"
                      okType="danger"
                    >
                      <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xóa" />
                    </Popconfirm>
                  )}
                  </>
                )}
              </div>
            </div>

            {open ? (
              <div className="sc-full">
                <FullRow label="Công trình" value={record.building_name} />
                <FullRow label="Hệ thống" value={record.system_type_name} />
                <FullRow label="Thiết bị" value={record.device_name} />
                <FullRow label="IP / Tên miền" value={record.host} mono />
                <FullRow label="Port" value={record.port == null || record.port === '' ? '' : String(record.port)} />
                <FullRow label="Tên đăng nhập" value={record.username} />
                <div className="sc-full-row">
                  <span>Mật khẩu</span>
                  <strong>
                    <ConfigSecret
                      value={record.password}
                      revealed={revealed?.has(record.id)}
                      onToggle={() => onToggleSecret?.(record.id)}
                    />
                  </strong>
                </div>
                <FullRow label="Ghi chú" value={note} />
              </div>
            ) : (
              <>
                <div className="sc-card-mid">
                  <span className="sc-pill" title={record.system_type_name || undefined}>
                    {record.system_type_name || '—'}
                  </span>
                  <span className="sc-card-site" title={record.building_name || undefined}>
                    {record.building_name || '—'}
                  </span>
                </div>
                <div className="sc-card-bot">
                  <span className="sc-card-host" title={endpoint(record)}>
                    {endpoint(record)}
                  </span>
                  <span className="sc-dot" aria-hidden="true">·</span>
                  <span className="sc-card-user" title={record.username || undefined}>
                    {record.username || '—'}
                  </span>
                  <span className="sc-dot" aria-hidden="true">·</span>
                  <ConfigSecret
                    compact
                    value={record.password}
                    revealed={revealed?.has(record.id)}
                    onToggle={() => onToggleSecret?.(record.id)}
                  />
                  {note ? (
                    <>
                      <span className="sc-dot" aria-hidden="true">·</span>
                      <span className="sc-card-note" title={note}>{note}</span>
                    </>
                  ) : null}
                </div>
              </>
            )}
          </article>
        )
      })}
    </div>
  )
}

function FullRow({ label, value, mono = false }) {
  const text = value == null || String(value).trim() === '' ? '' : String(value)
  return (
    <div className="sc-full-row">
      <span>{label}</span>
      <strong className={mono ? 'sc-mono' : undefined}>{text || '—'}</strong>
    </div>
  )
}
