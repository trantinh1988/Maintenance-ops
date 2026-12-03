import { useEffect, useMemo, useState } from 'react'
import { Button, Select, Space, Tag, Typography, message } from 'antd'
import { SaveOutlined } from '@ant-design/icons'
import { Link } from 'react-router-dom'
import { FormSection } from '../../../components/ui'
import { foldText } from '../../../components/filters/filterBarModel'
import { getApiErrorMessage } from '../../../utils/api'
import { customerApi } from '../customerApi'
import { STAT_KINDS } from '../customerModel'

const { Text } = Typography

/**
 * Khối «Công trình & việc» trong Drawer khách hàng: danh sách công trình bảo trì của khách hàng (chọn nhiều,
 * Lưu riêng) + số việc đã gắn theo loại. Công trình đang thuộc khách hàng khác ghi rõ — chọn = chuyển sang.
 */
export default function CustomerSitesSection({ customer, canEdit, onChanged }) {
  const [options, setOptions] = useState([])
  const [value, setValue] = useState([])
  const [initial, setInitial] = useState([])
  const [stats, setStats] = useState(customer?.stats || {})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([customerApi.get(customer.id), customerApi.buildingOptions()])
      .then(([detail, opts]) => {
        if (!alive) return
        // Chỉ công trình bảo trì — công trình khách hàng (loại site) quản lý ở tab Công trình của trang chi tiết
        const ids = (detail.buildings || []).filter((b) => b.type !== 'site').map((b) => b.id)
        setOptions(opts)
        setValue(ids)
        setInitial(ids)
        setStats(detail.stats || {})
      })
      .catch((err) => message.error(getApiErrorMessage(err, 'Không tải được công trình')))
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [customer.id])

  const selectOptions = useMemo(() => options.map((b) => {
    const other = b.customer && b.customer.id !== customer.id ? b.customer : null
    return {
      value: b.id,
      search: foldText([b.name, b.code, b.zone].join(' ')),
      label: (
        <span>
          {b.name}
          <Text type="secondary" style={{ fontSize: 12 }}>
            {b.zone ? ` · ${b.zone}` : ''}{other ? ` · đang thuộc ${other.name}` : ''}{b.status !== 'active' ? ' · ngừng' : ''}
          </Text>
        </span>
      ),
      tagLabel: b.name,
    }
  }), [options, customer.id])

  const dirty = value.length !== initial.length || value.some((id) => !initial.includes(id))

  const save = async () => {
    setSaving(true)
    try {
      const res = await customerApi.setBuildings(customer.id, value)
      message.success(`Đã lưu công trình (+${res.added} / −${res.removed})`)
      setInitial(value)
      setStats(res.customer?.stats || stats)
      onChanged?.()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Chưa lưu được công trình'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <FormSection
      title="Công trình & việc"
      description="Công trình bảo trì của khách hàng. Công trình không có hợp đồng bảo trì: thêm ở tab Công trình của trang chi tiết."
      extra={canEdit && (
        <Button size="small" type="primary" icon={<SaveOutlined />} disabled={!dirty} loading={saving} onClick={save}>
          Lưu công trình
        </Button>
      )}
    >
      <Select
        mode="multiple"
        style={{ width: '100%' }}
        loading={loading}
        disabled={!canEdit}
        value={value}
        onChange={setValue}
        placeholder="Chọn công trình bảo trì của khách hàng"
        options={selectOptions}
        optionLabelProp="tagLabel"
        filterOption={(input, option) => option.search.includes(foldText(input).trim())}
        maxTagCount="responsive"
      />
      <Space size={[6, 6]} wrap style={{ marginTop: 10 }}>
        {STAT_KINDS.filter((k) => k.key !== 'building').map((k) => (
          <Tag key={k.key} bordered={false} color={stats[k.key] ? 'blue' : undefined}>
            {k.label}: {stats[k.key] || 0}
          </Tag>
        ))}
      </Space>
      {initial.length > 0 && (
        <div className="cus-sub" style={{ marginTop: 6 }}>
          Xem mọi việc của một công trình:{' '}
          {initial.slice(0, 4).map((id, i) => {
            const b = options.find((o) => o.id === id)
            return b ? (
              <span key={id}>{i > 0 ? ' · ' : ''}<Link to={`/buildings/${id}/activity`}>{b.name}</Link></span>
            ) : null
          })}
          {initial.length > 4 ? ` · +${initial.length - 4}` : ''}
        </div>
      )}
    </FormSection>
  )
}
