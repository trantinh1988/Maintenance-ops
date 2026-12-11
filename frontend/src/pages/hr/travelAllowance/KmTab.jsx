import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button, Card, Form, Input, InputNumber, Modal, Popconfirm, Segmented, Select, Table, message } from 'antd'
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import api, { getApiErrorMessage } from '../../../utils/api'
import { HintIcon, PageToolbar, ReloadButton } from '../../../components/ui'
import { MODE_LABEL, MODE_OPTIONS, fmtNum } from './travelModel'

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

function PairModal({ open, sites, onClose, onSaved, preset }) {
  const [form] = Form.useForm()
  const [saving, setSaving] = useState(false)
  useEffect(() => { if (open) form.setFieldsValue(preset || { site_a_id: undefined, site_b_id: undefined, km: undefined }) }, [open, preset, form])
  const options = useMemo(() => sites.map((s) => ({ value: s.id, label: s.name, search: fold(s.name) })), [sites])
  const save = async () => {
    const values = await form.validateFields()
    setSaving(true)
    try {
      await api.post('/travel-allowance/distances/', values)
      message.success('Đã lưu km chặng')
      onSaved()
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không lưu được'))
    } finally {
      setSaving(false)
    }
  }
  const select = (
    <Select showSearch options={options} filterOption={(input, opt) => opt.search.includes(fold(input))} placeholder="Chọn công trình" />
  )
  return (
    <Modal open={open} title="Km giữa hai công trình" onCancel={onClose} onOk={save} okText="Lưu" confirmLoading={saving}>
      <Form form={form} layout="vertical">
        <Form.Item name="site_a_id" label="Công trình A" rules={[{ required: true, message: 'Chọn công trình' }]}>{select}</Form.Item>
        <Form.Item name="site_b_id" label="Công trình B" rules={[{ required: true, message: 'Chọn công trình' }]}>{select}</Form.Item>
        <Form.Item name="km" label="Km" tooltip="Một chiều, đi từ A sang B" rules={[{ required: true, message: 'Nhập km' }]}>
          <InputNumber min={0.1} max={2000} addonAfter="km" style={{ width: 180 }} />
        </Form.Item>
      </Form>
    </Modal>
  )
}

export default function KmTab({ canEdit }) {
  const [sites, setSites] = useState([])
  const [distances, setDistances] = useState([])
  const [loading, setLoading] = useState(false)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const [pairOpen, setPairOpen] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await api.get('/travel-allowance/sites/')
      setSites(res.data.sites || [])
      setDistances(res.data.distances || [])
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

  const deletePair = async (id) => {
    try {
      await api.delete(`/travel-allowance/distances/${id}/`)
      setDistances((prev) => prev.filter((d) => d.id !== id))
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Không xóa được'))
    }
  }

  return (
    <div className="ta-tab">
      <Card
        size="small"
        title={<span>Km từ công ty tới công trình <HintIcon text="Một chiều. Phiếu tự nhân 2 khi đi về trong ngày. Công tác tỉnh không tính km." /></span>}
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
          right={<ReloadButton onClick={load} loading={loading} />}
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

      <Card
        size="small"
        title={<span>Km giữa hai công trình <HintIcon text="Dùng khi một ngày đi nhiều nơi: Cty → A → B → Cty. Nhập một lần, phiếu các tuần sau tự dùng lại." /></span>}
        extra={canEdit && <Button icon={<PlusOutlined />} onClick={() => setPairOpen(true)}>Thêm km cho một cặp công trình</Button>}
      >
        <Table
          size="small"
          rowKey="id"
          dataSource={distances}
          pagination={{ pageSize: 30, showSizeChanger: false }}
          columns={[
            { title: 'Công trình A', dataIndex: 'site_a_name' },
            { title: 'Công trình B', dataIndex: 'site_b_name' },
            { title: 'Km', dataIndex: 'km', align: 'right', width: 100, render: (v) => `${fmtNum(v)} km` },
            canEdit && {
              title: '', width: 60,
              render: (_, d) => (
                <Popconfirm title="Xóa km chặng này?" onConfirm={() => deletePair(d.id)} okText="Xóa" cancelText="Hủy">
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Xóa" />
                </Popconfirm>
              ),
            },
          ].filter(Boolean)}
        />
      </Card>

      <PairModal open={pairOpen} sites={sites} onClose={() => setPairOpen(false)} onSaved={() => { setPairOpen(false); load() }} />
    </div>
  )
}
