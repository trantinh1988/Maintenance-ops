import { useMemo, useState } from 'react'
import { Alert, Button, Collapse, InputNumber, Segmented, Select, Table, Tag, message } from 'antd'
import { FilePdfOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft } from '../../utils/toolDraft'
import { openToolReport } from './exportToolReport'
import { useSaveToolDraft } from './useToolDraft'
import {
  CONDUCTORS,
  INSULATIONS,
  LIMIT_PRESETS,
  SECTIONS,
  SYSTEMS,
  calcVoltageDrop,
  formatNumber,
} from './voltageDropMath'

const DEFAULTS = {
  system: 'ac1',
  voltage: 220,
  loadBy: 'current',
  current: null,
  powerKw: null,
  cosPhi: 0.85,
  length: null,
  material: 'cu',
  insulation: 'pvc',
  section: 2.5,
  parallel: 1,
  source: 'public',
  use: 'other',
  customLimit: 5,
}

function num(value) {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback
}

function readInitial() {
  const raw = readToolDraft(useAuthStore.getState().user?.id, 'vdrop')
  if (!raw || typeof raw !== 'object') return DEFAULTS
  return {
    system: pick(raw.system, Object.keys(SYSTEMS), DEFAULTS.system),
    voltage: num(raw.voltage) ?? DEFAULTS.voltage,
    loadBy: raw.loadBy === 'power' ? 'power' : 'current',
    current: num(raw.current),
    powerKw: num(raw.powerKw),
    cosPhi: num(raw.cosPhi) ?? DEFAULTS.cosPhi,
    length: num(raw.length),
    material: pick(raw.material, Object.keys(CONDUCTORS), 'cu'),
    insulation: pick(raw.insulation, Object.keys(INSULATIONS), 'pvc'),
    section: SECTIONS.includes(num(raw.section)) ? num(raw.section) : DEFAULTS.section,
    parallel: num(raw.parallel) ?? 1,
    source: pick(raw.source, ['public', 'private', 'custom'], 'public'),
    use: raw.use === 'lighting' ? 'lighting' : 'other',
    customLimit: num(raw.customLimit) ?? DEFAULTS.customLimit,
  }
}

const COS_PRESETS = [
  { value: 1, label: '1 — điện trở, sưởi' },
  { value: 0.95, label: '0,95 — đèn LED, thiết bị điện tử' },
  { value: 0.9, label: '0,9 — văn phòng, hỗn hợp' },
  { value: 0.85, label: '0,85 — động cơ, điều hòa' },
  { value: 0.8, label: '0,8 — động cơ tải nhẹ' },
]

const sectionLabel = (size) => `${formatNumber(size)} mm²`

