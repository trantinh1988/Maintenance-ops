import { useState } from 'react'
import { Empty } from 'antd'
import { CopyOutlined, DeleteOutlined, EditOutlined } from '@ant-design/icons'
import { RowActions } from '../../../../components/ui'
import { endpointLabel } from '../../copySystemConfig'
import ConfigSecret from '../ConfigSecret'

export default function SystemConfigMobileList({
  items = [],
  loading = false,
  filtering = false,
  canEdit = false,
  canDelete = false,
  secretProps,
  onCopy,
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
          description={filtering ? 'Không có thiết bị phù hợp bộ lọc' : 'Chưa có tài khoản thiết bị'}
        />
      </div>
    )
  }

  return (
    <div className="sc-list">
      {items.map((record) => {
        const open = openIds.has(record.id)
        const note = String(record.note || '').trim()
        const endpoint = endpointLabel(record) || '—'
        return (
          <article key={record.id} className={`sc-card${open ? ' is-open' : ''}`}>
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
                {open ? 'Thu gọn' : 'Chi tiết'}
              </button>
              <RowActions
                actions={[
                  { key: 'copy', label: 'Sao chép thông tin', icon: <CopyOutlined />, onClick: () => onCopy?.(record) },
                  { key: 'edit', label: 'Sửa', icon: <EditOutlined />, hidden: !canEdit, onClick: () => onEdit?.(record) },
                  {
                    key: 'delete',
                    label: 'Xóa',
                    icon: <DeleteOutlined />,
                    danger: true,
                    hidden: !canDelete,
                    confirm: 'Xóa tài khoản thiết bị này?',
                    onClick: () => onDelete?.(record),
                  },
                ]}
              />
            </div>

            {open ? (
              <div className="sc-full">
                <FullRow label="Công trình" value={record.building_name} />
                <FullRow label="Hệ thống" value={record.system_type_name} />
                <FullRow label="Địa chỉ" value={endpoint} mono />
                <FullRow label="Tên đăng nhập" value={record.username} />
                <div className="sc-full-row">
                  <span>Mật khẩu</span>
                  <strong><ConfigSecret {...secretProps(record)} /></strong>
                </div>
                <FullRow label="Ghi chú" value={note} />
              </div>
            ) : (
              <>
                <div className="sc-card-line">
                  <span className="sc-pill" title={record.system_type_name || undefined}>
                    {record.system_type_name || '—'}
                  </span>
                  <span className="sc-card-site" title={record.building_name || undefined}>
                    {record.building_name || '—'}
                  </span>
                </div>
                <div className="sc-card-line">
                  <span className="sc-card-host" title={endpoint}>{endpoint}</span>
                  <span className="sc-dot" aria-hidden="true">·</span>
                  <span className="sc-card-user" title={record.username || undefined}>
                    {record.username || '—'}
                  </span>
                  <span className="sc-dot" aria-hidden="true">·</span>
                  <ConfigSecret compact {...secretProps(record)} />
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
