/**
 * Logic thuần của trang Khách hàng (lọc, đếm thẻ, dòng xuất Excel). Luật dữ liệu ở backend
 * services/customers.py — trang nạp cả danh sách (vài trăm dòng) rồi lọc ở trình duyệt.
 */
import { foldText } from '../../components/filters/filterBarModel'

export const NO_GROUP = 'none'

export const KIND_OPTIONS = [
  { value: 'company', label: 'Doanh nghiệp / tổ chức' },
  { value: 'person', label: 'Cá nhân' },
]
export const KIND_LABEL = Object.fromEntries(KIND_OPTIONS.map((o) => [o.value, o.label]))

export const STATUS_OPTIONS = [
  { value: 'active', label: 'Đang hợp tác' },
  { value: 'inactive', label: 'Ngừng hợp tác' },
]
export const STATUS_LABEL = Object.fromEntries(STATUS_OPTIONS.map((o) => [o.value, o.label]))

/** Thẻ «cần bổ sung» — bấm để lọc (không có chip riêng trên thanh lọc) */
export const ATTENTION = {
  no_group: { label: 'Chưa có nhóm', test: (c) => !c.group },
  no_contact: { label: 'Thiếu SĐT / liên hệ', test: (c) => !contactPhone(c) },
  no_address: { label: 'Thiếu địa chỉ', test: (c) => !String(c.address || '').trim() },
}

export const primaryContact = (c) => (c?.contacts || []).find((x) => x.is_primary) || c?.contacts?.[0] || null

/** SĐT để gọi: của khách hàng, không có thì của người liên hệ chính / bất kỳ */
export const contactPhone = (c) => c?.phone || primaryContact(c)?.phone || (c?.contacts || []).find((x) => x.phone)?.phone || ''

const haystack = (c) => foldText([
  c.code, c.name, c.address, c.phone, c.email, c.tax_code, c.note, c.group_name,
  ...(c.aliases || []),
  ...(c.contacts || []).flatMap((x) => [x.name, x.phone, x.email, x.position]),
].filter(Boolean).join(' | '))

export function filterCustomers(list, { search, group, kind, status, attention } = {}) {
  const words = foldText(search).split(/\s+/).filter(Boolean)
  const digits = String(search || '').replace(/\D/g, '')
  return list.filter((c) => {
    if (group === NO_GROUP && c.group) return false
    if (group && group !== NO_GROUP && c.group !== group) return false
    if (kind && c.kind !== kind) return false
    if (status && c.status !== status) return false
    if (attention && ATTENTION[attention] && !ATTENTION[attention].test(c)) return false
    if (words.length) {
      const text = haystack(c)
      const phoneHit = digits.length >= 4 && text.replace(/\D/g, '').includes(digits)
      if (!phoneHit && !words.every((w) => text.includes(w))) return false
    }
    return true
  })
}

export function cardCounts(list) {
  const out = { total: list.length, company: 0, person: 0, inactive: 0 }
  Object.keys(ATTENTION).forEach((k) => { out[k] = 0 })
  list.forEach((c) => {
    if (c.kind === 'person') out.person += 1
    else out.company += 1
    if (c.status === 'inactive') out.inactive += 1
    Object.entries(ATTENTION).forEach(([k, a]) => { if (a.test(c)) out[k] += 1 })
  })
  return out
}

export function groupOptions(groups, list) {
  const counts = {}
  let none = 0
  list.forEach((c) => {
    if (c.group) counts[c.group] = (counts[c.group] || 0) + 1
    else none += 1
  })
  return [
    ...groups.map((g) => ({ value: g.id, label: `${g.name} (${counts[g.id] || 0})` })),
    { value: NO_GROUP, label: `Chưa có nhóm (${none})` },
  ]
}

export const EXPORT_COLUMNS = [
  { key: 'code', label: 'Mã KH', width: 10 },
  { key: 'name', label: 'Tên khách hàng', width: 34 },
  { key: 'group', label: 'Nhóm', width: 24 },
  { key: 'kind', label: 'Loại', width: 18 },
  { key: 'address', label: 'Địa chỉ', width: 40 },
  { key: 'phone', label: 'SĐT', width: 14 },
  { key: 'email', label: 'Email', width: 24 },
  { key: 'tax_code', label: 'Mã số thuế', width: 14 },
  { key: 'contacts', label: 'Người liên hệ', width: 40 },
  { key: 'aliases', label: 'Tên khác trên phiếu', width: 34 },
  { key: 'status', label: 'Trạng thái', width: 14 },
  { key: 'note', label: 'Ghi chú', width: 30 },
]

export const exportRow = (c) => ({
  code: c.code,
  name: c.name,
  group: c.group_name || '',
  kind: KIND_LABEL[c.kind] || '',
  address: c.address,
  phone: c.phone,
  email: c.email,
  tax_code: c.tax_code,
  contacts: (c.contacts || [])
    .map((x) => [x.name, x.position, x.phone, x.email].filter(Boolean).join(' · '))
    .join('\n'),
  aliases: (c.aliases || []).join('\n'),
  status: STATUS_LABEL[c.status] || '',
  note: c.note,
})
