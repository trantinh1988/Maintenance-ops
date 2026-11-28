import { useEffect, useMemo, useState } from 'react'
import { Button, Divider, Form, Input, Modal, Select, Space, Typography, message } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import api, { getApiErrorMessage } from '../../utils/api'
import { foldText } from '../filters/filterBarModel'
import { customerSearchText, forgetCustomerOptions, loadCustomerOptions } from './customerOptions'

const { Text } = Typography
export const NONE = 'none'

/**
 * Ô «Khách hàng» dùng chung cho form Sửa chữa, Hạng mục nhỏ, Dự án, Bảo hành, Công trình bảo trì.
 *   value: id | 'none' (đã xác nhận không thuộc KH nào) | undefined (chưa chọn → máy chủ tự gắn theo tên)
 *   onChange(value), onCustomer(customer | null) — để form tự điền địa chỉ / liên hệ
 * Xóa chọn = 'none'. Có quyền Tạo Khách hàng → «+ Thêm khách hàng» ngay trong ô.
 */
export default function CustomerSelect({ value, onChange, onCustomer, disabled, placeholder, style }) {
  const [data, setData] = useState({ customers: [], canCreate: false })
  const [loading, setLoading] = useState(true)
  const [denied, setDenied] = useState(false)
  const [search, setSearch] = useState('')
  const [quick, setQuick] = useState(null)

  useEffect(() => {
    let alive = true
    loadCustomerOptions()
      .then((d) => { if (alive) setData(d) })
      .catch((err) => { if (alive && err?.response?.status === 403) setDenied(true) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [])

  const byId = useMemo(() => new Map(data.customers.map((c) => [c.id, c])), [data])
  const options = useMemo(() => [
    { value: NONE, label: <Text type="secondary">— Không thuộc khách hàng nào —</Text>, search: 'khong thuoc khach hang nao' },
    ...data.customers.map((c) => ({
      value: c.id,
      search: customerSearchText(c),
      label: (
        <span className="cust-opt">
          <span>{c.name}</span>
          <Text type="secondary" style={{ fontSize: 12 }}> · {c.code}{c.group_name ? ` · ${c.group_name}` : ''}</Text>
        </span>
      ),
    })),
  ], [data])

  const pick = (next) => {
    const v = next === undefined || next === null ? NONE : next
    onChange?.(v)
    onCustomer?.(v === NONE ? null : byId.get(v) || null)
  }

  if (denied) {
    return <Input disabled value={value && value !== NONE ? `Khách hàng #${value}` : ''} placeholder="Không có quyền xem khách hàng" />
  }

  return (
    <>
      <Select
        showSearch
        allowClear
        disabled={disabled}
        loading={loading}
        style={style}
        value={value}
        placeholder={placeholder || 'Chọn khách hàng (để trống = tự gắn theo tên công trình)'}
        options={options}
        filterOption={(input, option) => option.search.includes(foldText(input).trim())}
        onSearch={setSearch}
        onChange={pick}
        onClear={() => pick(NONE)}
        notFoundContent={loading ? 'Đang tải…' : 'Không có khách hàng khớp'}
        dropdownRender={(menu) => (
          <>
            {menu}
            {data.canCreate && (
              <>
                <Divider style={{ margin: '6px 0' }} />
                <Button type="text" block icon={<PlusOutlined />} style={{ textAlign: 'left' }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setQuick({ name: search.trim() })}>
                  Thêm khách hàng{search.trim() ? ` «${search.trim()}»` : ' mới'}
                </Button>
              </>
            )}
          </>
        )}
      />
      <QuickCustomerModal
        open={!!quick}
        initial={quick}
        onClose={() => setQuick(null)}
        onCreated={async (created) => {
          setQuick(null)
          forgetCustomerOptions()
          const fresh = await loadCustomerOptions({ force: true }).catch(() => null)
          if (fresh) setData(fresh)
          const full = fresh?.customers.find((c) => c.id === created.id)
          onChange?.(created.id)
          onCustomer?.(full || { id: created.id, name: created.name, address: created.address, phone: created.phone })
        }}
      />
    </>
  )
}

/** Thêm nhanh khách hàng từ form phiếu — chỉ các ô cơ bản; đủ thông tin sửa ở trang Khách hàng. */
function QuickCustomerModal({ open, initial, onClose, onCreated }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  const [groups, setGroups] = useState([])

  useEffect(() => {
    if (!open) return
    form.resetFields()
    form.setFieldsValue({ name: initial?.name || '' })
    api.get('/customer-groups/').then((r) => setGroups(r.data || [])).catch(() => setGroups([]))
  }, [open, initial, form])

  const submit = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      const contacts = values.contact_name ? [{ name: values.contact_name, phone: values.contact_phone || '', is_primary: true }] : []
      const res = await api.post('/customers/', {
        name: values.name, group: values.group ?? null, address: values.address || '', phone: values.phone || '',
        kind: values.kind || 'company', contacts,
      })
      message.success(`Đã thêm ${res.data.code} · ${res.data.name}`)
      onCreated(res.data)
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa thêm được khách hàng'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} title="Thêm khách hàng" okText="Thêm" onOk={submit} confirmLoading={saving} onCancel={onClose} destroyOnHidden>
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="Tên khách hàng" rules={[{ required: true, whitespace: true, message: 'Nhập tên khách hàng' }]}>
          <Input autoFocus maxLength={255} />
        </Form.Item>
        <Space.Compact block>
          <Form.Item name="group" label="Nhóm" style={{ flex: 1, marginRight: 8 }}>
            <Select allowClear showSearch optionFilterProp="label" placeholder="Chọn nhóm"
              options={groups.map((g) => ({ value: g.id, label: g.name }))}
              onChange={(v) => {
                const g = groups.find((x) => x.id === v)
                if (g && foldText(g.name) === 'khach le') form.setFieldValue('kind', 'person')
              }} />
          </Form.Item>
          <Form.Item name="phone" label="SĐT" style={{ width: 160 }}>
            <Input inputMode="tel" maxLength={50} />
          </Form.Item>
        </Space.Compact>
        <Form.Item name="kind" hidden><Input /></Form.Item>
        <Form.Item name="address" label="Địa chỉ">
          <Input maxLength={500} />
        </Form.Item>
        <Space.Compact block>
          <Form.Item name="contact_name" label="Người liên hệ" style={{ flex: 1, marginRight: 8 }}>
            <Input maxLength={150} />
          </Form.Item>
          <Form.Item name="contact_phone" label="SĐT người liên hệ" style={{ width: 160 }}>
            <Input inputMode="tel" maxLength={50} />
          </Form.Item>
        </Space.Compact>
      </Form>
    </Modal>
  )
}
