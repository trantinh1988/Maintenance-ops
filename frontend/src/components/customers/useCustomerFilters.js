import { useEffect, useMemo, useState } from 'react'
import { loadCustomerOptions } from './customerOptions'

export const CUSTOMER_NONE = 'none'

/**
 * Hai chip lọc «Khách hàng» + «Nhóm KH» cho FilterBar (GĐ4a, 2026-11-28).
 *   value: { customer, customer_group } — id | 'none' | null
 *   onChange(patch) — patch chỉ có khóa vừa đổi
 * Máy chủ nhận ?customer= / ?customer_group= (customer_filters.py); trang lọc ở trình duyệt dùng
 * `matchCustomerFilter`. Không đọc được danh sách khách hàng (không có quyền) → không có chip.
 * Chip Khách hàng + Nhóm KH nằm sau «+ Lọc thêm» tới khi được chọn (`more`, 2026-12-03 — trước đó chip Khách hàng luôn hiện).
 */
export default function useCustomerFilters({ value = {}, onChange, more = true } = {}) {
  const [data, setData] = useState(null)
  useEffect(() => {
    let alive = true
    loadCustomerOptions().then((d) => { if (alive) setData(d) }).catch(() => { if (alive) setData(false) })
    return () => { alive = false }
  }, [])

  const groupById = useMemo(() => {
    const map = new Map()
    ;(data?.customers || []).forEach((c) => map.set(c.id, c.group_id ?? null))
    return map
  }, [data])

  const fields = useMemo(() => {
    if (!data) return []
    return [
      {
        key: 'customer',
        label: 'Khách hàng',
        width: 200,
        more, // sau «+ Lọc thêm» (2026-12-03) — mở từ trang Khách hàng (?customer=) thì có giá trị nên tự hiện
        value: value.customer ?? null,
        options: [
          { value: CUSTOMER_NONE, label: 'Chưa gắn khách hàng' },
          ...data.customers.map((c) => ({ value: c.id, label: `${c.name} · ${c.code}` })),
        ],
        onChange: (v) => onChange?.({ customer: v ?? null }),
      },
      {
        key: 'customer_group',
        label: 'Nhóm KH',
        width: 190,
        more,
        value: value.customer_group ?? null,
        options: [
          ...data.groups.map((g) => ({ value: g.id, label: g.name })),
          { value: CUSTOMER_NONE, label: 'Khách hàng chưa có nhóm' },
        ],
        onChange: (v) => onChange?.({ customer_group: v ?? null }),
      },
    ]
  }, [data, value.customer, value.customer_group, onChange, more])

  /** Lọc tại trình duyệt (record.customer = {id,…} từ API) */
  const matchCustomerFilter = (record) => {
    const cid = record?.customer?.id ?? null
    if (value.customer != null) {
      if (value.customer === CUSTOMER_NONE ? cid != null : cid !== value.customer) return false
    }
    if (value.customer_group != null) {
      if (cid == null) return false
      const gid = groupById.get(cid) ?? null
      if (value.customer_group === CUSTOMER_NONE ? gid != null : gid !== value.customer_group) return false
    }
    return true
  }

  return { fields, matchCustomerFilter }
}

/** Tham số gửi API từ giá trị bộ lọc */
export const customerFilterParams = (value = {}) => {
  const out = {}
  if (value.customer != null) out.customer = value.customer
  if (value.customer_group != null) out.customer_group = value.customer_group
  return out
}

/** ?customer= / ?customer_group= trên đường dẫn → giá trị bộ lọc (link «Mọi việc của khách hàng») */
export const customerFilterFromUrl = (search = (typeof window !== 'undefined' ? window.location.search : '')) => {
  const params = new URLSearchParams(search)
  const read = (key) => {
    const raw = params.get(key)
    if (raw === CUSTOMER_NONE) return CUSTOMER_NONE
    const n = Number(raw)
    return raw && Number.isInteger(n) && n > 0 ? n : null
  }
  return { customer: read('customer'), customer_group: read('customer_group') }
}