export default function VoltageDropTool() {
  const preparedBy = useAuthStore((state) => state.user?.full_name || state.user?.username || '')
  const [form, setForm] = useState(readInitial)
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }))
  useSaveToolDraft('vdrop', form)

  const sys = SYSTEMS[form.system]
  const blank = form.length == null || (form.loadBy === 'power' ? form.powerKw == null : form.current == null)
  const result = useMemo(() => (blank ? null : calcVoltageDrop(form)), [blank, form])
  const ok = result?.ok

  const changeSystem = (system) => {
    const next = SYSTEMS[system]
    set({ system, voltage: next.voltages.includes(form.voltage) ? form.voltage : next.defaultVoltage })
  }

  const systemText = `${sys.label}, ${formatNumber(form.voltage)} V`
  const limitText = form.source === 'custom'
    ? 'Tự đặt'
    : `${LIMIT_PRESETS[form.source].label} — ${form.use === 'lighting' ? 'chiếu sáng' : 'thiết bị khác'}`

  const exportPdf = () => {
    if (!ok) return
    const printed = openToolReport({
      title: 'Báo cáo tính sụt áp đường dây',
      preparedBy,
      sections: [
        {
          type: 'pairs',
          heading: 'Thông số tuyến cáp',
          rows: [
            { label: 'Hệ thống', value: systemText },
            { label: 'Dòng làm việc', value: `${formatNumber(result.current)} A` },
            { label: 'Hệ số công suất', value: form.system === 'dc' ? '—' : formatNumber(result.cosPhi) },
            { label: 'Chiều dài tuyến (một chiều)', value: `${formatNumber(result.length)} m` },
            { label: 'Ruột dẫn', value: `${CONDUCTORS[form.material].label}, ${INSULATIONS[form.insulation].label}` },
            { label: 'Tiết diện', value: `${result.parallel > 1 ? `${result.parallel} × ` : ''}${sectionLabel(result.section)}` },
          ],
        },
        {
          type: 'pairs',
          heading: 'Kết quả',
          rows: [
            { label: 'Sụt áp', value: `${formatNumber(result.volts)} V (${formatNumber(result.percent)} %)` },
            { label: 'Điện áp cuối tuyến', value: `${formatNumber(result.endVoltage)} V` },
            { label: 'Giới hạn cho phép', value: `${formatNumber(result.limit)} % — ${limitText}` },
            { label: 'Đánh giá', value: result.pass ? 'Đạt' : 'Không đạt' },
            { label: 'Tiết diện nhỏ nhất đạt', value: result.minPass ? sectionLabel(result.minPass.section) : 'Không có trong bảng' },
            { label: 'Chiều dài tối đa với tiết diện này', value: `${formatNumber(result.maxLength, 0)} m` },
            { label: 'Tổn hao trên cáp', value: `${formatNumber(result.lossWatts, 0)} W` },
          ],
        },
        {
          type: 'table',
          heading: 'So sánh tiết diện',
          columns: [
            { key: 'size', label: 'Tiết diện' },
            { key: 'volts', label: 'Sụt áp (V)' },
            { key: 'pct', label: 'Sụt áp (%)' },
            { key: 'loss', label: 'Tổn hao (W)' },
            { key: 'pass', label: 'Đánh giá' },
          ],
          rows: result.table.filter((row) => row.section >= 1.5).map((row) => ({
            size: `${result.parallel > 1 ? `${result.parallel} × ` : ''}${sectionLabel(row.section)}`,
            volts: formatNumber(row.volts),
            pct: formatNumber(row.percent),
            loss: formatNumber(row.lossWatts, 0),
            pass: row.pass ? 'Đạt' : 'Không đạt',
          })),
        },
        {
          type: 'note',
          text: 'Cách tính theo TCVN 7447-5-52:2010 (IEC 60364-5-52) phụ lục G: ΔU = b × (ρ/S × cosφ + x × sinφ) × L × I. '
            + 'Kết quả chỉ kiểm tra sụt áp; tiết diện còn phải đủ khả năng mang dòng và chịu ngắn mạch theo TCVN 7447-5-52 / TCVN 9207:2012.',
        },
      ],
    })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  const columns = [
    {
      title: 'Tiết diện',
      dataIndex: 'section',
      render: (size) => (
        <span>
          {form.parallel > 1 ? `${form.parallel} × ` : ''}{sectionLabel(size)}
          {size === form.section && <Tag color="blue" style={{ marginLeft: 6 }}>Đang chọn</Tag>}
        </span>
      ),
    },
    { title: 'Sụt áp', dataIndex: 'volts', align: 'right', render: (v) => `${formatNumber(v)} V` },
    { title: '%', dataIndex: 'percent', align: 'right', render: (v) => `${formatNumber(v)} %` },
    { title: 'Tổn hao', dataIndex: 'lossWatts', align: 'right', render: (v) => `${formatNumber(v, 0)} W` },
    {
      title: 'Đánh giá',
      dataIndex: 'pass',
      render: (pass) => <Tag color={pass ? 'success' : 'error'}>{pass ? 'Đạt' : 'Không đạt'}</Tag>,
    },
  ]

  return (
    <div className="tool-layout">
      <div className="tool-form">
        <Segmented
          block
          value={form.system}
          onChange={changeSystem}
          options={Object.entries(SYSTEMS).map(([value, item]) => ({ value, label: item.label }))}
        />

        <label className="tool-field">
          <span>Điện áp danh định {form.system === 'ac3' ? '(điện áp dây)' : ''}</span>
          <Segmented
            block
            value={sys.voltages.includes(form.voltage) ? form.voltage : 'custom'}
            onChange={(value) => { if (value !== 'custom') set({ voltage: value }) }}
            options={[...sys.voltages.map((v) => ({ value: v, label: `${v} V` })), { value: 'custom', label: 'Khác' }]}
          />
          <InputNumber min={1} max={1000} value={form.voltage} addonAfter="V" onChange={(v) => set({ voltage: v })} />
          {form.system !== 'dc' && (
            <p className="tool-help">Lưới hạ áp Việt Nam 220 V / 380 V, 50 Hz (TCVN 7995:2009 chuẩn hóa 230 / 400 V).</p>
          )}
        </label>

        <div className="tool-step">
          <h3>Tải</h3>
          <Segmented
            block
            value={form.loadBy}
            onChange={(loadBy) => set({ loadBy })}
            options={[
              { value: 'current', label: 'Theo dòng điện (A)' },
              { value: 'power', label: 'Theo công suất (kW)' },
            ]}
          />
          <div className="tool-pair">
            {form.loadBy === 'current' ? (
              <label className="tool-field">
                <span>Dòng điện tải</span>
                <InputNumber min={0} value={form.current} addonAfter="A" placeholder="Ví dụ: 20" onChange={(v) => set({ current: v })} />
              </label>
            ) : (
              <label className="tool-field">
                <span>Công suất tác dụng</span>
                <InputNumber min={0} value={form.powerKw} addonAfter="kW" placeholder="Ví dụ: 4" onChange={(v) => set({ powerKw: v })} />
              </label>
            )}
            {form.system !== 'dc' && (
              <label className="tool-field">
                <span>Hệ số công suất cosφ</span>
                <InputNumber min={0.1} max={1} step={0.05} value={form.cosPhi} onChange={(v) => set({ cosPhi: v })} />
              </label>
            )}
          </div>
          {form.system !== 'dc' && (
            <Select
              size="small"
              placeholder="Chọn nhanh cosφ theo loại tải"
              value={null}
              options={COS_PRESETS}
              onChange={(cosPhi) => set({ cosPhi })}
            />
          )}
        </div>

        <div className="tool-step">
          <h3>Cáp</h3>
          <label className="tool-field">
            <span>Chiều dài tuyến (một chiều, từ tủ tới tải)</span>
            <InputNumber min={0} value={form.length} addonAfter="m" placeholder="Ví dụ: 50" onChange={(v) => set({ length: v })} />
          </label>
          <div className="tool-pair">
            <label className="tool-field">
              <span>Vật liệu ruột dẫn</span>
              <Select
                value={form.material}
                options={Object.entries(CONDUCTORS).map(([value, item]) => ({ value, label: item.label }))}
                onChange={(material) => set({ material })}
              />
            </label>
            <label className="tool-field">
              <span>Cách điện</span>
              <Select
                value={form.insulation}
                options={Object.entries(INSULATIONS).map(([value, item]) => ({ value, label: item.label }))}
                onChange={(insulation) => set({ insulation })}
              />
            </label>
          </div>
          <div className="tool-pair">
            <label className="tool-field">
              <span>Tiết diện mỗi ruột</span>
              <Select
                showSearch
                value={form.section}
                options={SECTIONS.map((size) => ({ value: size, label: sectionLabel(size) }))}
                onChange={(section) => set({ section })}
              />
            </label>
            <label className="tool-field">
              <span>Số sợi song song mỗi pha</span>
              <InputNumber min={1} max={12} precision={0} value={form.parallel} onChange={(v) => set({ parallel: v })} />
            </label>
          </div>
        </div>

        <div className="tool-step">
          <h3>Giới hạn cho phép</h3>
          <label className="tool-field">
            <span>Nguồn cấp</span>
            <Select
              value={form.source}
              options={[
                ...Object.entries(LIMIT_PRESETS).map(([value, item]) => ({ value, label: item.label })),
                { value: 'custom', label: 'Tự đặt giới hạn' },
              ]}
              onChange={(source) => set({ source })}
            />
          </label>
          {form.source === 'custom' ? (
            <label className="tool-field">
              <span>Sụt áp tối đa</span>
              <InputNumber min={0.1} max={50} step={0.5} value={form.customLimit} addonAfter="%" onChange={(v) => set({ customLimit: v })} />
            </label>
          ) : (
            <Segmented
              block
              value={form.use}
              onChange={(use) => set({ use })}
              options={[
                { value: 'lighting', label: `Chiếu sáng ${LIMIT_PRESETS[form.source].lighting}%` },
                { value: 'other', label: `Thiết bị khác ${LIMIT_PRESETS[form.source].other}%` },
              ]}
            />
          )}
          <p className="tool-help">
            TCVN 7447-5-52:2010 phụ lục G, tính từ điểm đấu nối tới thiết bị. Tuyến dài hơn 100 m được cộng thêm
            0,005 % mỗi mét vượt, tối đa 0,5 %. Động cơ lúc khởi động có thể chấp nhận sụt áp lớn hơn (thường ≤ 15 %).
          </p>
        </div>
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">Sụt áp trên tuyến</div>
            <div className="tool-hero-value">
              {ok ? `${formatNumber(result.volts)} V · ${formatNumber(result.percent)} %` : 'Chưa có kết quả'}
            </div>
            {ok && (
              <div className="tool-sub">
                <Tag color={result.pass ? 'success' : 'error'}>{result.pass ? 'Đạt' : 'Không đạt'}</Tag>
                giới hạn {formatNumber(result.limit)} % — điện áp cuối tuyến {formatNumber(result.endVoltage)} V
              </div>
            )}
          </div>
          <Button type="primary" icon={<FilePdfOutlined />} disabled={!ok} onClick={exportPdf}>
            Xuất PDF
          </Button>
        </div>

        {blank && <Alert type="info" showIcon message="Nhập tải và chiều dài tuyến cáp để tính sụt áp." />}
        {result && !ok && <Alert type="warning" showIcon message={result.error} />}

        {ok && (
          <>
            {!result.pass && (
              <Alert
                type="error"
                showIcon
                message={result.minPass
                  ? `Cần tăng tiết diện lên ít nhất ${result.parallel > 1 ? `${result.parallel} × ` : ''}${sectionLabel(result.minPass.section)}, hoặc rút tuyến xuống ≤ ${formatNumber(result.maxLength, 0)} m.`
                  : `Tiết diện lớn nhất trong bảng vẫn không đạt. Tăng số sợi song song, nâng điện áp hoặc rút tuyến xuống ≤ ${formatNumber(result.maxLength, 0)} m.`}
              />
            )}
            <div className="tool-stats">
              <div className="tool-stat"><em>Dòng làm việc</em><b>{formatNumber(result.current)} A</b></div>
              <div className="tool-stat"><em>Điện áp cuối tuyến</em><b>{formatNumber(result.endVoltage)} V</b></div>
              <div className="tool-stat"><em>Tiết diện nhỏ nhất đạt</em><b>{result.minPass ? sectionLabel(result.minPass.section) : '—'}</b></div>
              <div className="tool-stat"><em>Chiều dài tối đa</em><b>{formatNumber(result.maxLength, 0)} m</b></div>
              <div className="tool-stat">
                <em>Tổn hao trên cáp</em>
                <b>{formatNumber(result.lossWatts, 0)} W{result.lossPercent != null ? ` · ${formatNumber(result.lossPercent, 1)} %` : ''}</b>
              </div>
            </div>

            <div className="ups-explain">
              <h3>Vì sao ra số này</h3>
              <ol>
                <li>
                  Điện trở suất ruột {CONDUCTORS[form.material].label.toLowerCase()} ở {INSULATIONS[form.insulation].temp} °C:
                  ρ = <b>{formatNumber(result.rho * 1000, 2)} Ω·mm²/km</b>.
                </li>
                <li>
                  Điện trở mỗi ruột R = ρ / S{result.parallel > 1 ? ` / ${result.parallel}` : ''} = <b>{formatNumber(result.rOhmPerKm, 3)} Ω/km</b>
                  {form.system !== 'dc' && <>, điện kháng x = <b>{formatNumber(result.xOhmPerKm, 3)} Ω/km</b></>}.
                </li>
                <li>
                  ΔU = {form.system === 'ac3' ? '√3' : '2'} × (R{form.system !== 'dc' ? ` × ${formatNumber(result.cosPhi)} + x × ${formatNumber(Math.sqrt(1 - result.cosPhi ** 2))}` : ''})
                  × {formatNumber(result.length / 1000, 3)} km × {formatNumber(result.current)} A = <b>{formatNumber(result.volts)} V</b>.
                </li>
                <li>
                  ΔU% = {formatNumber(result.volts)} ÷ {formatNumber(result.voltage)} × 100 = <b>{formatNumber(result.percent)} %</b>
                  {' '}— {result.pass ? 'không vượt' : 'vượt'} giới hạn {formatNumber(result.limit)} %.
                </li>
              </ol>
            </div>

            <div className="tool-step">
              <h3>So sánh tiết diện</h3>
              <Table
                size="small"
                rowKey="section"
                pagination={false}
                columns={columns}
                dataSource={result.table.filter((row) => row.section >= 1.5)}
                scroll={{ x: 460 }}
              />
            </div>
          </>
        )}

        <Collapse
          ghost
          items={[{
            key: 'how',
            label: 'Xem công thức và tiêu chuẩn',
            children: (
              <ol className="ups-formula">
                <li>ΔU = b × (ρ/S × cosφ + x × sinφ) × L × I. b = 2 với một pha và một chiều, b = √3 với ba pha (ΔU tính trên điện áp dây).</li>
                <li>ρ ở nhiệt độ làm việc: ρθ = ρ20 × (1 + α(θ − 20)). Đồng ρ20 = 17,241 Ω·mm²/km, nhôm 28,264 Ω·mm²/km (TCVN 6612 / IEC 60228); θ = 70 °C với PVC, 90 °C với XLPE.</li>
                <li>Điện kháng x = 0,08 Ω/km khi không có số liệu nhà sản xuất; dòng một chiều bỏ qua x.</li>
                <li>Giới hạn (TCVN 7447-5-52:2010, bảng G.52.1): lưới công cộng — chiếu sáng 3 %, khác 5 %; trạm / máy phát riêng — chiếu sáng 6 %, khác 8 %.</li>
                <li>Kết quả chỉ kiểm tra sụt áp. Tiết diện còn phải đủ khả năng mang dòng theo phương pháp lắp đặt (TCVN 7447-5-52) và chịu được dòng ngắn mạch; tiết diện tối thiểu dây dẫn trong nhà theo TCVN 9207:2012.</li>
              </ol>
            ),
          }]}
        />
      </div>
    </div>
  )
}
