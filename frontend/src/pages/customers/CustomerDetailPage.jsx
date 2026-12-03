import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, Empty, Input, Modal, Segmented, Select, Space, Spin, Tag, Tooltip, message } from 'antd'
import {
  CloseOutlined,
  EditOutlined,
  EnvironmentOutlined,
  MailOutlined,
  PlusOutlined,
  PhoneOutlined,
  ReloadOutlined,
  SafetyOutlined,
  SearchOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api, { getApiErrorMessage } from '../../utils/api'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useModulePermission } from '../../hooks/useModulePermission'
import { StatCards } from '../../components/ui'
import { foldText } from '../../components/filters/filterBarModel'
import { forgetCustomerOptions } from '../../components/customers/customerOptions'
import SiteFormModal from '../../components/customers/SiteFormModal'
import { forgetSiteOptions, SITE_TYPE_LABEL } from '../../components/customers/siteOptions'
import DrilldownToolbar from '../buildings/components/DrilldownToolbar'
import { JobSpanRow, KIND_ICON, WorkRow, groupByMonth } from '../buildings/components/ActivityRows'
import { customerApi } from './customerApi'
import { KIND_LABEL, STATUS_LABEL, primaryContact } from './customerModel'
import CustomerFormDrawer from './components/CustomerFormDrawer'
import GroupTag from './components/GroupTag'
import '../buildings/buildings.css'
import '../buildings/drilldown/drilldown.css'
import '../buildings/buildingActivity.css'
import './customers.css'

/** «Xem tất cả» → trang nguồn đã lọc theo khách hàng (GĐ4a: ?customer=) */
const LIST_PATH = {
  incident: (id) => `/incidents?customer=${id}&view=list`,
  repair: (id) => `/repairs?customer=${id}`,
  maintenance: (id) => `/assignments/add?customer=${id}&view=list`,
  construction: (id) => `/assignments/construction?customer=${id}`,
  project: (id) => `/projects?customer=${id}`,
}

const money = (v) => `${Math.round(v || 0).toLocaleString('vi-VN')} đ`

/** «2 sự cố · 1 hạng mục nhỏ» — việc đang mở của một công trình */
const openText = (open = {}, labelOf = {}) => Object.entries(open)
  .filter(([, n]) => n > 0)
  .map(([k, n]) => `${n} ${(labelOf[k] || k).toLowerCase()}`)
  .join(' · ')

/**
 * Trang chi tiết khách hàng — `/customers/:customerId` (GĐ4b, làm lại 2026-12-03). Dữ liệu
 * `GET /customers/<id>/activity/?year=` (services/customer_activity.py).
 * Mỗi con số một chỗ: thẻ = việc đang mở theo loại (bấm = lọc), Bảo hành, Doanh thu; tab Công trình = từng
 * địa điểm (công trình trong danh mục + tên chỉ ghi trên phiếu) với việc đang mở của nó, bấm = lọc cả trang
 * theo công trình đó (thay thẻ «Công trình» + link sang Tổng hợp công trình — trùng số với các thẻ).
 * Dòng thời gian: mỗi việc một dòng bắt đầu → kết thúc.
 * ?tab=open|timeline|sites|revenue · ?kind= · ?site= (b<id> | n:<tên>) · ?year=.
 */
