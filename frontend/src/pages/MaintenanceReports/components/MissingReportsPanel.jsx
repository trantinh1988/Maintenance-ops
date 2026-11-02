import { useMemo, useState } from 'react'
import { Button, Empty, Input, Select, Table, Tag } from 'antd'
import { SearchOutlined, UploadOutlined } from '@ant-design/icons'
import { formatDate } from '../../maintenanceOverview/overviewModel'

/**
 * Đợt đã xong nhưng chưa có biên bản (GET /maintenance-overview/reports-coverage/).
 * "Tải biên bản" mở form tải lên đã chọn sẵn công trình, hệ thống, đợt.
 */
const MissingReportsPanel = ({ rows = [], loading, canCreate, onUpload, initialBuildingId = null, isMobile }) => {
  const [search, setSearch] = useState('')
  const [zone, setZone] = useState(null)
  const [buildingId, setBuildingId] = useState(initialBuildingId)

  const zones = useMemo(() => {
    const map = new Map()
    rows.forEach((r) => r.zone_id && !map.has(r.zone_id) && map.set(r.zone_id, { value: r.zone_id, label: r.zone_name }))
    return [...map.values()].sort((a, b) => (a.label || '').localeCompare(b.label || '', 'vi'))
  }, [rows])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((r) => {
      if (zone && r.zone_id !== zone) return false
      if (buildingId && r.building_id !== buildingId) return false
      if (q && !`${r.building_name} ${r.system_type_name} ${r.leader_name || ''}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [rows, zone, buildingId, search])

  const buildingName = buildingId ? rows.find((r) => r.building_id === buildingId)?.building_name : null

  const columns = [
    {
      title: 'Công trình',
      key: 'building',
      render: (_, r) => (
        <div className="mnt-round-name">
          <strong>{r.building_name}</strong>
          <span>{[r.zone_name, r.category_name].filter(Boolean).join(' · ')}</span>
        </div>
      ),
    },
    { title: 'Hệ thống', dataIndex: 'system_type_name', key: 'system', width: 150 },
    { title: 'Đợt', dataIndex: 'dot', key: 'dot', width: 70, align: 'center' },
    {
      title: 'Khung đợt',
      key: 'window',
      width: 190,
      render: (_, r) => `${formatDate(r.dot_start)} – ${formatDate(r.dot_end)}`,
    },
    {
      title: 'Ngày xong',
      key: 'done',
      width: 150,
      sorter: (a, b) => (a.days_since_done || 0) - (b.days_since_done || 0),
      render: (_, r) => (
        <div className="mnt-round-name">
          <span className="is-main">{formatDate(r.done_date)}</span>
          <span>{r.days_since_done > 0 ? `${r.days_since_done} ngày trước` : 'Hôm nay'}</span>
        </div>
      ),
    },
    { title: 'Phụ trách', dataIndex: 'leader_name', key: 'leader', width: 160, render: (v) => v || '—' },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 130,
      fixed: 'right',
      render: (_, r) =>
        canCreate ? (
          <Button size="small" icon={<UploadOutlined />} onClick={() => onUpload(r)}>
            Tải biên bản
          </Button>
        ) : null,
    },
  ]

  return (
    <>
      <div className="mnt-missing-toolbar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="Tìm công trình, hệ thống, người phụ trách..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ width: isMobile ? '100%' : 300 }}
        />
        <Select
          allowClear
          placeholder="Khu vực"
          value={zone}
          onChange={(v) => setZone(v ?? null)}
          options={zones}
          style={{ width: isMobile ? '100%' : 180 }}
        />
        {buildingName && (
          <Tag closable onClose={() => setBuildingId(null)} color="processing">
            {buildingName}
          </Tag>
        )}
      </div>

      {isMobile ? (
        filtered.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có đợt nào thiếu biên bản" />
        ) : (
          <div className="mnt-round-cards">
            {filtered.slice(0, 100).map((r) => (
              <div key={r.key} className="mnt-round-card" style={{ '--tone': 'var(--app-warning)' }}>
                <div className="mnt-round-card-head">
                  <strong>{r.building_name}</strong>
                  <span>Đợt {r.dot}</span>
                </div>
                <div className="mnt-round-card-sub">
                  {r.system_type_name} · xong {formatDate(r.done_date)} · {r.leader_name || '—'}
                </div>
                {canCreate && (
                  <div className="mnt-round-card-actions">
                    <Button size="small" icon={<UploadOutlined />} onClick={() => onUpload(r)}>
                      Tải biên bản
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )
      ) : (
        <Table
          size="middle"
          rowKey="key"
          columns={columns}
          dataSource={filtered}
          loading={loading}
          scroll={{ x: 1000 }}
          pagination={{
            defaultPageSize: 20,
            showSizeChanger: true,
            pageSizeOptions: ['20', '50', '100'],
            showTotal: (total) => `${total} đợt · ${new Set(filtered.map((r) => r.building_id)).size} công trình`,
          }}
          locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Mọi đợt đã xong đều có biên bản" /> }}
        />
      )}
    </>
  )
}

export default MissingReportsPanel
