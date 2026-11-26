import { useCallback, useEffect, useState } from 'react'
import { Button, Drawer, Empty, Input, Modal, Popconfirm, Radio, Select, Skeleton, Tag, message } from 'antd'
import { DeleteOutlined, EditOutlined } from '@ant-design/icons'
import useModulePermission from '../../../hooks/useModulePermission'
import useIsMobile from '../../../hooks/useIsMobile'
import { getApiErrorMessage } from '../../../utils/api'
import { LAYOUTS, paletteOf } from '../../../../invite/src/palettes.js'
import { eventApi } from '../eventApi'
import { fmtDateTime } from '../eventModel'
import { LayoutSwatch } from './LayoutPicker'

/** «Mẫu của công ty»: danh sách, đổi tên, xóa. Tạo mẫu = «Lưu làm mẫu» trong một sự kiện. */
export function TemplatesDrawer({ open, onClose }) {
  const perm = useModulePermission('events')
  const isMobile = useIsMobile()
  const [rows, setRows] = useState(null)
  const load = useCallback(() => eventApi.templates().then(setRows).catch(() => setRows([])), [])
  useEffect(() => { if (open) load() }, [open, load])

  const rename = (t) => {
    let value = t.name
    Modal.confirm({
      title: 'Đổi tên mẫu',
      content: <Input defaultValue={t.name} maxLength={100} onChange={(e) => { value = e.target.value }} autoFocus />,
      okText: 'Lưu', cancelText: 'Hủy',
      onOk: async () => {
        try { await eventApi.renameTemplate(t.id, value); load() } catch (err) { message.error(getApiErrorMessage(err, 'Chưa đổi được tên')); throw err }
      },
    })
  }
  const remove = async (t) => {
    try { await eventApi.removeTemplate(t.id); message.success('Đã xóa mẫu'); load() } catch (err) { message.error(getApiErrorMessage(err, 'Chưa xóa được')) }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Mẫu của công ty" width={isMobile ? '100%' : 520}>
      <p className="ev-hint">Mẫu = khung + bảng màu + hiệu ứng + nội dung (lời mời, chương trình, hành trình…) + ảnh nền của một sự kiện. Không gồm khách mời, ngày giờ, địa điểm. Tạo mẫu: mở một sự kiện → «⋯» → «Lưu làm mẫu của công ty». Dùng: «Tạo sự kiện» → «Bắt đầu từ».</p>
      {rows === null ? <Skeleton active /> : rows.length ? (
        <div className="tpl-list">
          {rows.map((t) => (
            <div key={t.id} className="tpl-row">
              <LayoutSwatch layout={t.layout} palette={t.palette} />
              <div className="tpl-main">
                <b>{t.name}</b>
                <div className="ev-sub">{LAYOUTS[t.layout]?.name} · {paletteOf(t.layout, t.palette).n}{t.has_background ? ' · có ảnh nền' : ''}</div>
                <div className="ev-sub">{t.created_by_name ? `${t.created_by_name} · ` : ''}cập nhật {fmtDateTime(t.updated_at)}</div>
              </div>
              {perm.canEdit ? <Button size="small" type="text" icon={<EditOutlined />} onClick={() => rename(t)} aria-label="Đổi tên" /> : null}
              {perm.canDelete ? (
                <Popconfirm title={`Xóa mẫu «${t.name}»?`} description="Sự kiện đã tạo từ mẫu không bị ảnh hưởng." okText="Xóa" cancelText="Hủy" onConfirm={() => remove(t)}>
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Xóa mẫu" />
                </Popconfirm>
              ) : null}
            </div>
          ))}
        </div>
      ) : <Empty description="Chưa có mẫu nào" />}
    </Drawer>
  )
}

/** Lưu sự kiện hiện tại thành mẫu mới hoặc ghi đè một mẫu có sẵn. */
export function SaveTemplateModal({ open, event, onClose }) {
  const [mode, setMode] = useState('new')
  const [name, setName] = useState('')
  const [target, setTarget] = useState(null)
  const [rows, setRows] = useState([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setMode('new')
    setName(event.title)
    setTarget(null)
    eventApi.templates().then(setRows).catch(() => setRows([]))
  }, [open, event.title])

  const save = async () => {
    setSaving(true)
    try {
      const body = mode === 'new' ? { name } : { template_id: target, name: rows.find((r) => r.id === target)?.name }
      await eventApi.saveTemplate(event.id, body)
      message.success(mode === 'new' ? 'Đã lưu mẫu của công ty' : 'Đã cập nhật mẫu')
      onClose()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được mẫu'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onCancel={onClose} onOk={save} okText="Lưu mẫu" cancelText="Hủy" confirmLoading={saving} title="Lưu làm mẫu của công ty"
      okButtonProps={{ disabled: mode === 'new' ? !name.trim() : !target }} destroyOnHidden>
      <p className="ev-hint">Lưu khung «{LAYOUTS[event.layout]?.name}», bảng màu, hiệu ứng, nội dung và ảnh nền để lần sau tạo sự kiện chỉ cần đổi ngày giờ, địa điểm, khách mời.</p>
      <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} className="ev-send-modes" style={{ marginBottom: 12 }}>
        <Radio value="new">Mẫu mới</Radio>
        <Radio value="replace" disabled={!rows.length}>Ghi đè mẫu có sẵn</Radio>
      </Radio.Group>
      {mode === 'new'
        ? <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="Tên mẫu, vd. Tất niên GBC" />
        : <Select value={target} onChange={setTarget} style={{ width: '100%' }} placeholder="Chọn mẫu để ghi đè"
            options={rows.map((r) => ({ value: r.id, label: r.name }))} />}
      {mode === 'replace' && target ? <Tag color="orange" bordered={false} style={{ marginTop: 8 }}>Nội dung cũ của mẫu sẽ bị thay</Tag> : null}
    </Modal>
  )
}
