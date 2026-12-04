import { useEffect, useState } from 'react'
import { Button, Checkbox, Col, Drawer, Form, Input, Radio, Row, Select, Typography, message } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { FormDrawerFooter, FormSection } from '../../../components/ui'
import { getApiErrorMessage } from '../../../utils/api'
import { customerApi } from '../customerApi'
import { KIND_OPTIONS, STATUS_OPTIONS } from '../customerModel'
import CustomerSitesSection from './CustomerSitesSection'

const { Text } = Typography

const EMPTY = { kind: 'company', status: 'active', contacts: [], aliases: [] }

/**
 * Drawer Thêm / Sửa khách hàng — 3 khối: Thông tin chung · Người liên hệ · Ghi chú & tên khác.
 * `readOnly` (không có quyền Sửa) = chỉ xem.
 */
export default function CustomerFormDrawer({ open, customer, groups, isMobile, readOnly, onClose, onSaved, onSitesChanged }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const editing = !!customer?.id

  useEffect(() => {
    if (!open) return
    form.resetFields()
    form.setFieldsValue(customer ? {
      ...EMPTY,
      ...customer,
      contacts: (customer.contacts || []).map(({ id, ...rest }) => rest),
    } : EMPTY)
  }, [open, customer, form])

  const submit = async ({ keepOpen = false } = {}) => {
    let values
    try {
      values = await form.validateFields()
    } catch {
      return
    }
    const payload = {
      ...values,
      group: values.group ?? null,
      contacts: (values.contacts || []).filter((c) => c && (c.name || c.phone || c.email)),
    }
    setSaving(true)
    try {
      const saved = editing ? await customerApi.update(customer.id, payload) : await customerApi.create(payload)
      message.success(editing ? 'Đã lưu khách hàng' : `Đã thêm ${saved.code} · ${saved.name}`)
      onSaved?.(saved, { keepOpen })
      if (keepOpen) form.setFieldsValue({ ...EMPTY, name: '', address: '', phone: '', email: '', tax_code: '', note: '' })
    } catch (err) {
      const fieldErrors = err?.response?.data
      if (fieldErrors?.name) form.setFields([{ name: 'name', errors: [].concat(fieldErrors.name) }])
      message.error(getApiErrorMessage(err, 'Chưa lưu được khách hàng'))
    } finally {
      setSaving(false)
    }
  }

  // Đúng một người liên hệ chính
  const markPrimary = (index, checked) => {
    if (!checked) return
    const list = form.getFieldValue('contacts') || []
    form.setFieldValue('contacts', list.map((c, i) => ({ ...c, is_primary: i === index })))
  }

  const summary = editing ? (
    <span>
      <b>{customer.code}</b>
      {customer.created_by_name ? <Text type="secondary"> · tạo bởi {customer.created_by_name}</Text> : null}
    </span>
  ) : <Text type="secondary">Mã khách hàng tự cấp khi lưu</Text>

  return (
    <Drawer
      className="mnt-form-drawer"
      title={readOnly ? 'Thông tin khách hàng' : editing ? 'Sửa khách hàng' : 'Thêm khách hàng'}
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 'min(680px, 96vw)'}
      destroyOnClose
      footer={
        <FormDrawerFooter summary={summary}>
          <Button onClick={onClose}>{readOnly ? 'Đóng' : 'Hủy'}</Button>
          {!readOnly && !editing && (
            <Button loading={saving} onClick={() => submit({ keepOpen: true })}>Lưu & thêm tiếp</Button>
          )}
          {!readOnly && <Button type="primary" loading={saving} onClick={() => submit()}>Lưu</Button>}
        </FormDrawerFooter>
      }
    >
      <Form form={form} layout="vertical" disabled={readOnly} requiredMark="optional">
        <FormSection title="Thông tin khách hàng" step={1}>
          <Form.Item name="name" label="Tên khách hàng" rules={[{ required: true, whitespace: true, message: 'Nhập tên khách hàng' }]}>
            <Input placeholder="vd. Co.opmart Chư Sê, Khách sạn Rex, Anh Khoa" maxLength={255} />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={12}>
              <Form.Item name="group" label="Nhóm khách hàng">
                <Select
                  allowClear
                  showSearch
                  optionFilterProp="label"
                  placeholder="Chọn nhóm"
                  options={groups.map((g) => ({ value: g.id, label: g.name }))}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="kind" label="Loại">
                <Radio.Group options={KIND_OPTIONS.map((o) => ({ ...o, label: o.value === 'person' ? 'Cá nhân' : 'Doanh nghiệp' }))} optionType="button" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="address" label="Địa chỉ">
            <Input.TextArea autoSize={{ minRows: 1, maxRows: 3 }} placeholder="Số nhà, đường, phường / xã, tỉnh / thành" />
          </Form.Item>
          <Row gutter={12}>
            <Col xs={24} sm={8}>
              <Form.Item name="phone" label="Số điện thoại">
                <Input inputMode="tel" maxLength={50} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={10}>
              <Form.Item name="email" label="Email" rules={[{ type: 'email', message: 'Email không hợp lệ' }]}>
                <Input inputMode="email" maxLength={254} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={6}>
              <Form.Item name="tax_code" label="Mã số thuế">
                <Input maxLength={30} />
              </Form.Item>
            </Col>
          </Row>
          {editing && (
            <Form.Item name="status" label="Trạng thái">
              <Radio.Group options={STATUS_OPTIONS} optionType="button" />
            </Form.Item>
          )}
        </FormSection>

        <FormSection title="Người liên hệ" step={2} description="Người liên hệ chính hiện ngay trên danh sách khách hàng">
          <Form.List name="contacts">
            {(fields, { add, remove }) => (
              <>
                {fields.map(({ key, name }, index) => (
                  <div key={key} className="cus-contact">
                    <Row gutter={8}>
                      <Col xs={24} sm={8}>
                        <Form.Item name={[name, 'name']} label="Họ tên" rules={[{ required: true, whitespace: true, message: 'Nhập họ tên' }]}>
                          <Input maxLength={150} />
                        </Form.Item>
                      </Col>
                      <Col xs={12} sm={6}>
                        <Form.Item name={[name, 'position']} label="Chức vụ">
                          <Input maxLength={100} placeholder="vd. Kỹ thuật" />
                        </Form.Item>
                      </Col>
                      <Col xs={12} sm={10}>
                        <Form.Item name={[name, 'phone']} label="SĐT">
                          <Input inputMode="tel" maxLength={50} />
                        </Form.Item>
                      </Col>
                      <Col xs={24} sm={14}>
                        <Form.Item name={[name, 'email']} label="Email" rules={[{ type: 'email', message: 'Email không hợp lệ' }]}>
                          <Input inputMode="email" maxLength={254} />
                        </Form.Item>
                      </Col>
                      <Col xs={24} sm={10} className="cus-contact-actions">
                        <Form.Item name={[name, 'is_primary']} valuePropName="checked" label=" ">
                          <Checkbox onChange={(e) => markPrimary(index, e.target.checked)}>Liên hệ chính</Checkbox>
                        </Form.Item>
                        {!readOnly && (
                          <Button type="text" danger icon={<DeleteOutlined />} aria-label="Bỏ người liên hệ" onClick={() => remove(name)} />
                        )}
                      </Col>
                      <Col span={24}>
                        <Form.Item name={[name, 'note']} label="Ghi chú" className="cus-contact-note">
                          <Input maxLength={255} placeholder="vd. Gọi giờ hành chính" />
                        </Form.Item>
                      </Col>
                    </Row>
                  </div>
                ))}
                {!readOnly && (
                  <Button block type="dashed" icon={<PlusOutlined />} onClick={() => add({ is_primary: fields.length === 0 })}>
                    Thêm người liên hệ
                  </Button>
                )}
                {readOnly && fields.length === 0 && <Text type="secondary">Chưa có người liên hệ</Text>}
              </>
            )}
          </Form.List>
        </FormSection>

        {editing && <CustomerSitesSection customer={customer} canEdit={!readOnly} onChanged={onSitesChanged} />}

        <FormSection title="Ghi chú & tên khác" description="Không bắt buộc">
          <Form.Item name="note" label="Ghi chú">
            <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} />
          </Form.Item>
          <Form.Item
            name="aliases"
            label="Tên khác trên phiếu cũ"
            tooltip="Các cách viết tên đã gõ trên Sửa chữa, Hạng mục nhỏ… — dùng để tự gắn phiếu cũ vào khách hàng này."
          >
            <Select mode="tags" tokenSeparators={[';']} placeholder="Gõ tên rồi Enter" open={false} />
          </Form.Item>
        </FormSection>
      </Form>
    </Drawer>
  )
}
