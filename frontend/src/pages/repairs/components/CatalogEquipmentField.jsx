import { useEffect, useMemo, useState } from 'react'
import { Form, Select } from 'antd'
import api, { getResponseData } from '../../../utils/api'
import { foldText } from '../../../components/filters/filterBarModel'
import { equipmentLabel } from '../../../utils/criticalEquipment'

/**
 * F3 — chọn thiết bị từ danh mục Thiết bị của công trình (ô ẩn `equipment_id` của form Sửa chữa).
 * Chọn → điền Thiết bị / Model / Serial / Hệ thống; bỏ chọn chỉ gỡ liên kết, giữ chữ đã điền.
 * Công trình chưa có trong danh mục (khách lẻ, tên mới) → không hiện ô.
 */
const cache = new Map()

async function loadEquipment(buildingId) {
  if (cache.has(buildingId)) return cache.get(buildingId)
  const promise = api
    .get('/equipment/', { params: { building: buildingId, page_size: 300, cache_ttl: 300 } })
    .then((res) => getResponseData(res) || [])
    .catch(() => [])
  cache.set(buildingId, promise)
  return promise
}

export default function CatalogEquipmentField({ form, siteId, disabled }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const selected = Form.useWatch('equipment_id', form)
  useEffect(() => {
    let alive = true
    if (!siteId) {
      setItems([])
      if (form.getFieldValue('equipment_id')) form.setFieldValue('equipment_id', null)
      return undefined
    }
    setLoading(true)
    loadEquipment(siteId).then((rows) => {
      if (!alive) return
      setItems(rows)
      setLoading(false)
      // Thiết bị đã chọn không thuộc công trình này (vừa đổi công trình) → gỡ liên kết, giữ chữ đã điền
      const current = form.getFieldValue('equipment_id')
      if (current && rows.length && !rows.some((x) => x.id === current)) form.setFieldValue('equipment_id', null)
    })
    return () => {
      alive = false
    }
  }, [siteId, form])

  const options = useMemo(
    () =>
      items.map((eq) => ({
        value: eq.id,
        label: equipmentLabel(eq),
        system: eq.system_type_name || '',
        search: foldText(`${eq.name} ${eq.model || ''} ${eq.serial_number || ''} ${eq.system_type_name || ''}`),
      })),
    [items]
  )

  if (!siteId || (!loading && !items.length && !selected)) return null

  const onChange = (value) => {
    const eq = items.find((x) => x.id === value)
    form.setFieldValue('equipment_id', value ?? null)
    if (!eq) return
    const patch = { equipment_name: eq.name }
    if (eq.model) patch.model = eq.model
    if (eq.serial_number) patch.serial_number = eq.serial_number
    if (eq.system_type_name && !form.getFieldValue('system_type_name')) patch.system_type_name = eq.system_type_name
    form.setFieldsValue(patch)
  }

  return (
    <Form.Item
      label="Chọn từ danh mục thiết bị"
      tooltip="Thiết bị đã khai báo ở trang Thiết bị của công trình này. Chọn để điền sẵn tên, model, serial và liên kết lịch sử sửa chữa với thiết bị."
    >
      <Select
        allowClear
        showSearch
        loading={loading}
        disabled={disabled}
        value={selected ?? undefined}
        onChange={onChange}
        placeholder={loading ? 'Đang tải…' : `${items.length} thiết bị của công trình`}
        options={options}
        optionRender={(opt) => (
          <div>
            <div>{opt.data.label}</div>
            {opt.data.system && <div style={{ fontSize: 12, color: 'var(--app-text-45)' }}>{opt.data.system}</div>}
          </div>
        )}
        filterOption={(input, opt) => opt.search.includes(foldText(input))}
      />
    </Form.Item>
  )
}
