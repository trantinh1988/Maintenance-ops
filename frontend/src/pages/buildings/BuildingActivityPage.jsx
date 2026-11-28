import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Alert, Button, Empty, Segmented, Select, Space, Spin, Tag, Tooltip } from 'antd'
import {
  AlertOutlined,
  ApartmentOutlined,
  CalendarOutlined,
  DashboardOutlined,
  ProjectOutlined,
  ReloadOutlined,
  ToolOutlined,
} from '@ant-design/icons'
import dayjs from 'dayjs'
import api from '../../utils/api'
import { StatCards, StatusTag } from '../../components/ui'
import BuildingsPageShell from './components/BuildingsPageShell'
import DrilldownToolbar from './components/DrilldownToolbar'
import './buildings.css'
import './drilldown/drilldown.css'
import './buildingActivity.css'

const KIND_ICON = {
  incident: <AlertOutlined />,
  repair: <ToolOutlined />,
  maintenance: <CalendarOutlined />,
  construction: <ApartmentOutlined />,
  project: <ProjectOutlined />,
}

const fmt = (iso) => {
  if (!iso) return '—'
  const d = dayjs(iso)
  return iso.length > 10 ? d.format('DD/MM/YYYY HH:mm') : d.format('DD/MM/YYYY')
}

/** Một dòng việc (đang mở / sự kiện) — bấm mở đúng phiếu ở trang nguồn */
const WorkRow = ({ row, kindLabel, onGo, event }) => (
  <li>
    <button type="button" className="bact-row" onClick={() => onGo(row.path)}>
      <Tag bordered={false} icon={KIND_ICON[row.kind]} className="bact-type">{kindLabel}</Tag>
      <span className="bact-row-body">
        <span className="bact-row-title">{row.title}</span>
        {(row.sub || event) && (
          <span className="bact-row-sub">
            {[row.sub, event ? `Hiện: ${row.status_label}` : null].filter(Boolean).join(' · ')}
          </span>
        )}
      </span>
      <span className="bact-row-right">
        {/* Dòng thời gian: nhãn = SỰ KIỆN, trạng thái hiện tại của phiếu ở dòng phụ */}
        {event
          ? <StatusTag tone={row.event_tone || 'neutral'}>{event}</StatusTag>
          : <StatusTag status={row.status}>{row.status_label}</StatusTag>}
        <span className="bact-row-date">{fmt(event ? row.at : row.date)}</span>
      </span>
    </button>
  </li>
)

/**
 * Tổng hợp công trình — `/buildings/:buildingId/activity` (mở từ ô tìm Ctrl+K hoặc Dashboard công trình).
 * Mọi việc của công trình ở một chỗ: thẻ số đang mở theo loại, tab Đang mở (mọi thời điểm) và Dòng thời gian (theo năm).
 * Dữ liệu `GET /api/buildings/<id>/activity/?year=` — chỉ loại việc có quyền Xem, cùng phạm vi danh sách gốc.
 * Sửa chữa / Hạng mục nhỏ gom theo tên công trình nhập trên phiếu (khớp đúng tên).
 */
