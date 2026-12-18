import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Form, Typography, message } from 'antd'
import { EnvironmentOutlined, PlusOutlined } from '@ant-design/icons'
import { foldText } from '../filters/filterBarModel'
import { loadCustomerOptions } from './customerOptions'
import { NONE } from './CustomerSelect'
import SiteFormModal from './SiteFormModal'
import { loadSiteOptions, siteKey, siteSearchText } from './siteOptions'

const { Text } = Typography

/**
 * Ô «Công trình» của Sửa chữa / Hạng mục nhỏ / Dự án theo danh mục công trình (người dùng chốt 2026-12-03,
 * services/customer_sites.py). Form giữ ô chữ `fields.name` (building_name, bắt buộc như cũ) + ô ẩn `site_id`.
 *   • Gợi ý = danh mục công trình; chọn khách hàng → công trình của khách hàng đó lên đầu, KH có 1 công trình
 *     và ô trống → điền luôn.
 *   • Chọn công trình → site_id, địa chỉ / người liên hệ / SĐT của CÔNG TRÌNH (chỉ ô trống hoặc ô do công trình
 *     trước điền), khách hàng = khách hàng của công trình (ô Khách hàng khóa — đổi ở trang Khách hàng).
 *   • Gõ tên khác → bỏ site_id; rời ô mà tên trùng đúng một công trình → tự chọn.
 *   • Tên chưa có trong danh mục → «+ Thêm vào danh mục» (SiteFormModal điền sẵn). Sửa chữa khách lẻ mang máy
 *     tới công ty: không cần công trình, chọn khách hàng trực tiếp.
 * fields: { name, address?, contact?, phone? }.
 * Trả: options, onSelect, onChange, onBlur (gọi trong handler của ô), onCustomer (CustomerSelect), siteHint,
 *      customerLocked, customerTip, modal (render một lần trong form), site (công trình đang chọn).
 */
