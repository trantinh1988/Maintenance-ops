/**
 * Danh sách khách hàng cho ô «Khách hàng» trong form phiếu / công trình — GET /customer-options/
 * (ai tạo / sửa được phiếu đều đọc được). Nhớ trong phiên, tải lại sau 5 phút hoặc khi thêm khách hàng.
 */
import api from '../../utils/api'
import { foldText } from '../filters/filterBarModel'

const TTL = 5 * 60 * 1000
let state = { at: 0, data: null, promise: null }

export function loadCustomerOptions({ force = false } = {}) {
  if (!force && state.data && Date.now() - state.at < TTL) return Promise.resolve(state.data)
  if (!force && state.promise) return state.promise
  state.promise = api.get('/customer-options/')
    .then((r) => {
      state = {
        at: Date.now(),
        data: { customers: r.data?.customers || [], groups: r.data?.groups || [], canCreate: !!r.data?.can_create },
        promise: null,
      }
      return state.data
    })
    .catch((err) => {
      state.promise = null
      throw err
    })
  return state.promise
}

export function forgetCustomerOptions() {
  state = { at: 0, data: null, promise: null }
}

export const customerSearchText = (c) => foldText([c.name, c.code, c.group_name, ...(c.aliases || []), ...(c.buildings || []).map((b) => b.name)].join(' | '))

/**
 * Ô trống của form điền theo khách hàng vừa chọn (không ghi đè ô đã nhập).
 * fields: { name?, address?, contact?, phone? } = tên trường của form.
 * Trả { patch, filled } — filled = nhãn các ô đã điền (cho message).
 */
export function customerFill(customer, current, fields) {
  const patch = {}
  const filled = []
  if (!customer) return { patch, filled }
  const put = (field, value, label) => {
    if (!field || !value || String(current?.[field] || '').trim()) return
    patch[field] = value
    filled.push(label)
  }
  // Tên công trình: khách hàng có đúng 1 công trình → tên công trình, không thì tên khách hàng
  const site = customer.buildings?.length === 1 ? customer.buildings[0].name : customer.name
  put(fields.name, site, 'công trình')
  put(fields.address, customer.address, 'địa chỉ')
  put(fields.contact, customer.contact_name, 'người liên hệ')
  put(fields.phone, customer.contact_phone || customer.phone, 'số điện thoại')
  return { patch, filled }
}

/** Giá trị gửi API: undefined = không gửi (giữ / để máy tự gắn theo tên), 'none' = không thuộc KH nào. */
export const customerPayload = (value) => (value === undefined ? {} : { customer_id: value === 'none' ? 'none' : value ?? 'none' })

/** Giá trị ô từ bản ghi đọc API (record.customer) */
export const customerFieldValue = (record) => (record?.customer?.id ?? undefined)
