import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Card, Input, InputNumber, Segmented, Select, Table, message } from 'antd'
import { PlusOutlined } from '@ant-design/icons'
import api, { getApiErrorMessage } from '../../../utils/api'
import { HintIcon, PageToolbar, ReloadButton } from '../../../components/ui'
import { MODE_LABEL, MODE_OPTIONS, fmtNum } from './travelModel'
import SiteKmModal from './SiteKmModal'

const fold = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').toLowerCase()

function SiteEditor({ site, canEdit, onSaved }) {
  const [mode, setMode] = useState(site.mode || 'city')
  const [km, setKm] = useState(site.km_from_company)
  const [saving, setSaving] = useState(false)
  useEffect(() => { setMode(site.mode || 'city'); setKm(site.km_from_company) }, [site.mode, site.km_from_company])

  if (!canEdit) {
    return (
      <span>
        {site.mode ? MODE_LABEL[site.mode] : 'Chưa đặt'}
        {site.mode !== 'province' && ` · ${site.km_from_company == null ? '—' : `${fmtNum(site.km_from_company)} km`}`}
      </span>
    )
  }

  const save = async (nextMode, nextKm) => {
    if (nextMode === (site.mode || 'city') && nextKm === site.km_from_company && site.mode) return
    setSaving(true)
    try {
      await api.put(`/travel-allowance/sites/${site.id}/`, { mode: nextMode, km_from_company: nextKm })
      onSaved(site.id, { mode: nextMode, km_from_company: nextKm })
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <span className="ta-inline">
      <Select
        size="small"
        value={mode}
        style={{ width: 190 }}
        options={MODE_OPTIONS.map((m) => ({ value: m.value, label: m.label }))}
        onChange={(v) => { setMode(v); save(v, km) }}
      />
      <InputNumber
        size="small"
        min={0}
        max={2000}
        value={km}
        placeholder={mode === 'province' ? 'Không tính' : 'Km'}
        disabled={mode === 'province'}
        onChange={(v) => setKm(v)}
        onPressEnter={() => save(mode, km)}
        onBlur={() => save(mode, km)}
        addonAfter="km"
        style={{ width: 130 }}
      />
      {saving && <span className="ta-muted">Đang lưu…</span>}
    </span>
  )
}

export default function KmTab({ canEdit }) {
  const [sites, setSites] = useState([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [adding, setAdding] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/travel-allowance/sites/')
      setSites(res.data.sites || [])
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không tải được bảng km'))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const onSaved = (id, patch) => setSites((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)))

  const missingCount = sites.filter((s) => s.mode !== 'province' && s.km_from_company == null).length
  const shown = useMemo(() => {
    const q = fold(search)
    return sites.filter((s) => {
      if (filter === 'missing' && (s.mode === 'province' || s.km_from_company != null)) return false
      if (filter === 'set' && s.km_from_company == null && s.mode !== 'province') return false
      return !q || fold(`${s.name} ${s.zone_name || ''} ${s.address}`).includes(q)
    })
  }, [sites, search, filter])

  return (
    <div className="ta-tab">
      <Card
        size="small"
        title={<span>Km từ công ty tới công trình <HintIcon text="Một chiều. Mỗi công trình đi trong ngày tính km × 2 (sáng A 5 km + chiều B 7 km = 5 × 2 + 7 × 2). Công tác tỉnh không tính km. Công trình trên lịch chưa có trong danh sách: bấm «Thêm công trình» (ghi đúng tên trên lịch)." /></span>}
      >
        <PageToolbar
          left={(
            <>
              <Input.Search allowClear placeholder="Tìm công trình, khu vực" value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: 260 }} />
              <Segmented
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `Tất cả · ${sites.length}` },
                  { value: 'missing', label: `Chưa có km · ${missingCount}` },
                  { value: 'set', label: 'Đã có km' },
                ]}
              />
            </>
          )}
          right={(
            <>
              {canEdit && <Button icon={<PlusOutlined />} onClick={() => setAdding({ name: search })}>Thêm công trình</Button>}
              <ReloadButton onClick={load} loading={loading} />
            </>
          )}
        />
        <Table
          size="small"
          rowKey="id"
          loading={loading}
          dataSource={shown}
          pagination={{ pageSize: 50, showSizeChanger: false }}
          scroll={{ x: 'max-content' }}
          columns={[
            {
              title: 'Công trình', dataIndex: 'name',
              render: (v, s) => <div><b>{v}</b><div className="ta-muted">{[s.zone_name, s.address].filter(Boolean).join(' · ')}</div></div>,
            },
            {
              title: 'Cách đi · km từ công ty', width: 380,
              render: (_, s) => <SiteEditor key={s.id} site={s} canEdit={canEdit} onSaved={onSaved} />,
            },
          ]}
        />
      </Card>

      <SiteKmModal target={adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); load() }} />
    </div>
  )
}