const BuildingActivityPage = () => {
  const { buildingId } = useParams()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const kind = searchParams.get('kind') || 'all'
  const tab = searchParams.get('tab') === 'timeline' ? 'timeline' : 'open'
  const [year, setYear] = useState(() => Number(searchParams.get('year')) || dayjs().year())
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.get(`/buildings/${buildingId}/activity/`, { params: { year } })
      setData(res.data)
    } catch (err) {
      setError(err?.response?.status === 404 ? 'Không tìm thấy công trình' : 'Không tải được việc của công trình')
    } finally {
      setLoading(false)
    }
  }, [buildingId, year])

  useEffect(() => {
    load()
  }, [load])

  const setParam = (key, value, fallback) => {
    const next = new URLSearchParams(searchParams)
    if (!value || value === fallback) next.delete(key)
    else next.set(key, value)
    setSearchParams(next, { replace: true })
  }

  const kinds = data?.kinds || []
  const labelOf = useMemo(() => Object.fromEntries(kinds.map((k) => [k.key, k.label])), [kinds])
  const b = data?.building

  const openRows = useMemo(() => {
    if (!data) return []
    const keys = kind === 'all' ? kinds.map((k) => k.key) : [kind]
    return keys.flatMap((k) => data.open?.[k] || [])
  }, [data, kinds, kind])

  const timeline = useMemo(
    () => (data?.timeline || []).filter((e) => kind === 'all' || e.kind === kind),
    [data, kind],
  )

  // Dòng thời gian gom theo tháng
  const months = useMemo(() => {
    const groups = []
    timeline.forEach((e) => {
      const key = String(e.day || '').slice(0, 7)
      let g = groups[groups.length - 1]
      if (!g || g.key !== key) {
        g = { key, label: dayjs(`${key}-01`).format('[Tháng] M/YYYY'), items: [] }
        groups.push(g)
      }
      g.items.push(e)
    })
    return groups
  }, [timeline])

  const cards = kinds.map((k) => ({
    key: k.key,
    label: `${k.label} đang mở`,
    value: data?.counts?.[k.key]?.open ?? 0,
    tone: (data?.counts?.[k.key]?.open || 0) > 0 ? 'info' : 'neutral',
    icon: KIND_ICON[k.key],
    hint: `${data?.counts?.[k.key]?.year ?? 0} việc năm ${year}`,
  }))

  const yearOptions = Array.from({ length: 6 }, (_, i) => dayjs().year() - i).map((y) => ({ value: y, label: `Năm ${y}` }))

  return (
    <BuildingsPageShell>
      <DrilldownToolbar
        backLabel="Quay lại"
        onBack={() => navigate(-1)}
        breadcrumb={[
          { label: 'Công trình bảo trì', onClick: () => navigate('/buildings/list') },
          { label: b?.name || 'Công trình' },
        ]}
        title={b?.name || 'Tổng hợp công trình'}
        subtitle={b ? [b.code, b.address, b.status !== 'active' ? 'Ngừng' : null].filter(Boolean).join(' · ') : null}
        actions={(
          <Space size={8} wrap>
            <Button size="small" icon={<DashboardOutlined />} onClick={() => navigate(`/buildings/${buildingId}/dashboard`)}>
              Dashboard bảo trì
            </Button>
            <Tooltip title="Làm mới">
              <Button size="small" icon={<ReloadOutlined />} onClick={load} loading={loading} aria-label="Làm mới" />
            </Tooltip>
          </Space>
        )}
      />

      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} />}

      {loading && !data ? (
        <div className="buildings-drilldown__empty"><Spin size="large" /></div>
      ) : !data ? null : kinds.length === 0 ? (
        <Empty description="Bạn chưa có quyền xem loại việc nào của công trình" />
      ) : (
        <div className="bact-body">
          <StatCards
            items={cards}
            activeKey={kind === 'all' ? null : kind}
            onItemClick={(key) => setParam('kind', key === kind ? null : key, 'all')}
          />

          <div className="bact-toolbar">
            <Segmented
              value={tab}
              onChange={(v) => setParam('tab', v, 'open')}
              options={[
                { value: 'open', label: `Đang mở ${openRows.length}` },
                { value: 'timeline', label: 'Dòng thời gian' },
              ]}
            />
            <Select
              size="middle"
              value={kind}
              style={{ width: 170 }}
              onChange={(v) => setParam('kind', v, 'all')}
              options={[{ value: 'all', label: 'Mọi loại việc' }, ...kinds.map((k) => ({ value: k.key, label: k.label }))]}
            />
            {tab === 'timeline' && (
              <Select
                value={year}
                style={{ width: 120 }}
                onChange={(v) => { setYear(v); setParam('year', String(v), String(dayjs().year())) }}
                options={yearOptions}
              />
            )}
          </div>

          {tab === 'open' ? (
            openRows.length === 0 ? (
              <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có việc đang mở" />
            ) : (
              <ul className="bact-list">
                {openRows.map((row) => (
                  <WorkRow key={`${row.kind}:${row.id}`} row={row} kindLabel={labelOf[row.kind]} onGo={navigate} />
                ))}
              </ul>
            )
          ) : months.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={`Năm ${year} chưa có việc nào`} />
          ) : (
            months.map((m) => (
              <section key={m.key} className="bact-month">
                <div className="bact-month-title">{m.label} <span>{m.items.length}</span></div>
                <ul className="bact-list">
                  {m.items.map((e, i) => (
                    <WorkRow
                      key={`${e.kind}:${e.id}:${e.event}:${i}`}
                      row={e}
                      event={e.event}
                      kindLabel={labelOf[e.kind]}
                      onGo={navigate}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
          <div className="bact-note">
            Sửa chữa và Hạng mục nhỏ được gom theo tên công trình ghi trên phiếu (khớp đúng tên). Phiếu ghi tên khác sẽ không hiện ở đây.
          </div>
        </div>
      )}
    </BuildingsPageShell>
  )
}

export default BuildingActivityPage
