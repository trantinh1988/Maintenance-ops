import { useEffect, useState } from 'react'
import { Button, Checkbox, Col, Form, Input, Modal, Row, Spin, Typography, message } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import api, { getApiErrorMessage } from '../../utils/api'
import CustomerSelect, { NONE } from './CustomerSelect'
import { forgetSiteOptions, SITE_TYPE_LABEL } from './siteOptions'

const { Text } = Typography

/**
 * Thêm / sửa một công trình của khách hàng (services/customer_sites.py): tên, mã (trống = tự cấp CT-xxxxx),
 * khách hàng, địa chỉ, người liên hệ TẠI công trình (mỗi cửa hàng một SĐT riêng).
 * Công trình mới = «Công trình khách hàng» (không lên cây Công trình bảo trì).
 *   siteId      — sửa công trình có sẵn (tải GET /sites/<id>/)
 *   initial     — điền sẵn khi thêm: { name, address, contact_name, contact_phone, customer_id }
 *   lockCustomer — không cho đổi khách hàng (thêm từ trang chi tiết khách hàng)
 *   onSaved(site) — site = payload API (id, name, code, address, contact_*, customer…)
 */
export default function SiteFormModal({ open, siteId, initial, lockCustomer, onClose, onSaved }) {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [site, setSite] = useState(null)
  const editing = Boolean(siteId)

  useEffect(() => {
    if (!open) return
    form.resetFields()
    setSite(null)
    if (!editing) {
      const contacts = initial?.contact_name || initial?.contact_phone
        ? [{ name: initial.contact_name || '', phone: initial.contact_phone || '', is_primary: true }]
        : []
      form.setFieldsValue({
        name: initial?.name || '', code: '', address: initial?.address || '',
        customer_id: initial?.customer_id ?? undefined, contacts,
      })
      return
    }
    setLoading(true)
    api.get(`/sites/${siteId}/`)
      .then((r) => {
        setSite(r.data)
        form.setFieldsValue({
          name: r.data.name, code: r.data.code, address: r.data.address,
          customer_id: r.data.customer?.id ?? undefined,
          contacts: (r.data.contacts || []).map(({ id, ...rest }) => rest),
        })
      })
      .catch((err) => message.error(getApiErrorMessage(err, 'Không tải được công trình')))
      .finally(() => setLoading(false))
  }, [open, siteId, editing, initial, form])

  const submit = async () => {
    let values
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    const payload = {
      name: values.name, address: values.address || '',
      contacts: (values.contacts || []).filter((c) => c && (c.name || c.phone)),
    }
    if (values.code) payload.code = values.code
    if (!lockCustomer) payload.customer_id = values.customer_id === NONE ? null : values.customer_id ?? null
    else if (!editing) payload.customer_id = initial?.customer_id ?? null
    setSaving(true)
    try {
      const res = editing ? await api.patch(`/sites/${siteId}/`, payload) : await api.post('/sites/', payload)
      forgetSiteOptions()
      message.success(editing ? 'Đã lưu công trình' : `Đã thêm công trình ${res.data.code}`)
      onSaved?.(res.data)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được công trình'))
    } finally {
      setSaving(false)
    }
  }

  const setPrimary = (index) => {
    const list = form.getFieldValue('contacts') || []
    form.setFieldValue('contacts', list.map((c, i) => ({ ...c, is_primary: i === index })))
  }

  return (
    <Modal
      open={open}
      title={editing ? 'Sửa công trình' : 'Thêm công trình'}
      okText={editing ? 'Lưu' : 'Thêm'}
      onOk={submit}
      confirmLoading={saving}
      onCancel={onClose}
      width={640}
      destroyOnHidden
    >
      <Spin spinning={loading}>
        {site && (
          <Text type="secondary" style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>
            {SITE_TYPE_LABEL[site.type] || ''}{site.zone ? ` · ${site.zone}` : ''}
          </Text>
        )}
        <Form form={form} layout="vertical">
          <Row gutter={12}>
            <Col xs={24} sm={16}>
              <Form.Item name="name" label="Tên công trình" rules={[{ required: true, whitespace: true, message: 'Nhập tên công trình' }]}>
                <Input autoFocus maxLength={255} placeholder="VD: Co.opsmile Lê Văn Sỹ" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="code" label="Mã công trình" extra={editing ? null : 'Trống = tự cấp CT-xxxxx'}>
                <Input maxLength={50} />
              </Form.Item>
            </Col>
          </Row>
          {!lockCustomer && (
            <Form.Item name="customer_id" label="Khách hàng"
              extra={editing ? 'Đổi khách hàng → mọi phiếu Sửa chữa / Hạng mục nhỏ / Dự án / Sự cố của công trình đổi theo' : null}>
              <CustomerSelect placeholder="Chọn khách hàng của công trình" />
            </Form.Item>
          )}
          <Form.Item name="address" label="Địa chỉ công trình">
            <Input maxLength={500} />
          </Form.Item>

          <div style={{ fontWeight: 600, marginBottom: 6 }}>Người liên hệ tại công trình</div>
          <Form.List name="contacts">
            {(items, { add, remove }) => (
              <>
                {items.map(({ key, name }, index) => (
                  <Row key={key} gutter={8} align="middle" style={{ marginBottom: 4 }}>
                    <Col xs={24} sm={8}>
                      <Form.Item name={[name, 'name']} rules={[{ required: true, whitespace: true, message: 'Nhập tên' }]} style={{ marginBottom: 6 }}>
                        <Input placeholder="Họ tên" maxLength={120} />
                      </Form.Item>
                    </Col>
                    <Col xs={12} sm={6}>
                      <Form.Item name={[name, 'position']} style={{ marginBottom: 6 }}>
                        <Input placeholder="Chức vụ" maxLength={120} />
                      </Form.Item>
                    </Col>
                    <Col xs={12} sm={6}>
                      <Form.Item name={[name, 'phone']} style={{ marginBottom: 6 }}>
                        <Input placeholder="SĐT" inputMode="tel" maxLength={40} />
                      </Form.Item>
                    </Col>
                    <Col xs={24} sm={4} style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 6 }}>
                      <Form.Item name={[name, 'is_primary']} valuePropName="checked" noStyle>
                        <Checkbox onChange={(e) => e.target.checked && setPrimary(index)}>Chính</Checkbox>
                      </Form.Item>
                      <Button type="text" danger size="small" icon={<DeleteOutlined />} aria-label="Xóa người liên hệ" onClick={() => remove(name)} />
                    </Col>
                  </Row>
                ))}
                <Button type="dashed" icon={<PlusOutlined />} onClick={() => add({ is_primary: items.length === 0 })}>
                  Thêm người liên hệ
                </Button>
              </>
            )}
          </Form.List>
        </Form>
      </Spin>
    </Modal>
  )
}
