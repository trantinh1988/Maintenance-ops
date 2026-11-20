import { useMemo, useState } from 'react'
import { Alert, Button, Collapse, Input, InputNumber, Segmented, Select, Table, message } from 'antd'
import { DeleteOutlined, FilePdfOutlined, PlusOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft } from '../../utils/toolDraft'
import { openToolReport } from './exportToolReport'
import { useSaveToolDraft } from './useToolDraft'
import {
  BANDS,
  TARIFFS,
  TARIFF_SOURCE,
  TIERS,
  USAGE_WINDOWS,
  calcElectricity,
  formatNumber,
  formatVnd,
  tariffOf,
} from './electricityMath'

// Công suất điển hình; thiết bị có máy nén / bộ ổn nhiệt lấy số giờ chạy thực tế.
const PRESETS = [
  { key: 'led', name: 'Đèn LED', watts: 20, hours: 8 },
  { key: 'fan', name: 'Quạt đứng', watts: 50, hours: 8 },
  { key: 'tv', name: 'Tivi', watts: 100, hours: 5, window: 'evening' },
  { key: 'fridge', name: 'Tủ lạnh (máy nén chạy ~10 giờ/ngày)', watts: 120, hours: 10 },
  { key: 'ac9', name: 'Điều hòa 1 HP (9.000 BTU)', watts: 800, hours: 8, window: 'night' },
  { key: 'ac12', name: 'Điều hòa 1,5 HP (12.000 BTU)', watts: 1200, hours: 8, window: 'office' },
  { key: 'ac18', name: 'Điều hòa 2 HP (18.000 BTU)', watts: 1700, hours: 8, window: 'office' },
  { key: 'heater', name: 'Bình nóng lạnh', watts: 2500, hours: 0.5, window: 'evening' },
  { key: 'washer', name: 'Máy giặt', watts: 500, hours: 1 },
  { key: 'rice', name: 'Nồi cơm điện', watts: 700, hours: 1, window: 'evening' },
  { key: 'kettle', name: 'Ấm siêu tốc', watts: 1800, hours: 0.2 },
  { key: 'pc', name: 'Máy tính để bàn', watts: 200, hours: 9, window: 'office' },
  { key: 'laptop', name: 'Laptop', watts: 60, hours: 9, window: 'office' },
  { key: 'pump', name: 'Máy bơm nước', watts: 750, hours: 1 },
  { key: 'camera', name: 'Camera IP', watts: 6, hours: 24 },
  { key: 'nvr', name: 'Đầu ghi hình', watts: 30, hours: 24 },
  { key: 'poe', name: 'Switch PoE', watts: 100, hours: 24 },
  { key: 'server', name: 'Máy chủ / tủ rack', watts: 400, hours: 24 },
]

const VAT_OPTIONS = [8, 10]

