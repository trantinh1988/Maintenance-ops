import { useEffect, useState } from 'react'
import { Button, Checkbox, Drawer, Empty, Form, Input, Modal, Popconfirm, Select, Tag, message } from 'antd'
import { DeleteOutlined, EditOutlined } from '@ant-design/icons'
import useIsMobile from '../../../hooks/useIsMobile'
import useModulePermission from '../../../hooks/useModulePermission'
import { getApiErrorMessage } from '../../../utils/api'
import { announceApi } from '../announceModel'

/** Hộp «Lưu làm mẫu của công ty»: tên mới hoặc ghi đè mẫu cũ; tùy chọn dùng cho mọi dịp. */
export function SaveTemplateModal({ open, announcement, onClose }) {
  const [form] = Form.useForm()
  const [templates, setTemplates] = useState([])
  const [saving, setSaving] = useState(false)
  const overwrite = Form.useWatch('template_id', form)

  useEffect(() => {
    if (!open) return
    form.resetFields()
    announceApi.templates(announcement.theme).then(setTemplates).catch(() => setTemplates([]))
  }, [open, announcement.theme, form])

  const submit = async () => {
    const v = await form.validateFields()
    setSaving(true)
    try {
      await announceApi.saveTemplate(announcement.id, { name: v.name, template_id: v.template_id || undefined, all_themes: Boolean(v.all_themes) })
      message.success(v.template_id ? 'Đã cập nhật mẫu của công ty' : 'Đã lưu mẫu của công ty')
      onClose()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được mẫu'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open} title="Lưu làm mẫu của công ty" onCancel={onClose} onOk={submit} confirmLoading={saving}
      okText={overwrite ? 'Ghi đè mẫu' : 'Lưu mẫu'} cancelText="Hủy" destroyOnHidden
    >
      <p className="ann-modal-hint">
        Mẫu giữ mẫu poster, lời gửi, lời chúc, ghi chú, hotline, người trực và ảnh nền. Không gồm ngày nghỉ và tiêu đề poster (đổi theo năm). Mẫu lấy nội dung đã lưu — bấm Lưu thông báo trước nếu vừa sửa.
      </p>
      <Form form={form} layout="vertical" initialValues={{ name: announcement.title }}>
        {templates.length ? (
          <Form.Item name="template_id" label="Ghi đè mẫu có sẵn (không bắt buộc)">
            <Select
              allowClear placeholder="Tạo mẫu mới"
              options={templates.map((t) => ({ value: t.id, label: `${t.name} · ${t.theme_name}` }))}
              onChange={(id) => { const t = templates.find((x) => x.id === id); if (t) form.setFieldsValue({ name: t.name }) }}
            />
          </Form.Item>
        ) : null}
        <Form.Item name="name" label="Tên mẫu" rules={[{ required: true, whitespace: true, message: 'Nhập tên mẫu' }]}>
          <Input maxLength={100} />
        </Form.Item>
        <Form.Item name="all_themes" valuePropName="checked">
          <Checkbox>Dùng cho mọi dịp (không chỉ {announcement.theme_name || 'dịp này'})</Checkbox>
        </Form.Item>
      </Form>
    </Modal>
  )
}

/** Danh sách «Mẫu của công ty»: đổi tên, xóa. */
export function TemplatesDrawer({ open, onClose }) {
  const isMobile = useIsMobile()
  const perm = useModulePermission('announcements')
  const [rows, setRows] = useState(null)
  const [editing, setEditing] = useState(null)

  const load = () => announceApi.templates().then(setRows).catch((err) => {
    setRows([])
    message.error(getApiErrorMessage(err, 'Không tải được mẫu của công ty'))
  })
  useEffect(() => { if (open) load() }, [open])

  const rename = async () => {
    const name = (editing?.name || '').trim()
    if (!name) return
    try {
      await announceApi.renameTemplate(editing.id, name)
      setEditing(null)
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa đổi được tên'))
    }
  }

  const remove = async (id) => {
    try {
      await announceApi.removeTemplate(id)
      message.success('Đã xóa mẫu')
      load()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa xóa được mẫu'))
    }
  }

  return (
    <Drawer open={open} onClose={onClose} title="Mẫu của công ty" width={isMobile ? '100%' : 520} destroyOnHidden>
      <p className="ann-modal-hint">
        Lưu mẫu từ một thông báo: mở thông báo → «Lưu làm mẫu». Khi tạo thông báo mới, chọn mẫu ở ô «Bắt đầu từ».
      </p>
      {rows && !rows.length ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có mẫu của công ty" /> : null}
      <div className="ann-tpl-list">
        {(rows || []).map((t) => (
          <div key={t.id} className="ann-tpl-row">
            {editing?.id === t.id ? (
              <Input
                autoFocus value={editing.name} maxLength={100}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                onPressEnter={rename} onBlur={rename}
              />
            ) : (
              <div className="ann-tpl-name">
                <b>{t.name}</b>
                <span><Tag bordered={false}>{t.theme_name}</Tag>{t.background_version ? 'Có ảnh nền · ' : ''}{t.created_by_name || ''}</span>
              </div>
            )}
            {perm.canEdit && editing?.id !== t.id ? <Button type="text" icon={<EditOutlined />} aria-label="Đổi tên" onClick={() => setEditing({ id: t.id, name: t.name })} /> : null}
            {perm.canDelete ? (
              <Popconfirm title="Xóa mẫu này?" okText="Xóa" cancelText="Không" okButtonProps={{ danger: true }} onConfirm={() => remove(t.id)}>
                <Button type="text" danger icon={<DeleteOutlined />} aria-label="Xóa mẫu" />
              </Popconfirm>
            ) : null}
          </div>
        ))}
      </div>
    </Drawer>
  )
}
