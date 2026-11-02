import { useMemo, useState } from 'react'
import { Empty, Input, Segmented, Select, Skeleton, Tooltip } from 'antd'
import { SearchOutlined } from '@ant-design/icons'

/**
 * Ma trận Công trình × Hệ thống (GET /maintenance-overview/equipment-coverage/).
 * Ô số = tổng Số lượng thiết bị; "Thiếu" = hệ thống có HĐ bảo trì nhưng chưa khai báo thiết bị.
 * Bấm ô → mở danh sách thiết bị đã lọc theo công trình + hệ thống.
 */
const EquipmentCoverageMatrix = ({ data, loading, onOpenCell, initialView = 'all' }) => {
  const [view, setView] = useState(initialView)
  const [search, setSearch] = useState('')
  const [zone, setZone] = useState(null)

  const systems = useMemo(
    () =>
      (data?.systems || [])
        .filter((s) => s.qty > 0 || s.contracts > 0)
        .sort((a, b) => b.contracts - a.contracts || b.qty - a.qty || a.name.localeCompare(b.name, 'vi')),
    [data]
  )
  const zones = useMemo(() => {
    const map = new Map()
    ;(data?.rows || []).forEach((r) => {
      if (r.zone_id && !map.has(r.zone_id)) map.set(r.zone_id, { value: r.zone_id, label: r.zone_name })
    })
    return [...map.values()].sort((a, b) => (a.label || '').localeCompare(b.label || '', 'vi'))
  }, [data])

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (data?.rows || []).filter((r) => {
      if (view === 'missing' && !r.missing.length) return false
      if (zone && r.zone_id !== zone) return false
      if (q && !`${r.building_name} ${r.zone_name || ''}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [data, view, zone, search])

  if (loading && !data) return <Skeleton active paragraph={{ rows: 8 }} />

  const missingCount = (data?.rows || []).filter((r) => r.missing.length).length
  const template = `minmax(180px, 1.6fr) repeat(${systems.length}, minmax(64px, 1fr)) 72px`

  return (
    <div className="eq-cov">
      <div className="eq-cov-toolbar">
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'all', label: `Tất cả (${data?.rows?.length || 0})` },
            { value: 'missing', label: `Thiếu thiết bị (${missingCount})` },
          ]}
        />
        <Select
          allowClear
          placeholder="Khu vực"
          value={zone}
          onChange={(v) => setZone(v ?? null)}
          options={zones}
          style={{ width: 180 }}
        />
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Tìm công trình..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: 220 }}
        />
        <span className="eq-cov-legend">
          <span className="eq-cov-cell is-missing">Thiếu</span> có HĐ bảo trì, chưa khai báo thiết bị
          <span className="eq-cov-cell is-none">·</span> có hệ thống, không có HĐ
        </span>
      </div>

      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có công trình khớp bộ lọc" />
      ) : (
        <div className="eq-cov-scroll">
          <div className="eq-cov-grid" role="table" style={{ minWidth: 200 + systems.length * 72 }}>
            <div className="eq-cov-row is-head" role="row" style={{ gridTemplateColumns: template }}>
              <span role="columnheader" className="eq-cov-name">Công trình</span>
              {systems.map((s) => (
                <Tooltip key={s.id} title={`${s.name}: ${s.contracts} HĐ · ${s.qty.toLocaleString('vi-VN')} thiết bị`}>
                  <span role="columnheader" className="eq-cov-num">{s.name}</span>
                </Tooltip>
              ))}
              <span role="columnheader" className="eq-cov-num">Tổng</span>
            </div>
            {rows.map((r) => (
              <div key={r.building_id} className="eq-cov-row" role="row" style={{ gridTemplateColumns: template }}>
                <span role="cell" className="eq-cov-name">
                  <strong>{r.building_name}</strong>
                  <em>{r.zone_name}</em>
                </span>
                {systems.map((s) => {
                  const cell = r.cells[s.id]
                  if (!cell) return <span key={s.id} role="cell" className="eq-cov-num" />
                  if (!cell.qty) {
                    return (
                      <span key={s.id} role="cell" className="eq-cov-num">
                        <Tooltip title={cell.contract ? `${s.name}: có HĐ bảo trì nhưng chưa khai báo thiết bị` : `${s.name}: chưa có HĐ bảo trì`}>
                          <span className={`eq-cov-cell ${cell.contract ? 'is-missing' : 'is-none'}`}>
                            {cell.contract ? 'Thiếu' : '·'}
                          </span>
                        </Tooltip>
                      </span>
                    )
                  }
                  return (
                    <span key={s.id} role="cell" className="eq-cov-num">
                      <button
                        type="button"
                        className={`eq-cov-cell is-qty${cell.contract ? '' : ' is-no-contract'}`}
                        onClick={() => onOpenCell(r, s)}
                        title={`${cell.rows} dòng thiết bị${cell.contract ? '' : ' · chưa có HĐ bảo trì'}`}
                      >
                        {cell.qty.toLocaleString('vi-VN')}
                      </button>
                    </span>
                  )
                })}
                <span role="cell" className="eq-cov-num eq-cov-total">
                  {r.total_qty ? (
                    <button type="button" className="eq-cov-cell is-qty" onClick={() => onOpenCell(r, null)}>
                      {r.total_qty.toLocaleString('vi-VN')}
                    </button>
                  ) : (
                    '0'
                  )}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default EquipmentCoverageMatrix
