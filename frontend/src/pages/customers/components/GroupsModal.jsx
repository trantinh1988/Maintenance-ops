import { useEffect, useState } from 'react'
import { Button, ColorPicker, Input, InputNumber, Modal, Popconfirm, Table, Tooltip, message } from 'antd'
import { DeleteOutlined, PlusOutlined, SaveOutlined } from '@ant-design/icons'
import { getApiErrorMessage } from '../../../utils/api'
import { customerApi } from '../customerApi'
import GroupTag from './GroupTag'

const toHex = (value) => (typeof value === 'string' ? value : value?.toHexString?.() || '')

/** Danh sách nhóm khách hàng: đổi tên, màu nhãn, thứ tự; thêm / xóa (xóa nhóm giữ khách hàng, bỏ nhóm). */
export default function GroupsModal({ open, groups, canEdit, canDelete, canCreate, onClose, onChanged }) {
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(null)

  useEffect(() => {
    if (open) setRows(groups.map((g) => ({ ...g, _orig: g })))
  }, [open, groups])

  const patch = (key, field, value) => setRows((prev) => prev.map((r) => ((r.id ?? r._key) === key ? { ...r, [field]: value } : r)))
  const dirty = (r) => !r.id || ['name', 'color', 'sort_order'].some((f) => (r[f] ?? '') !== (r._orig?.[f] ?? ''))

  const save = async (r) => {
    const key = r.id ?? r._key
    setBusy(key)
    try {
      const data = { name: r.name, color: r.color || '', sort_order: r.sort_order ?? 0 }
      if (r.id) await customerApi.updateGroup(r.id, data)
      else await customerApi.createGroup(data)
      message.success(`Đã lưu nhóm «${r.name}»`)
      onChanged?.()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được nhóm'))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (r) => {
    if (!r.id) {
      setRows((prev) => prev.filter((x) => x !== r))
      return
    }
    setBusy(r.id)
    try {
      await customerApi.removeGroup(r.id)
      message.success(`Đã xóa nhóm «${r.name}»`)
      onChanged?.()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa xóa được nhóm'))
    } finally {
      setBusy(null)
    }
  }

  const add = () => {
    const top = Math.max(0, ...rows.map((r) => r.sort_order || 0))
    setRows((prev) => [...prev, { _key: `new-${Date.now()}`, name: '', color: '', sort_order: top + 10, customer_count: 0 }])
  }

  const editable = (r) => (r.id ? canEdit : canCreate)

  return (
    <Modal open={open} onCancel={onClose} title="Nhóm khách hàng" width={720} destroyOnHidden
      footer={[
        canCreate && <Button key="a" icon={<PlusOutlined />} onClick={add}>Thêm nhóm</Button>,
        <Button key="c" type="primary" onClick={onClose}>Xong</Button>,
      ].filter(Boolean)}>
      <Table
        size="small"
        rowKey={(r) => r.id ?? r._key}
        dataSource={rows}
        pagination={false}
        scroll={{ y: 460, x: 560 }}
        columns={[
          {
            title: 'Tên nhóm', key: 'name',
            render: (_, r) => (
              <Input value={r.name} maxLength={100} disabled={!editable(r)} placeholder="vd. Siêu thị Co.opmart"
                onChange={(e) => patch(r.id ?? r._key, 'name', e.target.value)} />
            ),
          },
          {
            title: 'Màu', key: 'color', width: 70,
            render: (_, r) => (
              <ColorPicker size="small" value={r.color || undefined} disabled={!editable(r)} allowClear disabledAlpha
                onChange={(v) => patch(r.id ?? r._key, 'color', toHex(v))}
                onClear={() => patch(r.id ?? r._key, 'color', '')} />
            ),
          },
          {
            title: 'Thứ tự', key: 'sort', width: 84,
            render: (_, r) => (
              <InputNumber size="small" min={0} max={9999} value={r.sort_order} disabled={!editable(r)} style={{ width: 70 }}
                onChange={(v) => patch(r.id ?? r._key, 'sort_order', v ?? 0)} />
            ),
          },
          { title: 'Xem', key: 'preview', width: 150, render: (_, r) => (r.name ? <GroupTag name={r.name} color={r.color} /> : null) },
          { title: 'Số KH', dataIndex: 'customer_count', width: 64, align: 'right' },
          {
            title: '', key: 'act', width: 84,
            render: (_, r) => {
              const key = r.id ?? r._key
              return (
                <span className="cus-nowrap">
                  {editable(r) && (
                    <Tooltip title="Lưu">
                      <Button type="text" size="small" icon={<SaveOutlined />} loading={busy === key}
                        disabled={!dirty(r) || !String(r.name || '').trim()} onClick={() => save(r)} />
                    </Tooltip>
                  )}
                  {(r.id ? canDelete : true) && (
                    <Popconfirm
                      title={`Xóa nhóm «${r.name || 'mới'}»?`}
                      description={r.customer_count ? `${r.customer_count} khách hàng sẽ thành «Chưa có nhóm».` : undefined}
                      okText="Xóa" okButtonProps={{ danger: true }} onConfirm={() => remove(r)}>
                      <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label="Xóa nhóm" />
                    </Popconfirm>
                  )}
                </span>
              )
            },
          },
        ]}
      />
    </Modal>
  )
}
