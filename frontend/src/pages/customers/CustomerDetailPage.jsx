import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, Empty, Segmented, Select, Space, Spin, Tag, Tooltip } from 'antd'
import {
  AlertOutlined,
  ApartmentOutlined,
  BuildOutlined,
  CalendarOutlined,
  EditOutlined,
  MailOutlined,
  PhoneOutlined,
  ProjectOutlined,
  ReloadOutlined,
  SafetyOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useModulePermission } from '../../hooks/useModulePermission'
import { StatCards, StatusTag } from '../../components/ui'
import { forgetCustomerOptions } from '../../components/customers/customerOptions'
import DrilldownToolbar from '../buildings/components/DrilldownToolbar'
import { customerApi } from './customerApi'
import { KIND_LABEL, STATUS_LABEL, primaryContact } from './customerModel'
import CustomerFormDrawer from './components/CustomerFormDrawer'
import GroupTag from './components/GroupTag'
import '../buildings/buildings.css'
import '../buildings/drilldown/drilldown.css'
import '../buildings/buildingActivity.css'
import './customers.css'

const KIND_ICON = {
  incident: <AlertOutlined />,
  repair: <ToolOutlined />,
  maintenance: <CalendarOutlined />,
  construction: <ApartmentOutlined />,
  project: <ProjectOutlined />,
}

/** «Xem tất cả» → trang nguồn đã lọc theo khách hàng (GĐ4a: ?customer=) */
const LIST_PATH = {
  incident: (id) => `/incidents?customer=${id}&view=list`,
  repair: (id) => `/repairs?customer=${id}`,
  maintenance: (id) => `/assignments/add?customer=${id}&view=list`,
  construction: (id) => `/assignments/construction?customer=${id}`,
  project: (id) => `/projects?customer=${id}`,
}

const fmt = (iso) => {
  if (!iso) return '—'
  const d = dayjs(iso)
  return iso.length > 10 ? d.format('DD/MM/YYYY HH:mm') : d.format('DD/MM/YYYY')
}
const money = (v) => `${Math.round(v || 0).toLocaleString('vi-VN')} đ`

/** Một dòng việc — dòng phụ có tên công trình (khách hàng có nhiều công trình) */
const WorkRow = ({ row, kindLabel, onGo, event }) => (
  <li>
    <button type="button" className="bact-row" onClick={() => onGo(row.path)}>
      <Tag bordered={false} icon={KIND_ICON[row.kind]} className="bact-type">{kindLabel}</Tag>
      <span className="bact-row-body">
        <span className="bact-row-title">{row.title}</span>
        <span className="bact-row-sub">
          {[row.site, row.sub, event ? `Hiện: ${row.status_label}` : null].filter(Boolean).join(' · ')}
        </span>
      </span>
      <span className="bact-row-right">
        {/* Dòng thời gian: nhãn = SỰ KIỆN (Bắt đầu / Kết thúc…), trạng thái hiện tại của phiếu ở dòng phụ */}
        {event
          ? <StatusTag tone={row.event_tone || 'neutral'}>{event}</StatusTag>
          : <StatusTag status={row.status}>{row.status_label}</StatusTag>}
        <span className="bact-row-date">{fmt(event ? row.at : row.date)}</span>
      </span>
    </button>
  </li>
)

/**
 * Trang chi tiết khách hàng — `/customers/:customerId` (GĐ4b). Dữ liệu `GET /customers/<id>/activity/?year=`
 * (services/customer_activity.py): công trình, việc đang mở, dòng thời gian theo năm, bảo hành, doanh thu.
 * ?tab=open|timeline|sites|revenue · ?kind= lọc loại việc · ?year=.
 */
export default function CustomerDetailPage() {
  const { customerId } = useParams()
  const navigate = useNavigate()
  const isMobile = useIsMobile()
  const { canEdit } = useModulePermission('customers')
  const [searchParams, setSearchParams] = useSearchParams()
  const kind = searchParams.get('kind') || 'all'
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

  const openRows = useMemo(() => {
    if (!data) return []
    const keys = kind === 'all' ? kinds.map((k) => k.key) : [kind]
    return keys.flatMap((k) => data.open?.[k] || [])
  }, [data, kinds, kind])

  const months = useMemo(() => {
    const groupsOut = []
    ;(data?.timeline || []).filter((e) => kind === 'all' || e.kind === kind).forEach((e) => {
      const key = String(e.day || '').slice(0, 7)
      let g = groupsOut[groupsOut.length - 1]
      if (!g || g.key !== key) {
        g = { key, label: dayjs(`${key}-01`).format('[Tháng] M/YYYY'), items: [] }
        groupsOut.push(g)
      }
      g.items.push(e)
    })
    return groupsOut
  }, [data, kind])

  const openEdit = async () => {
    try {
      setGroups(await customerApi.groups())
    } catch {
      setGroups([])
    }
    setEditOpen(true)
  }

  const cards = [
    {
      key: 'sites', label: 'Công trình', value: data?.buildings?.length ?? 0, icon: <BuildOutlined />,
      tone: 'neutral', hint: 'Bảo trì + sự cố theo công trình',
    },
    ...kinds.map((k) => ({
      key: k.key,
      label: `${k.label} đang mở`,
      value: data?.counts?.[k.key]?.open ?? 0,
      tone: (data?.counts?.[k.key]?.open || 0) > 0 ? 'info' : 'neutral',
      icon: KIND_ICON[k.key],
      hint: `${data?.counts?.[k.key]?.year ?? 0} việc năm ${year}`,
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
    if (key === 'sites') return setParam('tab', 'sites', 'open')
    if (key === 'revenue') return setParam('tab', 'revenue', 'open')
    if (key === 'warranty') return navigate(`/maintenance/warranty-projects?customer=${customerId}`)
    const next = new URLSearchParams(searchParams)
    if (key === kind) next.delete('kind')
    else next.set('kind', key)
    next.delete('tab')
    setSearchParams(next, { replace: true })
    return undefined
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
              {c.address && <div className="cus-detail-line">{c.address}</div>}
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
                { value: 'sites', label: `Công trình ${data.buildings.length}` },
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

          {tab === 'open' && (openRows.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc đang mở" />
          ) : (
            <ul className="bact-list">
              {openRows.map((row) => (
                <WorkRow key={`${row.kind}:${row.id}`} row={row} kindLabel={labelOf[row.kind]} onGo={navigate} />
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
                  <WorkRow key={`${e.kind}:${e.id}:${e.event}:${i}`} row={e} event={e.event} kindLabel={labelOf[e.kind]} onGo={navigate} />
                ))}
              </ul>
            </section>
          )))}

          {tab === 'sites' && (data.buildings.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa gắn công trình bảo trì nào — gắn ở nút Sửa → Công trình & việc" />
          ) : (
            <ul className="bact-list">
              {data.buildings.map((b) => (
                <li key={b.id}>
                  <button type="button" className="bact-row" onClick={() => navigate(`/buildings/${b.id}/activity`)}>
                    <Tag bordered={false} icon={<BuildOutlined />} className="bact-type">Công trình</Tag>
                    <span className="bact-row-body">
                      <span className="bact-row-title">{b.name}</span>
                      <span className="bact-row-sub">{[b.code, b.zone].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="bact-row-right">
                      {b.status !== 'active' && <Tag>Ngừng</Tag>}
                      <span className="bact-row-date">Mọi việc →</span>
                    </span>
                  </button>
                </li>
              ))}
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
