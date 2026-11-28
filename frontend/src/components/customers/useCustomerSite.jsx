import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Form, message } from 'antd'
import { foldText } from '../filters/filterBarModel'
import { loadCustomerOptions } from './customerOptions'
import { NONE } from './CustomerSelect'

/**
 * Đồng bộ ô «Khách hàng» ↔ ô «Công trình» trong form phiếu (người dùng chốt 2026-11-28):
 *   • Chọn khách hàng → gợi ý công trình CỦA khách hàng trước; KH chỉ có 1 công trình (hoặc chưa gắn công trình)
 *     và ô Công trình trống / đang là công trình của KH khác → điền công trình.
 *   • Chọn / gõ công trình thuộc một khách hàng (công trình đã gắn, tên hoặc tên khác của KH) → ô Khách hàng trống
 *     thì tự chọn; đang là KH khác thì báo `mismatch` + nút «Đổi sang …».
 *   • Địa chỉ = địa chỉ CÔNG TRÌNH (công trình đã gắn có địa chỉ), không có mới lấy địa chỉ khách hàng.
 *     Người liên hệ / SĐT = liên hệ chính của khách hàng. Chỉ điền ô còn trống.
 *   • Xóa / đổi khách hàng → ô do khách hàng trước tự điền mà người dùng chưa sửa thì bỏ (không để sót địa chỉ
 *     của khách cũ).
 *
 * fields: { name, address?, contact?, phone? } — tên trường của form.
 * options: { fillSite = true, warnMismatch = true } — form Công trình bảo trì tắt cả hai (chính nó là công trình:
 *   không điền tên công trình khác, đổi khách hàng của nó là chủ ý).
 * Trả: onCustomer (truyền cho CustomerSelect), onSiteChosen(name), siteHint (đặt vào `extra` ô Công trình),
 *      groupSiteOptions(names) → options AutoComplete có nhóm «Công trình của khách hàng».
 */