function num(value) {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function emptyRow(id) {
  return { id, name: '', qty: 1, watts: null, hours: null, days: 30, window: 'spread' }
}

function readInitial() {
  const raw = readToolDraft(useAuthStore.getState().user?.id, 'electricity')
  const base = {
    source: 'devices',
    devices: [emptyRow(1)],
    kwh: null,
    kwhBands: { normal: null, peak: null, low: null },
    tariff: 'domestic',
    households: 1,
    customPrice: null,
    vat: 8,
  }
  if (!raw || typeof raw !== 'object') return base
  const devices = Array.isArray(raw.devices) && raw.devices.length
    ? raw.devices.slice(0, 60).map((row, index) => ({
      id: Number(row?.id) > 0 ? Number(row.id) : index + 1,
      name: String(row?.name || ''),
      qty: num(row?.qty),
      watts: num(row?.watts),
      hours: num(row?.hours),
      days: num(row?.days),
      window: USAGE_WINDOWS[row?.window] ? row.window : 'spread',
    }))
    : base.devices
  return {
    source: raw.source === 'meter' ? 'meter' : 'devices',
    devices,
    kwh: num(raw.kwh),
    kwhBands: {
      normal: num(raw.kwhBands?.normal),
      peak: num(raw.kwhBands?.peak),
      low: num(raw.kwhBands?.low),
    },
    tariff: TARIFFS.some((item) => item.key === raw.tariff) ? raw.tariff : 'domestic',
    households: num(raw.households) ?? 1,
    customPrice: num(raw.customPrice),
    vat: num(raw.vat) ?? 8,
  }
}

const TARIFF_OPTIONS = [...new Set(TARIFFS.map((item) => item.group))].map((group) => ({
  label: group,
  options: TARIFFS.filter((item) => item.group === group).map((item) => ({ value: item.key, label: item.label })),
}))

function priceText(tariff) {
  if (tariff.type === 'tier') return TIERS.map(([, price], i) => `B${i + 1} ${formatNumber(price, 0)}`).join(' · ')
  if (tariff.type === 'tou') {
    return `Bình thường ${formatNumber(tariff.prices.normal, 0)} · Cao điểm ${formatNumber(tariff.prices.peak, 0)} · Thấp điểm ${formatNumber(tariff.prices.low, 0)}`
  }
  if (tariff.type === 'flat') return `${formatNumber(tariff.price, 0)} đ/kWh`
  return ''
}

export default function ElectricityTool() {
  const preparedBy = useAuthStore((state) => state.user?.full_name || state.user?.username || '')
  const [form, setForm] = useState(readInitial)
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }))
  useSaveToolDraft('electricity', form)

  const tariff = tariffOf(form.tariff)
  const isTou = tariff.type === 'tou'
  const result = useMemo(() => calcElectricity(form), [form])
  const ok = result.ok
  const pristine = form.source === 'devices'
    ? form.devices.every((row) => row.watts == null && row.hours == null)
    : (isTou ? Object.values(form.kwhBands).every((v) => v == null) : form.kwh == null)

  const updateRow = (id, patch) => set({ devices: form.devices.map((row) => (row.id === id ? { ...row, ...patch } : row)) })
  const nextId = form.devices.reduce((max, row) => Math.max(max, row.id), 0) + 1
  const addPreset = (key) => {
    const preset = PRESETS.find((item) => item.key === key)
    if (!preset) return
    const row = { ...emptyRow(nextId), name: preset.name, watts: preset.watts, hours: preset.hours, window: preset.window || 'spread' }
    const blankOnly = form.devices.length === 1 && !form.devices[0].watts && !form.devices[0].name
    set({ devices: blankOnly ? [row] : [...form.devices, row] })
  }

  const tariffLine = `${tariff.label}${tariff.type === 'tier' && result.households > 1 ? ` · ${result.households} hộ dùng chung` : ''}`

  const exportPdf = () => {
    if (!ok) return
    const sections = [
      {
        type: 'pairs',
        heading: 'Tóm tắt',
        rows: [
          { label: 'Biểu giá', value: tariffLine },
          { label: 'Điện năng / tháng', value: `${formatNumber(result.monthKwh)} kWh` },
          { label: 'Tiền điện chưa thuế', value: formatVnd(result.beforeVat) },
          { label: `Thuế GTGT ${result.vatRate}%`, value: formatVnd(result.vat) },
          { label: 'Tổng tiền / tháng', value: formatVnd(result.total) },
          { label: 'Ước tính / năm', value: formatVnd(result.yearTotal) },
        ],
      },
      {
        type: 'table',
        heading: 'Chi tiết tiền điện',
        columns: [
          { key: 'label', label: 'Mục' },
          { key: 'kwh', label: 'Điện năng (kWh)' },
          { key: 'price', label: 'Đơn giá (đ/kWh)' },
          { key: 'amount', label: 'Thành tiền' },
        ],
        rows: result.lines.map((line) => ({
          label: line.range ? `${line.label} (${line.range})` : line.label,
          kwh: formatNumber(line.kwh),
          price: formatNumber(line.price, 0),
          amount: formatVnd(line.amount),
        })),
      },
    ]
    if (result.devices.length) {
      sections.push({
        type: 'table',
        heading: 'Theo thiết bị',
        columns: [
          { key: 'name', label: 'Thiết bị' },
          { key: 'day', label: 'kWh / ngày' },
          { key: 'month', label: 'kWh / tháng' },
          { key: 'pct', label: 'Tỉ trọng' },
          { key: 'cost', label: 'Tiền ước tính / tháng' },
        ],
        rows: result.devices.map((row) => ({
          name: row.name || 'Thiết bị',
          day: formatNumber(row.perDay),
          month: formatNumber(row.perMonth),
          pct: `${formatNumber(row.percent, 1)} %`,
          cost: formatVnd(row.cost),
        })),
      })
    }
    sections.push({
      type: 'note',
      text: `Biểu giá bán lẻ điện ${TARIFF_SOURCE}. Tiền theo thiết bị chia theo giá bình quân của cả hóa đơn. Kết quả là ước tính, hóa đơn thực tế theo chỉ số công tơ.`,
    })
    const printed = openToolReport({ title: 'Báo cáo tính điện năng và tiền điện', preparedBy, sections })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  const lineColumns = [
    {
      title: 'Mục',
      dataIndex: 'label',
      render: (label, line) => (
        <span>{label}{line.range && <span className="tool-help"> · {line.range}</span>}</span>
      ),
    },
    { title: 'kWh', dataIndex: 'kwh', align: 'right', render: (v) => formatNumber(v) },
    { title: 'Đơn giá', dataIndex: 'price', align: 'right', render: (v) => formatNumber(v, 0) },
    { title: 'Thành tiền', dataIndex: 'amount', align: 'right', render: (v) => formatVnd(v) },
  ]

  const deviceColumns = [
    { title: 'Thiết bị', dataIndex: 'name', render: (v) => v || 'Thiết bị' },
    { title: 'kWh / ngày', dataIndex: 'perDay', align: 'right', render: (v) => formatNumber(v) },
    { title: 'kWh / tháng', dataIndex: 'perMonth', align: 'right', render: (v) => formatNumber(v) },
    { title: 'Tỉ trọng', dataIndex: 'percent', align: 'right', render: (v) => `${formatNumber(v, 1)} %` },
    { title: 'Tiền / tháng', dataIndex: 'cost', align: 'right', render: (v) => formatVnd(v) },
  ]

  return (
    <div className="tool-layout ups-layout">
      <div className="tool-form">
        <label className="tool-field">
          <span>Biểu giá điện</span>
          <Select value={form.tariff} options={TARIFF_OPTIONS} onChange={(value) => set({ tariff: value })} />
          <p className="tool-help">{priceText(tariff)}{tariff.type !== 'custom' ? ` đ/kWh chưa VAT — ${TARIFF_SOURCE}.` : ''}</p>
        </label>

        {tariff.type === 'tier' && (
          <label className="tool-field">
            <span>Số hộ dùng chung công tơ</span>
            <InputNumber min={1} max={50} precision={0} value={form.households} onChange={(v) => set({ households: v })} />
            <p className="tool-help">Định mức mỗi bậc nhân với số hộ. Sinh viên, người thuê nhà: cứ 4 người tính là 1 hộ.</p>
          </label>
        )}
        {tariff.type === 'custom' && (
          <label className="tool-field">
            <span>Đơn giá điện (chưa VAT)</span>
            <InputNumber min={0} precision={0} value={form.customPrice} addonAfter="đ/kWh" onChange={(v) => set({ customPrice: v })} />
          </label>
        )}

        <label className="tool-field">
          <span>Thuế GTGT</span>
          <Segmented
            block
            value={form.vat}
            onChange={(vat) => set({ vat })}
            options={VAT_OPTIONS.map((v) => ({ value: v, label: `${v}%` }))}
          />
          <p className="tool-help">8% là mức giảm theo Nghị quyết 204/2025/QH15 (tới 31/12/2026). Từ 2027 dùng 10% nếu không có quy định mới.</p>
        </label>

        <Segmented
          block
          value={form.source}
          onChange={(source) => set({ source })}
          options={[
            { value: 'devices', label: 'Tính theo thiết bị' },
            { value: 'meter', label: 'Nhập số kWh' },
          ]}
        />

        {form.source === 'meter' ? (
          isTou ? (
            <div className="tool-step">
              <p className="tool-hint">Nhập số kWh từng khung giờ trên hóa đơn / công tơ 3 giá.</p>
              {['normal', 'peak', 'low'].map((band) => (
                <label className="tool-field" key={band}>
                  <span>{BANDS[band]}</span>
                  <InputNumber
                    min={0}
                    value={form.kwhBands[band]}
                    addonAfter="kWh"
                    onChange={(v) => set({ kwhBands: { ...form.kwhBands, [band]: v } })}
                  />
                </label>
              ))}
            </div>
          ) : (
            <label className="tool-field">
              <span>Điện năng tiêu thụ trong tháng</span>
              <InputNumber min={0} value={form.kwh} addonAfter="kWh" placeholder="Ví dụ: 350" onChange={(v) => set({ kwh: v })} />
            </label>
          )
        ) : (
          <div className="tool-step">
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="+ Thêm nhanh thiết bị thông dụng"
              value={null}
              options={PRESETS.map((item) => ({ value: item.key, label: `${item.name} — ${formatNumber(item.watts)} W` }))}
              onChange={addPreset}
            />
            <div className="load-list">
              {form.devices.map((row) => (
                <div className="load-card" key={row.id}>
                  <div className="load-card-top">
                    <Input value={row.name} placeholder="Tên thiết bị" onChange={(e) => updateRow(row.id, { name: e.target.value })} />
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      disabled={form.devices.length === 1}
                      onClick={() => set({ devices: form.devices.filter((item) => item.id !== row.id) })}
                      aria-label="Xóa thiết bị"
                    />
                  </div>
                  <div className="load-card-metrics">
                    <label className="tool-field">
                      <span>Số lượng</span>
                      <InputNumber min={1} precision={0} value={row.qty} onChange={(v) => updateRow(row.id, { qty: v })} />
                    </label>
                    <label className="tool-field">
                      <span>Công suất (W)</span>
                      <InputNumber min={0} value={row.watts} onChange={(v) => updateRow(row.id, { watts: v })} />
                    </label>
                    <label className="tool-field">
                      <span>Giờ / ngày</span>
                      <InputNumber min={0} max={24} step={0.5} value={row.hours} onChange={(v) => updateRow(row.id, { hours: v })} />
                    </label>
                    <label className="tool-field">
                      <span>Ngày / tháng</span>
                      <InputNumber min={1} max={31} precision={0} value={row.days} onChange={(v) => updateRow(row.id, { days: v })} />
                    </label>
                  </div>
                  {isTou && (
                    <label className="tool-field">
                      <span>Khung giờ dùng</span>
                      <Select
                        value={row.window}
                        options={Object.entries(USAGE_WINDOWS).map(([value, item]) => ({ value, label: item.label }))}
                        onChange={(value) => updateRow(row.id, { window: value })}
                      />
                    </label>
                  )}
                </div>
              ))}
            </div>
            <Button
              type="link"
              className="tool-add"
              icon={<PlusOutlined />}
              onClick={() => set({ devices: [...form.devices, emptyRow(nextId)] })}
            >
              Thêm thiết bị
            </Button>
            <p className="tool-help">
              Công suất lấy trên nhãn máy (W). Điều hòa, tủ lạnh, bình nóng lạnh không chạy liên tục — nhập số giờ máy nén / thanh nhiệt thực sự chạy.
            </p>
          </div>
        )}
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">Tiền điện mỗi tháng (gồm VAT)</div>
            <div className="tool-hero-value">{ok ? formatVnd(result.total) : 'Chưa có kết quả'}</div>
            {ok && <div className="tool-sub">{formatNumber(result.monthKwh)} kWh · {tariffLine}</div>}
          </div>
          <Button type="primary" icon={<FilePdfOutlined />} disabled={!ok} onClick={exportPdf}>
            Xuất PDF
          </Button>
        </div>

        {!ok && pristine && <Alert type="info" showIcon message="Thêm thiết bị hoặc nhập số kWh để tính tiền điện." />}
        {!ok && !pristine && <Alert type="warning" showIcon message={result.error} />}

        {ok && (
          <>
            <div className="tool-stats">
              {result.dayKwh != null && <div className="tool-stat"><em>Điện năng / ngày</em><b>{formatNumber(result.dayKwh)} kWh</b></div>}
              <div className="tool-stat"><em>Điện năng / tháng</em><b>{formatNumber(result.monthKwh)} kWh</b></div>
              <div className="tool-stat"><em>Chưa thuế</em><b>{formatVnd(result.beforeVat)}</b></div>
              <div className="tool-stat"><em>Thuế GTGT {result.vatRate}%</em><b>{formatVnd(result.vat)}</b></div>
              <div className="tool-stat"><em>Giá bình quân</em><b>{formatNumber(result.avgPrice, 0)} đ/kWh</b></div>
              <div className="tool-stat"><em>Ước tính / năm</em><b>{formatVnd(result.yearTotal)}</b></div>
            </div>

            <div className="tool-step">
              <h3>Chi tiết tiền điện</h3>
              <Table
                size="small"
                rowKey="key"
                pagination={false}
                columns={lineColumns}
                dataSource={result.lines}
                scroll={{ x: 420 }}
                summary={() => (
                  <Table.Summary.Row>
                    <Table.Summary.Cell index={0}><b>Cộng (chưa VAT)</b></Table.Summary.Cell>
                    <Table.Summary.Cell index={1} align="right">{formatNumber(result.monthKwh)}</Table.Summary.Cell>
                    <Table.Summary.Cell index={2} />
                    <Table.Summary.Cell index={3} align="right"><b>{formatVnd(result.beforeVat)}</b></Table.Summary.Cell>
                  </Table.Summary.Row>
                )}
              />
            </div>

            {result.devices.length > 0 && (
              <div className="tool-step">
                <h3>Theo thiết bị</h3>
                <Table
                  size="small"
                  rowKey="id"
                  pagination={false}
                  columns={deviceColumns}
                  dataSource={[...result.devices].sort((a, b) => b.perMonth - a.perMonth)}
                  scroll={{ x: 480 }}
                />
                <p className="tool-help">Tiền theo thiết bị = điện năng × giá bình quân của cả hóa đơn (bậc thang không chia riêng được cho từng máy).</p>
              </div>
            )}
          </>
        )}

        <Collapse
          ghost
          items={[{
            key: 'how',
            label: 'Xem cách tính và biểu giá',
            children: (
              <ol className="ups-formula">
                <li>Điện năng (kWh) = số lượng × công suất (W) × giờ dùng × ngày dùng ÷ 1000.</li>
                <li>
                  Sinh hoạt tính lũy tiến 5 bậc: 0–100 kWh {formatNumber(TIERS[0][1], 0)} · 101–200 {formatNumber(TIERS[1][1], 0)} ·
                  201–400 {formatNumber(TIERS[2][1], 0)} · 401–700 {formatNumber(TIERS[3][1], 0)} · từ 701 {formatNumber(TIERS[4][1], 0)} đ/kWh.
                </li>
                <li>
                  Kinh doanh, sản xuất tính theo 3 khung giờ (QĐ 963/QĐ-BCT): Thứ 2 – Thứ 7 cao điểm 17:30–22:30, thấp điểm 00:00–06:00,
                  còn lại giờ bình thường; Chủ nhật không có cao điểm. Khi tính theo thiết bị, điện năng chia theo khung giờ dùng đã chọn.
                </li>
                <li>Tổng tiền = Σ (kWh × đơn giá) + thuế GTGT. Giá {TARIFF_SOURCE}, chưa gồm VAT.</li>
                <li>Kết quả là ước tính. Hóa đơn thật tính theo chỉ số công tơ và số ngày của kỳ ghi chỉ số.</li>
              </ol>
            ),
          }]}
        />
      </div>
    </div>
  )
}