export default function useWorkSite(form, fields, { walkIn = false } = {}) {
  const [sites, setSites] = useState([])
  const [canCreate, setCanCreate] = useState(false)
  const [customers, setCustomers] = useState([])
  const [modal, setModal] = useState(null) // {siteId} | {initial}
  const autoFilled = useRef({})

  const reload = (force = false) => loadSiteOptions({ force })
    .then((d) => { setSites(d.sites); setCanCreate(d.canCreate) })
    .catch(() => {})
  useEffect(() => {
    reload()
    loadCustomerOptions().then((d) => setCustomers(d.customers)).catch(() => {})
  }, [])

  const siteId = Form.useWatch('site_id', form)
  const customerId = Form.useWatch('customer_id', form)
  const name = Form.useWatch(fields.name, form)
  const byId = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites])
  const site = siteId ? byId.get(siteId) || null : null
  const customerOf = (cid) => customers.find((c) => c.id === cid) || null
  const current = customerId && customerId !== NONE ? customerOf(customerId) : null

  // Tên trùng nhau (khác khách hàng) → giá trị kèm mã để AutoComplete phân biệt
  const dupNames = useMemo(() => {
    const count = new Map()
    sites.forEach((s) => count.set(siteKey(s.name), (count.get(siteKey(s.name)) || 0) + 1))
    return count
  }, [sites])
  const valueOf = (s) => (dupNames.get(siteKey(s.name)) > 1 ? `${s.name} · ${s.code}` : s.name)

  const toOption = (s) => ({
    value: valueOf(s),
    key: s.id,
    site: s,
    search: siteSearchText(s),
    label: (
      <span>
        {s.name}
        <Text type="secondary" style={{ fontSize: 12 }}>
          {s.address || s.zone ? <>{' '}· {s.address || s.zone}</> : null}
        </Text>
      </span>
    ),
  })

  const options = useMemo(() => {
    if (!current) return sites.map(toOption)
    const mine = sites.filter((s) => s.customer_id === current.id)
    if (!mine.length) return sites.map(toOption)
    return [
      { label: `Công trình của ${current.name}`, options: mine.map(toOption) },
      { label: 'Công trình khác', options: sites.filter((s) => s.customer_id !== current.id).map(toOption) },
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sites, current, dupNames])

  const filterOption = (input, option) => !option?.search || option.search.includes(foldText(input).trim())

  /** Điền theo công trình: ô trống hoặc ô do công trình trước tự điền (chưa sửa tay) */
  const apply = (s, { quiet = false } = {}) => {
    const values = form.getFieldsValue(true)
    const patch = { site_id: s.id, [fields.name]: s.name }
    const filled = []
    const put = (field, value, label) => {
      if (!field || !value) return
      const cur = String(values[field] || '').trim()
      if (cur && autoFilled.current[field] !== values[field]) return
      if (cur === value) return
      patch[field] = value
      autoFilled.current[field] = value
      filled.push(label)
    }
    // Công trình trước tự điền mà công trình mới không có → bỏ
    Object.entries(autoFilled.current).forEach(([f, v]) => { if (values[f] === v) patch[f] = '' })
    autoFilled.current = {}
    // `fill` = của công trình, thiếu thì của khách hàng (services/customer_sites.fill_values)
    const f = s.fill || s
    put(fields.address, f.address, 'địa chỉ')
    put(fields.contact, f.contact_name, 'người liên hệ')
    put(fields.phone, f.contact_phone, 'số điện thoại')
    if (s.customer_id && s.customer_id !== values.customer_id) {
      patch.customer_id = s.customer_id
      filled.push(`khách hàng ${customerOf(s.customer_id)?.name || ''}`.trim())
    }
    form.setFieldsValue(patch)
    if (!quiet && filled.length) message.info(`Đã điền ${filled.join(', ')} theo công trình`)
  }

  const onSelect = (_value, option) => {
    if (option?.site) apply(option.site)
  }

  const onChange = (text) => {
    if (site && siteKey(text) !== siteKey(site.name) && text !== valueOf(site)) {
      form.setFieldsValue({ site_id: null })
    }
  }

  const onBlur = () => {
    if (form.getFieldValue('site_id')) return
    const text = form.getFieldValue(fields.name)
    const key = siteKey(text)
    if (!key) return
    let same = sites.filter((s) => siteKey(s.name) === key)
    if (same.length > 1 && current) same = same.filter((s) => s.customer_id === current.id)
    if (same.length === 1) apply(same[0])
  }

  const onCustomer = (c) => {
    if (!c) return
    if (form.getFieldValue('site_id') || String(form.getFieldValue(fields.name) || '').trim()) return
    const mine = sites.filter((s) => s.customer_id === c.id)
    if (mine.length === 1) apply(mine[0])
  }

  const customerLocked = Boolean(site?.customer_id)
  // Giải thích ở ⓘ cạnh tên ô (Form.Item `tooltip`), không in dưới ô — 2026-12-03, form gọn hơn.
  const customerTip = customerLocked
    ? 'Khách hàng lấy theo công trình. Muốn đổi: sửa khách hàng của công trình ở trang Khách hàng.'
    : walkIn ? 'Khách lẻ mang máy tới công ty: chọn khách hàng, không cần công trình trong danh mục.' : null

  const openAdd = () => setModal({
    initial: {
      name: String(form.getFieldValue(fields.name) || '').trim(),
      address: fields.address ? form.getFieldValue(fields.address) : '',
      contact_name: fields.contact ? form.getFieldValue(fields.contact) : '',
      contact_phone: fields.phone ? form.getFieldValue(fields.phone) : '',
      customer_id: customerId && customerId !== NONE ? customerId : undefined,
    },
  })

  const siteFill = site?.fill || site
  const siteContact = siteFill ? [siteFill.contact_name, siteFill.contact_phone].filter(Boolean).join(' ') : ''
  const siteHint = site ? (
    <span>
      <EnvironmentOutlined /> Trong danh mục
      {siteContact ? ` · ${siteFill.contact_from === 'customer' ? 'Liên hệ của khách hàng: ' : ''}${siteContact}` : ''}
      {' '}
      <Button type="link" size="small" style={{ padding: 0, height: 'auto' }} onClick={() => setModal({ siteId: site.id })}>
        Sửa công trình
      </Button>
    </span>
  ) : String(name || '').trim() ? (
    <span>
      Chưa có trong danh mục công trình
      {canCreate && (
        <>
          {' — '}
          <Button type="link" size="small" icon={<PlusOutlined />} style={{ padding: 0, height: 'auto' }} onClick={openAdd}>
            Thêm vào danh mục
          </Button>
        </>
      )}
    </span>
  ) : null

  const modalEl = (
    <SiteFormModal
      open={!!modal}
      siteId={modal?.siteId}
      initial={modal?.initial}
      onClose={() => setModal(null)}
      onSaved={async (saved) => {
        setModal(null)
        const fresh = await loadSiteOptions({ force: true }).catch(() => null)
        if (fresh) { setSites(fresh.sites); setCanCreate(fresh.canCreate) }
        const s = fresh?.sites.find((x) => x.id === saved.id) || {
          ...saved, customer_id: saved.customer?.id ?? null,
        }
        apply(s, { quiet: true })
      }}
    />
  )

  return {
    options, filterOption, onSelect, onChange, onBlur, onCustomer,
    siteHint, customerLocked, customerTip, modal: modalEl, site, current,
  }
}

/** Giá trị ô ẩn site_id từ bản ghi API (record.site) */
export const siteFieldValue = (record) => record?.site?.id ?? null