export default function useCustomerSite(form, fields, { fillSite = true, warnMismatch = true } = {}) {
  const [customers, setCustomers] = useState([])
  const autoFilled = useRef({}) // {field: giá trị máy đã điền} — để bỏ khi xóa / đổi khách hàng
  useEffect(() => {
    let alive = true
    loadCustomerOptions().then((d) => { if (alive) setCustomers(d.customers) }).catch(() => {})
    return () => { alive = false }
  }, [])

  const customerId = Form.useWatch('customer_id', form)
  const siteName = Form.useWatch(fields.name, form)
  const current = useMemo(() => customers.find((c) => c.id === customerId) || null, [customers, customerId])

  // Tên công trình (không dấu) → khách hàng sở hữu: công trình đã gắn trước, rồi tên / tên khác của KH
  const owners = useMemo(() => {
    const map = new Map()
    const put = (name, c) => {
      const key = foldText(name).trim().replace(/\s+/g, ' ')
      if (!key) return
      const list = map.get(key) || []
      if (!list.some((x) => x.id === c.id)) list.push(c)
      map.set(key, list)
    }
    customers.forEach((c) => (c.buildings || []).forEach((b) => put(b.name, c)))
    customers.forEach((c) => [c.name, ...(c.aliases || [])].forEach((n) => put(n, c)))
    return map
  }, [customers])

  const ownerOf = (name) => {
    const list = owners.get(foldText(name).trim().replace(/\s+/g, ' ')) || []
    return list.length === 1 ? list[0] : null
  }
  const sitesOf = (c) => {
    if (!c) return []
    const names = (c.buildings || []).map((b) => b.name)
    return names.length ? names : [c.name]
  }
  const buildingOf = (c, name) => (c?.buildings || []).find((b) => foldText(b.name) === foldText(name)) || null

  /** Ô trống: địa chỉ theo công trình (không có thì theo KH), liên hệ / SĐT theo KH */
  const contactPatch = (c, site, values, patch, filled) => {
    const empty = (f) => f && !String(values?.[f] || '').trim() && !(f in patch)
    const b = buildingOf(c, site)
    const address = b?.address || c.address
    if (empty(fields.address) && address) { patch[fields.address] = address; filled.push('địa chỉ') }
    if (empty(fields.contact) && c.contact_name) { patch[fields.contact] = c.contact_name; filled.push('người liên hệ') }
    const phone = c.contact_phone || c.phone
    if (empty(fields.phone) && phone) { patch[fields.phone] = phone; filled.push('số điện thoại') }
  }

  const remember = (patch) => {
    Object.entries(patch).forEach(([k, v]) => { if (k !== 'customer_id' && v) autoFilled.current[k] = v })
  }

  /** Ô do khách hàng trước điền mà người dùng chưa sửa → '' (bỏ) */
  const staleFill = (values) => {
    const out = {}
    Object.entries(autoFilled.current).forEach(([k, v]) => { if (values[k] === v) out[k] = '' })
    autoFilled.current = {}
    return out
  }

  const onCustomer = (c) => {
    const formValues = form.getFieldsValue(true)
    const stale = staleFill(formValues)
    if (!c) {
      if (Object.keys(stale).length) {
        form.setFieldsValue(stale)
        message.info('Đã bỏ thông tin tự điền theo khách hàng cũ')
      }
      return
    }
    const values = { ...formValues, ...stale }
    const patch = {}
    const filled = []
    let site = String(values[fields.name] || '').trim()
    const siteOwner = site ? ownerOf(site) : null
    const sites = sitesOf(c)
    // Công trình trống, hoặc đang là công trình của KH khác → thay bằng công trình của KH này (khi chỉ có 1)
    let replaced = false
    if (fillSite && (!site || (siteOwner && siteOwner.id !== c.id)) && sites.length === 1) {
      replaced = Boolean(site)
      patch[fields.name] = sites[0]
      site = sites[0]
      filled.push('công trình')
    }
    // Thay công trình → địa chỉ cũ (của công trình kia) không còn đúng: tính lại
    const view = replaced && fields.address ? { ...values, [fields.address]: '' } : values
    contactPatch(c, site, view, patch, filled)
    if (replaced && fields.address && !(fields.address in patch)) patch[fields.address] = ''
    remember(patch)
    const all = { ...stale, ...patch }
    if (Object.keys(all).length) form.setFieldsValue(all)
    if (filled.length) message.info(`Đã điền ${filled.join(', ')} theo khách hàng`)
  }

  /** Gọi khi chọn / gõ xong công trình (onSelect / onBlur) */
  const onSiteChosen = (name) => {
    const owner = name ? ownerOf(name) : null
    if (!owner) return
    const cid = form.getFieldValue('customer_id')
    if (cid === undefined || cid === null) {
      const values = form.getFieldsValue(true)
      const patch = { customer_id: owner.id }
      const filled = [`khách hàng ${owner.name}`]
      contactPatch(owner, name, values, patch, filled)
      remember(patch)
      form.setFieldsValue(patch)
      message.info(`Đã chọn ${filled.join(', ')} theo công trình`)
    }
  }

  const siteOwner = siteName ? ownerOf(siteName) : null
  const mismatch = warnMismatch && current && customerId !== NONE && siteOwner && siteOwner.id !== current.id ? siteOwner : null
  const siteHint = mismatch ? (
    <span style={{ color: 'var(--app-tone-warning, #d46b08)' }}>
      Công trình này thuộc khách hàng <b>{mismatch.name}</b>, không phải {current.name}.{' '}
      <Button type="link" size="small" style={{ padding: 0, height: 'auto' }}
        onClick={() => form.setFieldsValue({ customer_id: mismatch.id })}>
        Đổi sang {mismatch.name}
      </Button>
    </span>
  ) : fillSite && current && siteName && !siteOwner ? (
    <span>Công trình mới của khách hàng {current.name}</span>
  ) : null

  /** Gợi ý AutoComplete: công trình của khách hàng đang chọn lên đầu (nhóm riêng) */
  const groupSiteOptions = (names = []) => {
    const mine = current ? sitesOf(current) : []
    if (!mine.length) return names.map((n) => ({ value: n }))
    const mineKeys = new Set(mine.map((n) => foldText(n)))
    return [
      { label: `Công trình của ${current.name}`, options: mine.map((n) => ({ value: n })) },
      { label: 'Công trình khác', options: names.filter((n) => !mineKeys.has(foldText(n))).map((n) => ({ value: n })) },
    ]
  }

  return { onCustomer, onSiteChosen, siteHint, groupSiteOptions, current, mismatch }
}
