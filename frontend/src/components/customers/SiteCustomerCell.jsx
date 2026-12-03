import { Link } from 'react-router-dom'
import { foldText } from '../filters/filterBarModel'
import './siteCustomerCell.css'

/**
 * Công trình + khách hàng trong danh sách / chi tiết phiếu (người dùng chốt 2026-12-03): không còn cột
 * «Khách hàng» riêng — phần lớn khách hàng trùng tên công trình (mỗi Co.opmart một khách hàng).
 * Khách hàng chỉ hiện (dòng phụ) khi tên KHÁC tên công trình.
 */
const norm = (v) => foldText(v).replace(/[^a-z0-9]+/g, '')

export const customerDiffers = (customer, siteName) => Boolean(customer?.name) && norm(customer.name) !== norm(siteName)

/** Ô bảng: tên công trình + dòng phụ «KH: …» khi khác tên */
export default function SiteCustomerCell({ name, customer, sub }) {
  const showCustomer = customerDiffers(customer, name)
  const extra = [sub, showCustomer ? `KH: ${customer.name}` : null].filter(Boolean).join(' · ')
  return (
    <div className="site-customer-cell" title={[name, showCustomer ? `Khách hàng: ${customer.name} (${customer.code})` : null].filter(Boolean).join('\n')}>
      <span className="site-customer-cell__name">{name || '-'}</span>
      {extra ? <span className="site-customer-cell__sub">{extra}</span> : null}
    </div>
  )
}

/** Giá trị dòng «Công trình» của chi tiết phiếu: tên công trình, khách hàng trùng tên → chỉ thêm mã KH */
export function SiteCustomerValue({ name, customer }) {
  if (!customer) return name || '-'
  const link = <Link to={`/customers/${customer.id}`} onClick={(e) => e.stopPropagation()}>{customer.code}</Link>
  if (!customerDiffers(customer, name)) {
    return <span>{name || '-'} <span style={{ color: 'var(--app-text-45)' }}>· {link}</span></span>
  }
  return name || '-'
}

/** Dòng «Khách hàng» riêng chỉ khi tên khác công trình — trả null khi không cần */
export function CustomerValue({ customer }) {
  if (!customer) return null
  return (
    <span>
      <Link to={`/customers/${customer.id}`}>{customer.name}</Link>
      <span style={{ color: 'var(--app-text-45)' }}> · {customer.code}</span>
    </span>
  )
}