export default function CustomerDetailPage() {
  const { customerId } = useParams()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const { canEdit } = useModulePermission('customers')
  const [searchParams, setSearchParams] = useSearchParams()
  const kind = searchParams.get('kind') || 'all'
  const site = searchParams.get('site') || ''
  const [siteSearch, setSiteSearch] = useState('')
  const [siteModal, setSiteModal] = useState(null) // {siteId} | {initial}
  const tab = ['timeline', 'sites', 'revenue'].includes(searchParams.get('tab')) ? searchParams.get('tab') : 'open'
  const [year, setYear] = useState(() => Number(searchParams.get('year')) || dayjs().year())
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [editOpen, setEditOpen] = useState(false)
  const [groups, setGroups] = useState([])

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.get(`/customers/${customerId}/activity/`, { params: { year } })
      setData(res.data)
    } catch (err) {
      setError(err?.response?.status === 404 ? 'Không tìm thấy khách hàng' : 'Không tải được thông tin khách hàng')
    } finally {
      setLoading(false)
    }
  }, [customerId, year])

  useEffect(() => { load() }, [load])

  const setParam = (key, value, fallback) => {
    const next = new URLSearchParams(searchParams)
    if (!value || value === fallback) next.delete(key)
    else next.set(key, value)
    setSearchParams(next, { replace: true })
  }

  const c = data?.detail
  const kinds = data?.kinds || []
  const labelOf = useMemo(() => Object.fromEntries(kinds.map((k) => [k.key, k.label])), [kinds])

  const sites = data?.sites || []
  const siteOf = useMemo(() => Object.fromEntries(sites.map((x) => [x.key, x])), [sites])
  const currentSite = site ? siteOf[site] : null
  const matchSite = useCallback((row) => !site || row.site_key === site, [site])

  const openRows = useMemo(() => {
    if (!data) return []
    const keys = kind === 'all' ? kinds.map((k) => k.key) : [kind]
    return keys.flatMap((k) => data.open?.[k] || []).filter(matchSite)
  }, [data, kinds, kind, matchSite])

  const months = useMemo(
    () => groupByMonth((data?.timeline || []).filter((e) => (kind === 'all' || e.kind === kind) && matchSite(e))),
    [data, kind, matchSite],
  )

  const shownSites = useMemo(() => {
    const q = foldText(siteSearch).trim()
    return q ? sites.filter((x) => foldText(`${x.name} ${x.code} ${x.zone} ${x.address}`).includes(q)) : sites
  }, [sites, siteSearch])
  const showSite = !site && sites.length > 1

  const openEdit = async () => {
    try {
      setGroups(await customerApi.groups())
    } catch {
      setGroups([])
    }
    setEditOpen(true)
  }

  // Thẻ theo loại việc: chọn một công trình thì số đang mở là của công trình đó
  const openOf = (k) => (currentSite ? currentSite.open?.[k] || 0 : data?.counts?.[k]?.open ?? 0)
  const cards = [
    ...kinds.map((k) => ({
      key: k.key,
      label: `${k.label} đang mở`,
      value: openOf(k.key),
      tone: openOf(k.key) > 0 ? 'info' : 'neutral',
      icon: KIND_ICON[k.key],
      hint: currentSite ? 'tại công trình đang chọn' : `${data?.counts?.[k.key]?.year ?? 0} việc năm ${year}`,
    })),
    data?.warranty && {
      key: 'warranty', label: 'Bảo hành còn hiệu lực', value: data.warranty.active, icon: <SafetyOutlined />,
      tone: 'neutral', hint: `${data.warranty.total} công trình bảo hành`,
    },
    data?.revenue && {
      key: 'revenue', label: `Doanh thu SC ${year}`, value: money(data.revenue.total), tone: 'success',
      hint: `${data.revenue.count} phiếu · năm trước ${money(data.revenue.previous.total)}`,
    },
  ].filter(Boolean)

  const onCard = (key) => {
    if (key === 'revenue') return setParam('tab', 'revenue', 'open')
    if (key === 'warranty') return navigate(`/maintenance/warranty-projects?customer=${customerId}`)
    const next = new URLSearchParams(searchParams)
    if (key === kind) next.delete('kind')
    else next.set('kind', key)
    if (!['open', 'timeline'].includes(tab)) next.delete('tab')
    setSearchParams(next, { replace: true })
    return undefined
  }

  /** Tên chỉ ghi trên phiếu → công trình trong danh mục (gắn mọi phiếu ghi tên đó) */
  const promoteSite = (x) => Modal.confirm({
    title: `Tạo công trình «${x.name}»?`,
    content: `Thêm vào danh mục công trình của ${c?.name || 'khách hàng'} và gắn ${x.total} phiếu đang ghi tên này. Sau đó bổ sung địa chỉ, người liên hệ.`,
    okText: 'Tạo công trình',
    cancelText: 'Hủy',
    onOk: async () => {
      try {
        const res = await api.post(`/customers/${customerId}/promote-site/`, { name: x.name })
        forgetSiteOptions()
        message.success(`Đã tạo ${res.data.site?.code || 'công trình'} · gắn ${res.data.linked} phiếu`)
        await load()
        if (res.data.site?.id) setSiteModal({ siteId: res.data.site.id })
      } catch (err) {
        message.error(getApiErrorMessage(err, 'Chưa tạo được công trình'))
      }
    },
  })

  const pickSite = (key) => {
    const next = new URLSearchParams(searchParams)
    if (key) next.set('site', key)
    else next.delete('site')
    if (key) next.delete('tab')
    setSearchParams(next, { replace: true })
  }

  const yearOptions = Array.from({ length: 6 }, (_, i) => dayjs().year() - i).map((y) => ({ value: y, label: `Năm ${y}` }))
  const contacts = c?.contacts || []
  const primary = primaryContact(c)

  return (
    <div className="cus-detail">
      <DrilldownToolbar
        backLabel="Khách hàng"
        onBack={() => navigate('/customers')}
        breadcrumb={[
          { label: 'Khách hàng', onClick: () => navigate('/customers') },
          { label: c?.name || 'Khách hàng' },
        ]}
        title={c?.name || 'Khách hàng'}
        subtitle={c ? [c.code, KIND_LABEL[c.kind], c.status !== 'active' ? STATUS_LABEL[c.status] : null].filter(Boolean).join(' · ') : null}
        actions={(
          <Space size={8} wrap>
            {canEdit && c && (
              <Button size="small" icon={<EditOutlined />} onClick={openEdit}>Sửa</Button>
            )}
            <Tooltip title="Làm mới">
              <Button size="small" icon={<ReloadOutlined />} onClick={load} loading={loading} aria-label="Làm mới" />
            </Tooltip>
          </Space>
        )}
      />

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}

      {loading && !data ? (
        <div className="buildings-drilldown__empty"><Spin size="large" /></div>
      ) : !data ? null : (
        <div className="bact-body">
          {/* Thông tin liên hệ */}
          <div className="cus-detail-info">
            <div className="cus-detail-info__main">
              <GroupTag name={c.group_name} color={c.group_color} />
              {c.address && <div className="cus-detail-line"><EnvironmentOutlined /> {c.address}</div>}
              <div className="cus-detail-line cus-detail-chips">
                {c.phone && <a href={`tel:${c.phone}`}><PhoneOutlined /> {c.phone}</a>}
                {c.email && <a href={`mailto:${c.email}`}><MailOutlined /> {c.email}</a>}
                {c.tax_code && <span>MST {c.tax_code}</span>}
              </div>
            </div>
            <div className="cus-detail-info__contacts">
              {contacts.length === 0 ? <span className="cus-sub">Chưa có người liên hệ</span> : contacts.slice(0, 4).map((p) => (
                <div key={p.id || p.name} className="cus-detail-contact">
                  <b>{p.name}</b>{p === primary && contacts.length > 1 ? <Tag bordered={false} color="blue" style={{ marginLeft: 6 }}>Chính</Tag> : null}
                  {p.position ? <span className="cus-sub"> · {p.position}</span> : null}
                  {p.phone ? <div><a href={`tel:${p.phone}`}><PhoneOutlined /> {p.phone}</a></div> : null}
                </div>
              ))}
            </div>
          </div>

          <StatCards items={cards} activeKey={kind === 'all' ? null : kind} onItemClick={onCard} />

          <div className="bact-toolbar">
            <Segmented
              value={tab}
              onChange={(v) => setParam('tab', v, 'open')}
              options={[
                { value: 'open', label: `Đang mở ${openRows.length}` },
                { value: 'timeline', label: 'Dòng thời gian' },
                { value: 'sites', label: `Công trình ${sites.length}` },
                data.revenue && { value: 'revenue', label: 'Doanh thu' },
              ].filter(Boolean)}
            />
            {(tab === 'open' || tab === 'timeline') && (
              <Select
                value={kind}
                style={{ width: 170 }}
                onChange={(v) => setParam('kind', v, 'all')}
                options={[{ value: 'all', label: 'Mọi loại việc' }, ...kinds.map((k) => ({ value: k.key, label: k.label }))]}
              />
            )}
            {(tab === 'open' || tab === 'timeline') && sites.length > 1 && (
              <Select
                value={site || undefined}
                allowClear
                showSearch
                placeholder="Mọi công trình"
                style={{ width: isMobile ? '100%' : 240 }}
                onChange={(v) => pickSite(v || '')}
                options={sites.map((x) => ({ value: x.key, label: x.name, search: foldText(`${x.name} ${x.code}`) }))}
                filterOption={(input, option) => option.search.includes(foldText(input).trim())}
              />
            )}
            {tab === 'sites' && canEdit && (
              <Button icon={<PlusOutlined />} onClick={() => setSiteModal({ initial: { customer_id: Number(customerId) } })}>
                Thêm công trình
              </Button>
            )}
            {tab === 'sites' && sites.length > 8 && (
              <Input
                allowClear
                prefix={<SearchOutlined />}
                placeholder="Tìm công trình, địa chỉ…"
                style={{ width: isMobile ? '100%' : 260 }}
                value={siteSearch}
                onChange={(e) => setSiteSearch(e.target.value)}
              />
            )}
            {(tab === 'timeline' || tab === 'revenue') && (
              <Select
                value={year}
                style={{ width: 120 }}
                onChange={(v) => { setYear(v); setParam('year', String(v), String(dayjs().year())) }}
                options={yearOptions}
              />
            )}
            {(tab === 'open' || tab === 'timeline') && kind !== 'all' && LIST_PATH[kind] && (
              <Button type="link" onClick={() => navigate(LIST_PATH[kind](customerId))}>
                Mọi {labelOf[kind]?.toLowerCase()} của khách hàng →
              </Button>
            )}
          </div>

          {currentSite && (tab === 'open' || tab === 'timeline') && (
            <div className="cus-site-banner">
              <span>
                Công trình: <b>{currentSite.name}</b>
                {currentSite.address ? <span className="cus-sub"> · {currentSite.address}</span> : null}
              </span>
              <Button size="small" type="text" icon={<CloseOutlined />} onClick={() => pickSite('')}>Mọi công trình</Button>
            </div>
          )}

          {tab === 'open' && (openRows.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc đang mở" />
          ) : (
            <ul className="bact-list">
              {openRows.map((row) => (
                <WorkRow key={`${row.kind}:${row.id}`} row={row} showSite={showSite} kindLabel={labelOf[row.kind]} onGo={navigate} />
              ))}
            </ul>
          ))}

          {tab === 'timeline' && (months.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Năm ${year} chưa có việc nào`} />
          ) : months.map((m) => (
            <section key={m.key} className="bact-month">
              <div className="bact-month-title">{m.label} <span>{m.items.length}</span></div>
              <ul className="bact-list">
                {m.items.map((e, i) => (
                  <JobSpanRow key={`${e.kind}:${e.id}:${i}`} row={e} year={year} showSite={showSite} kindLabel={labelOf[e.kind]} onGo={navigate} />
                ))}
              </ul>
            </section>
          )))}

          {tab === 'sites' && (sites.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có công trình — bấm «Thêm công trình»" />
          ) : shownSites.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có công trình khớp từ khóa" />
          ) : (
            <ul className="bact-list">
              {shownSites.map((x) => {
                const open = openText(x.open, labelOf)
                const contact = [x.contact_name, x.contact_phone].filter(Boolean).join(' ')
                return (
                  <li key={x.key} className="cus-site-row">
                    <button type="button" className="bact-row" onClick={() => pickSite(x.key)}>
                      <span className="bact-row-body">
                        <span className="bact-row-title">
                          {x.name}
                          {x.status && x.status !== 'active' ? <Tag style={{ marginLeft: 6 }}>Ngừng</Tag> : null}
                        </span>
                        <span className="bact-row-sub">
                          {x.in_catalog
                            ? [x.code, x.type === 'building' ? (x.zone || SITE_TYPE_LABEL.building) : null, x.address]
                              .filter(Boolean).join(' · ') || SITE_TYPE_LABEL[x.type] || ''
                            : 'Chỉ ghi trên phiếu — chưa có trong danh mục công trình'}
                        </span>
                        {contact && <span className="bact-row-sub"><PhoneOutlined /> {contact}</span>}
                      </span>
                      <span className="bact-row-right">
                        <span className={open ? 'cus-site-open' : 'bact-row-date'}>{open ? `Đang mở: ${open}` : 'Không có việc mở'}</span>
                        <span className="bact-row-date">{x.total} việc</span>
                      </span>
                    </button>
                    {canEdit && (
                      <span className="cus-site-actions">
                        {x.in_catalog ? (
                          <Tooltip title="Sửa tên, địa chỉ, người liên hệ tại công trình">
                            <Button size="small" icon={<EditOutlined />} aria-label="Sửa công trình"
                              onClick={() => setSiteModal({ siteId: x.building_id })} />
                          </Tooltip>
                        ) : (
                          <Button size="small" icon={<PlusOutlined />} onClick={() => promoteSite(x)}>Tạo công trình</Button>
                        )}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          ))}

          {tab === 'revenue' && data.revenue && (
            <div className="cus-revenue">
              <div className="cus-revenue__total">
                <span>Năm {year}: <b>{money(data.revenue.total)}</b> · {data.revenue.count} phiếu</span>
                <span className="cus-sub">Năm {year - 1}: {money(data.revenue.previous.total)} · {data.revenue.previous.count} phiếu</span>
              </div>
              <table className="cus-revenue__table">
                <thead><tr><th>Tháng</th><th>Doanh thu</th></tr></thead>
                <tbody>
                  {data.revenue.by_month.map((v, i) => (
                    <tr key={i} className={v ? '' : 'is-zero'}><td>Tháng {i + 1}</td><td>{v ? money(v) : '—'}</td></tr>
                  ))}
                </tbody>
              </table>
              <Button type="link" onClick={() => navigate(`/repairs?customer=${customerId}`)}>Mọi phiếu sửa chữa của khách hàng →</Button>
              <div className="bact-note">Doanh thu theo ngày ghi nhận (ngày trả → dự kiến → cập nhật), cùng luật trang Doanh thu.</div>
            </div>
          )}
        </div>
      )}

      <SiteFormModal
        open={!!siteModal}
        siteId={siteModal?.siteId}
        initial={siteModal?.initial}
        lockCustomer={!siteModal?.siteId}
        onClose={() => setSiteModal(null)}
        onSaved={() => { setSiteModal(null); load() }}
      />

      <CustomerFormDrawer
        open={editOpen}
        customer={c}
        groups={groups}
        isMobile={isMobile}
        readOnly={!canEdit}
        onClose={() => setEditOpen(false)}
        onSaved={() => { setEditOpen(false); forgetCustomerOptions(); load() }}
        onSitesChanged={load}
      />
    </div>
  )
}
