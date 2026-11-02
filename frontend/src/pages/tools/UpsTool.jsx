import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Collapse,
  Input,
  InputNumber,
  Select,
  message,
} from 'antd'
import { DeleteOutlined, FilePdfOutlined, PlusOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft, sanitizeUpsDraft } from '../../utils/toolDraft'
import { openToolReport } from './exportToolReport'
import { useSaveToolDraft } from './useToolDraft'
import { BATTERY_TYPES, OVERLOAD_RATIO, calcUps, formatDuration, formatNumber } from './upsMath'

function readUpsInitial() {
  return sanitizeUpsDraft(readToolDraft(useAuthStore.getState().user?.id, 'ups'))
}

function nextRowId(rows) {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

const EMPTY_LOAD = { id: 1, name: '', qty: null, watts: null, pf: null, kind: '' }

// pf: hệ số công suất (UPS chịu VA = W / pf). surge: dòng khởi động so với lúc chạy (motor).
const DEVICE_GROUPS = [
  {
    label: 'Thiết bị điện tử có nguồn tốt — thêm khoảng 11%',
    types: [
      { value: 'network', pf: 0.9, label: 'Switch, switch PoE, thiết bị mạng', note: 'Switch PoE: lấy công suất PoE đang cấp cho camera cộng công suất bản thân switch. UPS chịu thêm khoảng 11%.' },
      { value: 'nvr', pf: 0.9, label: 'Đầu ghi, màn hình', note: 'UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'fire', pf: 0.9, label: 'Báo cháy', note: 'Tủ báo cháy và module. UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'alarm', pf: 0.9, label: 'Báo động, chống đột nhập', note: 'Trung tâm báo động. UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'access', pf: 0.9, label: 'Kiểm soát ra vào', note: 'Bộ điều khiển và đầu đọc. UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'audio', pf: 0.9, label: 'Âm thanh', note: 'Lấy công suất tiêu thụ của ampli, không lấy công suất loa. UPS phải chịu thêm khoảng 11%.' },
      { value: 'eas', pf: 0.9, label: 'Cổng từ', note: 'Cổng từ, cổng dò kim loại. UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'light', pf: 0.9, label: 'Đèn LED', note: 'Driver LED có hệ số công suất khoảng 0,9. UPS phải chịu thêm khoảng 11%.' },
      { value: 'server', pf: 0.9, label: 'Máy chủ, máy tính', note: 'Nguồn máy tính đạt chuẩn 80 PLUS có mạch PFC. Nguồn đời cũ không PFC thì chọn Hệ khác, nhập 50%.' },
    ],
  },
  {
    label: 'Adapter nhỏ — thêm khoảng 43%',
    types: [
      { value: 'camera', pf: 0.7, label: 'Camera dùng adapter rời', note: 'Adapter 12 V nhỏ không có mạch PFC nên dòng méo, UPS chịu thêm khoảng 43%. Camera PoE thì tính vào dòng switch PoE.' },
    ],
  },
  {
    label: 'Motor — thêm 25%, dòng khởi động lớn',
    types: [
      { value: 'door', pf: 0.8, surge: 3, label: 'Cổng, cửa tự động', note: 'Lúc khởi động motor kéo khoảng 3 lần dòng chạy. Cần UPS online; công cụ kiểm tra cả đỉnh khởi động.' },
      { value: 'barrier', pf: 0.8, surge: 3, label: 'Barrier, barie', note: 'Lúc khởi động motor kéo khoảng 3 lần dòng chạy. Cần UPS online; công cụ kiểm tra cả đỉnh khởi động.' },
      { value: 'parking', pf: 0.8, surge: 3, label: 'Bãi xe', note: 'Máy giữ xe, barie bãi xe. Motor khởi động kéo khoảng 3 lần dòng chạy.' },
      { value: 'pump', pf: 0.8, surge: 5, label: 'Bơm', note: 'Bơm khởi động trực tiếp kéo 5–7 lần dòng chạy — UPS phải rất lớn. Nên dùng biến tần hoặc khởi động mềm.' },
    ],
  },
  {
    label: 'Khác',
    types: [
      { value: 'custom', pf: null, label: 'Hệ khác — tự nhập %', note: '' },
    ],
  },
]

const DEVICE_TYPES = DEVICE_GROUPS.flatMap((group) => group.types)

const UPS_OUTPUTS = [
  { value: 1, label: 'Máy 1 kVA nuôi đủ 1.000 W' },
  { value: 0.9, label: 'Máy 1 kVA nuôi khoảng 900 W (phổ biến)' },
  { value: 0.8, label: 'Máy 1 kVA nuôi khoảng 800 W' },
  { value: 0.6, label: 'Máy 1 kVA nuôi khoảng 600 W (UPS offline nhỏ)' },
]

/** Hệ số và dòng khởi động lấy theo loại đã chọn (bản nháp cũ có thể còn hệ số đời trước). */
function loadsForCalc(loads) {
  return loads.map((row) => {
    const type = DEVICE_TYPES.find((item) => item.value === row.kind)
    if (type && type.pf != null) return { ...row, pf: type.pf, surge: type.surge || 1 }
    return { ...row, surge: 1 }
  })
}

function typeOf(row) {
  if (row.kind && DEVICE_TYPES.some((item) => item.value === row.kind)) return row.kind
  return undefined
}

function extraPercent(pf) {
  const n = Number(pf)
  if (!(n > 0) || n > 1) return null
  return (1 / n - 1) * 100
}

function upliftPhrase(pf) {
  const extra = extraPercent(pf)
  if (extra == null) return 'chưa tính được'
  if (extra < 0.5) return 'đúng bằng số Watt'
  if (Math.abs(extra - 25) < 0.4) return 'thêm 25% so với số Watt'
  if (Math.abs(extra - (100 / 9)) < 0.6) return 'thêm khoảng 11% so với số Watt'
  return `thêm ${formatNumber(extra, 0)}% so với số Watt`
}

function deviceLabel(kind, pf) {
  const found = DEVICE_TYPES.find((item) => item.value === kind)
  const name = found ? found.label : 'Hệ khác'
  return `${name} — ${upliftPhrase(pf)}`
}

function sizingSummary(rows) {
  const seen = new Set()
  const parts = []
  rows.forEach((row) => {
    const key = row.kind || String(row.pf)
    if (seen.has(key)) return
    seen.add(key)
    const found = DEVICE_TYPES.find((item) => item.value === row.kind)
    parts.push(`${found ? found.label : 'Hệ khác'} ${upliftPhrase(row.pf)}`)
  })
  return parts.join('; ')
}

export default function UpsTool() {
  const preparedBy = useAuthStore((state) => state.user?.full_name || state.user?.username || '')
  const [initial] = useState(readUpsInitial)
  const [loads, setLoads] = useState(initial?.loads ?? [EMPTY_LOAD])
  const [marginPercent, setMarginPercent] = useState(initial?.marginPercent ?? null)
  const [upsKva, setUpsKva] = useState(initial?.upsKva ?? null)
  const [upsPowerFactor, setUpsPowerFactor] = useState(initial?.upsPowerFactor ?? null)
  const [runtimeMinutes, setRuntimeMinutes] = useState(initial?.runtimeMinutes ?? null)
  const [cellVoltage, setCellVoltage] = useState(initial?.cellVoltage ?? null)
  const [cellAmpHours, setCellAmpHours] = useState(initial?.cellAmpHours ?? null)
  const [seriesCount, setSeriesCount] = useState(initial?.seriesCount ?? null)
  const [parallelCount, setParallelCount] = useState(initial?.parallelCount ?? null)
  const [efficiencyPercent, setEfficiencyPercent] = useState(initial?.efficiencyPercent ?? null)
  const [batteryType, setBatteryType] = useState(initial?.batteryType ?? 'vrla')
  const [healthPercent, setHealthPercent] = useState(initial?.healthPercent ?? 100)

  useSaveToolDraft('ups', {
    loads,
    marginPercent,
    upsKva,
    upsPowerFactor,
    runtimeMinutes,
    cellVoltage,
    cellAmpHours,
    seriesCount,
    parallelCount,
    efficiencyPercent,
    batteryType,
    healthPercent,
  })

  const result = useMemo(() => calcUps({
    loads: loadsForCalc(loads),
    marginPercent,
    upsKva,
    upsPowerFactor,
    runtimeMinutes,
    battery: {
      type: batteryType,
      cellVoltage,
      cellAmpHours,
      seriesCount,
      parallelCount,
      efficiencyPercent,
      healthPercent,
    },
  }), [
    loads,
    marginPercent,
    upsKva,
    upsPowerFactor,
    runtimeMinutes,
    cellVoltage,
    cellAmpHours,
    seriesCount,
    parallelCount,
    efficiencyPercent,
    batteryType,
    healthPercent,
  ])

  const updateLoad = (id, patch) => {
    setLoads((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const sizingLine = (() => {
    if (!result.ok) return ''
    if (result.sizingBy === 'surge') {
      return `Lúc ${result.surgeRow?.name || 'motor'} khởi động, tải vọt lên khoảng ${formatNumber(result.peakVA, 0)} VA. UPS chỉ chịu quá tải ${formatNumber((OVERLOAD_RATIO - 1) * 100)}% trong vài giây, nên mốc chọn máy là ${formatNumber(result.surgeVA, 0)} VA.`
    }
    if (result.sizingBy === 'watt') {
      return `UPS loại này nuôi ít Watt hơn số kVA ghi ngoài máy, nên phải nâng mốc lên ${formatNumber(result.wattLimitedVA, 0)} VA.`
    }
    return `Số Watt vẫn nằm trong khả năng của UPS. Mốc để chọn máy là ${formatNumber(result.totalVA, 1)} VA.`
  })()

  const exportPdf = () => {
    if (!result.ok) return
    const summary = [
      { label: 'Thiết bị tiêu thụ', value: `${formatNumber(result.totalW)} W` },
      { label: 'UPS phải chịu', value: `${formatNumber(result.totalVA, 1)} VA` },
      ...(result.surgeRow ? [{ label: 'Đỉnh lúc motor khởi động', value: `${formatNumber(result.peakVA, 0)} VA` }] : []),
      { label: 'Chừa thêm', value: `${formatNumber(result.margin)}%` },
      { label: 'Cỡ tối thiểu', value: `${formatNumber(result.recommendedKVA, 2)} kVA` },
      { label: 'Nên chọn máy', value: result.standardKVA ? `${formatNumber(result.standardKVA, 1)} kVA` : 'Trên 200 kVA — ghép nhiều máy' },
    ]
    if (result.existingKva != null) {
      summary.unshift({ label: 'UPS đang lắp', value: `${formatNumber(result.existingKva, 2)} kVA` })
      summary.push(
        { label: 'Công suất thực', value: `${formatNumber(result.wattLimit, 0)} W và ${formatNumber(result.vaLimit, 0)} VA` },
        { label: 'Mức đang dùng', value: `${formatNumber(result.loadPercent, 1)}% (${formatNumber(result.totalW)} W)` },
        { label: 'Nhận xét', value: result.verdict?.label || '—' },
      )
    }
    if (result.runtimeHours != null) {
      summary.push({ label: 'Chạy khi mất điện (ước tính)', value: formatDuration(result.runtimeHours) })
    }
    if (result.requiredAh != null) {
      summary.push({
        label: `Mỗi bình cần để chạy ${formatNumber(result.minutes)} phút`,
        value: `${formatNumber(result.requiredAh, 1)} Ah`,
      })
    }

    const batteryRows = [
      { label: 'Loại bình', value: result.batteryType.label },
      { label: 'Điện áp mỗi bình', value: cellVoltage ? `${formatNumber(cellVoltage)} V` : '—' },
      { label: 'Dung lượng mỗi bình', value: cellAmpHours ? `${formatNumber(cellAmpHours)} Ah` : '—' },
      { label: 'Số bình nối tiếp trong một dãy', value: seriesCount ? formatNumber(seriesCount) : '—' },
      { label: 'Điện áp một dãy', value: result.bankVoltage ? `${formatNumber(result.bankVoltage)} V` : '—' },
      { label: 'Số dãy giống nhau', value: parallelCount ? formatNumber(parallelCount) : '—' },
      { label: 'Hiệu suất khi chạy ắc quy', value: efficiencyPercent == null ? '—' : `${formatNumber(efficiencyPercent)}%` },
      { label: 'Dung lượng còn lại của bình', value: `${formatNumber(result.healthPercent)}%` },
      { label: 'Dòng xả mỗi dãy', value: result.stringCurrent ? `${formatNumber(result.stringCurrent, 1)} A` : '—' },
    ]

    const printed = openToolReport({
      title: 'Báo cáo công suất UPS',
      preparedBy,
      sections: [
        { type: 'pairs', heading: 'Kết quả', rows: summary },
        result.verdict ? { type: 'note', text: result.verdict.detail } : null,
        { type: 'note', text: sizingLine },
        {
          type: 'table',
          heading: 'Thiết bị UPS đang nuôi',
          columns: [
            { key: 'name', label: 'Thiết bị' },
            { key: 'qty', label: 'Số lượng' },
            { key: 'watts', label: 'W mỗi máy' },
            { key: 'kind', label: 'Loại' },
            { key: 'wattsTotal', label: 'Tổng W' },
            { key: 'va', label: 'UPS phải chịu (VA)' },
          ],
          rows: result.rows.map((row) => ({
            name: row.name,
            qty: formatNumber(row.qty),
            watts: formatNumber(row.watts),
            kind: deviceLabel(row.kind, row.pf),
            wattsTotal: formatNumber(row.wattsTotal),
            va: formatNumber(row.va, 1),
          })),
        },
        { type: 'pairs', heading: 'Ắc quy', rows: batteryRows },
        {
          type: 'note',
          text: `Giờ chạy tính theo định luật Peukert (hệ số ${formatNumber(result.batteryType.peukert, 2)}): Ah trên nhãn đo ở chế độ xả 20 giờ, xả nhanh thì bình cho ít Ah hơn. Kết quả là ước tính ở 25 °C; nên thử thực tế bằng cách cắt điện lưới khi nghiệm thu.`,
        },
      ].filter(Boolean),
    })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  const upsBlank = loads.every((row) => (
    !String(row.name).trim() && row.qty == null && row.watts == null && !row.kind
  )) && marginPercent == null && upsKva == null && upsPowerFactor == null
    && cellVoltage == null && cellAmpHours == null && seriesCount == null
    && parallelCount == null && efficiencyPercent == null && runtimeMinutes == null

  const installedKva = Number(upsKva)
  const installedPf = Number(upsPowerFactor)
  const installedReady = installedKva > 0 && installedPf > 0 && installedPf <= 1
  const installedWatts = installedReady ? installedKva * 1000 * installedPf : null
  const installedVA = installedReady ? installedKva * 1000 : null
  const spareWatts = result.ok && installedWatts != null ? installedWatts - result.totalW : null

  const bankLine = result.ok && result.bankVoltage
    ? `Một dãy = ${formatNumber(seriesCount)} bình × ${formatNumber(cellVoltage)} V = ${formatNumber(result.bankVoltage)} V.`
    : 'Điền điện áp và số bình để thấy điện áp của cả dãy.'

  const goalLine = (() => {
    if (!result.ok || result.requiredAh == null) return null
    const need = `${formatNumber(result.requiredAh, 1)} Ah`
    const goal = `${formatNumber(result.minutes)} phút`
    if (!(cellAmpHours > 0)) {
      return `Để chạy đủ ${goal}, mỗi bình cần khoảng ${need}.`
    }
    if (cellAmpHours + 0.05 >= result.requiredAh) {
      return `Để chạy đủ ${goal}, mỗi bình cần khoảng ${need}. Bình ${formatNumber(cellAmpHours)} Ah đang đáp ứng.`
    }
    return `Để chạy đủ ${goal}, mỗi bình cần khoảng ${need}. Bình ${formatNumber(cellAmpHours)} Ah chưa đủ — dùng bình lớn hơn hoặc thêm dãy giống hệt.`
  })()

  const heroKva = result.ok
    ? (result.standardKVA ? `${formatNumber(result.standardKVA, 1)} kVA` : 'Trên 200 kVA')
    : 'Chưa có kết quả'

  return (
    <div className="tool-layout ups-layout">
      <div className="tool-form">
        <section className="tool-step">
          <h3>1. Thiết bị UPS đang nuôi</h3>
          <p className="tool-hint">
            Lấy số Watt trên nhãn từng thiết bị (hoặc adapter), rồi chọn đúng loại.
            Dòng chữ dưới ô loại cho biết UPS phải chịu thêm bao nhiêu.
          </p>
          <div className="load-list">
            {loads.map((row) => {
              const kind = typeOf(row)
              const type = DEVICE_TYPES.find((item) => item.value === kind)
              const pf = type?.pf ?? row.pf
              const va = (() => {
                const qty = Number(row.qty)
                const watts = Number(row.watts)
                const factor = Number(pf)
                if (!(qty > 0) || !(watts > 0) || !(factor > 0) || factor > 1) return null
                return (qty * watts) / factor
              })()
              return (
                <div className="load-card" key={row.id}>
                  <div className="load-card-top">
                    <Input
                      value={row.name}
                      placeholder="Tên thiết bị"
                      onChange={(event) => updateLoad(row.id, { name: event.target.value })}
                    />
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      disabled={loads.length === 1}
                      onClick={() => setLoads((rows) => rows.filter((item) => item.id !== row.id))}
                      aria-label="Xóa thiết bị"
                    />
                  </div>
                  <div className="tool-pair">
                    <label className="tool-field">
                      <span>Số lượng</span>
                      <InputNumber
                        min={1}
                        precision={0}
                        value={row.qty}
                        onChange={(value) => updateLoad(row.id, { qty: value })}
                      />
                    </label>
                    <label className="tool-field">
                      <span>Công suất mỗi máy (W)</span>
                      <InputNumber
                        min={1}
                        precision={0}
                        value={row.watts}
                        onChange={(value) => updateLoad(row.id, { watts: value })}
                      />
                    </label>
                  </div>
                  <label className="tool-field">
                    <span>Loại thiết bị</span>
                    <Select
                      showSearch
                      optionFilterProp="label"
                      placeholder="Chọn loại thiết bị"
                      value={kind}
                      options={DEVICE_GROUPS.map((group) => ({
                        label: group.label,
                        options: group.types.map((item) => ({ value: item.value, label: item.label })),
                      }))}
                      onChange={(value) => {
                        const picked = DEVICE_TYPES.find((item) => item.value === value)
                        if (picked?.pf != null) updateLoad(row.id, { kind: value, pf: picked.pf })
                        else updateLoad(row.id, { kind: 'custom', pf: row.pf > 0 && row.pf <= 1 ? row.pf : null })
                      }}
                    />
                    {type && kind !== 'custom' && <p className="tool-help">{type.note}</p>}
                  </label>
                  {kind === 'custom' && (
                    <label className="tool-field">
                      <span>UPS phải chịu thêm bao nhiêu % so với Watt</span>
                      <InputNumber
                        min={0}
                        max={150}
                        precision={0}
                        value={extraPercent(row.pf) == null ? null : Math.round(extraPercent(row.pf))}
                        onChange={(value) => {
                          if (value == null) {
                            updateLoad(row.id, { pf: null })
                            return
                          }
                          const percent = Number(value)
                          if (!Number.isFinite(percent) || percent < 0) return
                          updateLoad(row.id, { pf: 1 / (1 + percent / 100) })
                        }}
                      />
                      <p className="tool-help">0% là lấy đúng số Watt. Thiết bị có motor thì chọn nhóm Motor để tính dòng khởi động.</p>
                    </label>
                  )}
                  <p className="load-va-line">
                    {va == null
                      ? ((!(Number(row.qty) > 0) || !(Number(row.watts) > 0))
                        ? 'Nhập số lượng và Watt để tính phần việc của UPS.'
                        : 'Chọn loại thiết bị để tính phần việc của UPS.')
                      : (
                        <>
                          Dòng này cần UPS chịu <b>{formatNumber(va, 1)} VA</b>
                          {' '}— {upliftPhrase(pf)}
                          {type?.surge ? `, khởi động gấp ${type.surge} lần` : ''}.
                        </>
                      )}
                  </p>
                </div>
              )
            })}
            <Button
              className="tool-add"
              type="link"
              icon={<PlusOutlined />}
              onClick={() => {
                setLoads((rows) => [...rows, { ...EMPTY_LOAD, id: nextRowId(rows) }])
              }}
            >
              Thêm thiết bị
            </Button>
          </div>
        </section>

        <section className="tool-step">
          <h3>2. Cỡ UPS</h3>
          <p className="tool-hint">
            Nên chừa 20–30% để còn chỗ gắn thêm thiết bị và UPS không chạy sát trần.
            Số kVA nằm trên mặt máy đang lắp. Để trống nếu chưa có UPS.
          </p>
          <div className="tool-pair">
            <label className="tool-field">
              <span>Chừa thêm (%)</span>
              <InputNumber
                min={0}
                max={100}
                precision={0}
                value={marginPercent}
                placeholder="25"
                onChange={setMarginPercent}
              />
            </label>
            <label className="tool-field">
              <span>UPS đang lắp (kVA)</span>
              <InputNumber
                min={0}
                step={0.5}
                value={upsKva}
                onChange={setUpsKva}
              />
              <p className="tool-help">
                {!(installedKva > 0) && 'Số trên mặt máy. Để trống nếu chưa có UPS.'}
                {installedKva > 0 && !installedReady && 'Chọn mức Watt trên nhãn bên dưới để ra công suất thực của máy này.'}
                {installedReady && (
                  <>
                    Công suất thực khoảng <b>{formatNumber(installedWatts, 0)} W</b> và <b>{formatNumber(installedVA, 0)} VA</b>.
                    {spareWatts != null && (
                      <>
                        {' '}Đang gánh {formatNumber(result.totalW)} W
                        {result.loadPercent != null && ` (${formatNumber(result.loadPercent, 1)}%)`}.
                        {' '}{spareWatts >= 0
                          ? `Còn khoảng ${formatNumber(spareWatts, 0)} W.`
                          : `Thiếu khoảng ${formatNumber(-spareWatts, 0)} W.`}
                      </>
                    )}
                  </>
                )}
              </p>
            </label>
          </div>
          <label className="tool-field">
            <span>UPS nuôi được bao nhiêu Watt</span>
            <Select
              placeholder="Chọn theo nhãn UPS"
              value={upsPowerFactor ?? undefined}
              options={UPS_OUTPUTS}
              onChange={setUpsPowerFactor}
            />
            <p className="tool-help">
              Xem trên nhãn: máy 3 kVA ghi 2.700 W thì chọn 900 W mỗi kVA; ghi 2.400 W thì chọn 800 W.
              Không thấy số Watt thì chọn 900 W mỗi kVA.
            </p>
          </label>
        </section>

        <section className="tool-step">
          <h3>3. Ắc quy — chạy bao lâu khi mất điện</h3>
          <p className="tool-hint">
            Nhìn số in trên bình. Bình phổ biến là 12 V. Nối tiếp để đủ điện áp UPS
            (4 bình 12 V thành 48 V). Có một hàng bình thì số dãy là 1.
          </p>
          <label className="tool-field">
            <span>Loại bình</span>
            <Select value={batteryType} options={BATTERY_TYPES} onChange={setBatteryType} />
          </label>
          <div className="tool-pair">
            <label className="tool-field">
              <span>Điện áp mỗi bình (V)</span>
              <InputNumber min={1} value={cellVoltage} placeholder="12" onChange={setCellVoltage} />
            </label>
            <label className="tool-field">
              <span>Dung lượng mỗi bình (Ah)</span>
              <InputNumber min={1} value={cellAmpHours} placeholder="9" onChange={setCellAmpHours} />
            </label>
          </div>
          <div className="tool-pair">
            <label className="tool-field">
              <span>Số bình trong một dãy</span>
              <InputNumber min={1} precision={0} value={seriesCount} onChange={setSeriesCount} />
              <p className="tool-help">Nối tiếp cộng điện áp, không cộng Ah.</p>
            </label>
            <label className="tool-field">
              <span>Số dãy giống nhau</span>
              <InputNumber min={1} precision={0} value={parallelCount} onChange={setParallelCount} />
              <p className="tool-help">Thêm dãy song song thì dòng mỗi dãy giảm, giờ chạy tăng hơn gấp đôi.</p>
            </label>
          </div>
          <p className="load-va-line">{bankLine}</p>
          <div className="tool-pair">
            <label className="tool-field">
              <span>Hiệu suất khi chạy ắc quy (%)</span>
              <InputNumber
                min={1}
                max={100}
                precision={0}
                value={efficiencyPercent}
                placeholder="90"
                onChange={setEfficiencyPercent}
              />
              <p className="tool-help">Phần năng lượng bình thành điện 220 V. Không rõ thì để 90 (UPS offline nhỏ khoảng 80).</p>
            </label>
            <label className="tool-field">
              <span>Dung lượng còn lại của bình (%)</span>
              <InputNumber
                min={10}
                max={100}
                precision={0}
                value={healthPercent}
                onChange={(value) => setHealthPercent(value == null ? 100 : Number(value))}
              />
              <p className="tool-help">Bình mới 100%. Khi thiết kế nên lấy 80% (bình cuối tuổi thọ 3–5 năm).</p>
            </label>
          </div>
          <label className="tool-field">
            <span>Cần chạy được bao lâu (phút)</span>
            <InputNumber
              min={1}
              precision={0}
              value={runtimeMinutes}
              placeholder="Không bắt buộc"
              onChange={(value) => setRuntimeMinutes(value == null ? null : Number(value))}
            />
            <p className="tool-help">Nhập mục tiêu để biết mỗi bình cần bao nhiêu Ah.</p>
          </label>
        </section>
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">Nên chọn UPS</div>
            <div className="tool-hero-value">{heroKva}</div>
            {result.ok && (
              <div className="tool-sub">
                Tối thiểu {formatNumber(result.recommendedKVA, 2)} kVA (đã chừa {formatNumber(result.margin)}%),
                làm tròn lên cỡ máy có bán. Tải thực tế {formatNumber(result.totalW)} W ≈ {formatNumber(result.totalVA, 0)} VA.
              </div>
            )}
          </div>
          <Button
            type="primary"
            icon={<FilePdfOutlined />}
            disabled={!result.ok}
            onClick={exportPdf}
          >
            Xuất PDF
          </Button>
        </div>

        {upsBlank && (
          <Alert type="info" showIcon message="Nhập thiết bị và các thông số để tính công suất UPS." />
        )}
        {!upsBlank && !result.ok && <Alert type="warning" showIcon message={result.error} />}

        {result.ok && result.verdict && (
          <Alert
            type={result.verdict.alert}
            showIcon
            message={`UPS đang lắp ${formatNumber(result.existingKva, 2)} kVA: ${result.verdict.label}`}
            description={`${result.verdict.detail} Đang dùng ${formatNumber(result.loadPercent, 1)}% công suất thực.`}
          />
        )}
        {result.ok && result.surgeOk === false && (
          <Alert
            type="error"
            showIcon
            message="UPS đang lắp không chịu nổi lúc motor khởi động"
            description={`Đỉnh khởi động khoảng ${formatNumber(result.peakVA, 0)} VA, vượt mức quá tải ${formatNumber(OVERLOAD_RATIO * 100)}% của máy.`}
          />
        )}
        {result.ok && result.cRate != null && result.cRate > 1 && (
          <Alert
            type="warning"
            showIcon
            message={`Dòng xả mỗi dãy ${formatNumber(result.stringCurrent, 1)} A — gấp ${formatNumber(result.cRate, 1)} lần dung lượng bình`}
            description="Xả quá nhanh làm bình nóng, giảm tuổi thọ và thời gian chạy thực tế có thể ngắn hơn ước tính. Nên dùng bình lớn hơn hoặc thêm dãy."
          />
        )}

        {result.ok && (
          <div className="tool-stats">
            <div className="tool-stat">
              <em>Thiết bị tiêu thụ</em>
              <b>{formatNumber(result.totalW)} W</b>
            </div>
            <div className="tool-stat">
              <em>UPS phải chịu</em>
              <b>{formatNumber(result.totalVA, 1)} VA</b>
            </div>
            {result.surgeRow && (
              <div className="tool-stat">
                <em>Đỉnh khởi động</em>
                <b>{formatNumber(result.peakVA, 0)} VA</b>
              </div>
            )}
            <div className="tool-stat">
              <em>Cỡ tối thiểu</em>
              <b>{formatNumber(result.recommendedKVA, 2)} kVA</b>
            </div>
            <div className="tool-stat">
              <em>Mất điện chạy được</em>
              <b>{result.batteryReady ? formatDuration(result.runtimeHours) : 'Điền bước 3'}</b>
            </div>
            {result.existingKva != null && (
              <div className="tool-stat">
                <em>UPS đang lắp dùng</em>
                <b>{formatNumber(result.loadPercent, 1)}%</b>
              </div>
            )}
          </div>
        )}

        {result.ok && (
          <div className="ups-explain">
            <h3>Vì sao ra số này</h3>
            <ol>
              <li>Cộng Watt mọi thiết bị: <b>{formatNumber(result.totalW)} W</b>.</li>
              <li>
                Đổi sang đơn vị ghi trên UPS: <b>{formatNumber(result.totalVA, 1)} VA</b>.
                {' '}{sizingSummary(result.rows)}.
              </li>
              <li>{sizingLine}</li>
              <li>
                Cộng {formatNumber(result.margin)}% chừa thêm ra <b>{formatNumber(result.recommendedKVA, 2)} kVA</b>,
                {result.standardKVA
                  ? <> làm tròn lên cỡ máy có bán: <b>{formatNumber(result.standardKVA, 1)} kVA</b>.</>
                  : ' vượt 200 kVA — ghép nhiều UPS song song.'}
              </li>
            </ol>

            {result.existingKva != null && (
              <>
                <h3>UPS đang lắp — công suất thực</h3>
                <p>
                  Máy {formatNumber(result.existingKva, 2)} kVA nuôi thực tế khoảng{' '}
                  <b>{formatNumber(result.wattLimit, 0)} W</b> và <b>{formatNumber(result.vaLimit, 0)} VA</b>.
                  Đang gánh {formatNumber(result.wattPercent, 1)}% mức Watt và {formatNumber(result.vaPercent, 1)}% mức VA.
                  Mức cao hơn là <b>{formatNumber(result.loadPercent, 1)}%</b>.
                  {spareWatts != null && (
                    spareWatts >= 0
                      ? ` Còn khoảng ${formatNumber(spareWatts, 0)} W.`
                      : ` Thiếu khoảng ${formatNumber(-spareWatts, 0)} W.`
                  )}
                </p>
              </>
            )}

            <h3>Khi mất điện</h3>
            {result.batteryReady ? (
              <p>
                {formatNumber(seriesCount)} bình {formatNumber(cellVoltage)} V nối tiếp thành dãy {formatNumber(result.bankVoltage)} V,
                {' '}{formatNumber(parallelCount)} dãy, mỗi dãy xả khoảng <b>{formatNumber(result.stringCurrent, 1)} A</b>.
                {' '}Ah trên nhãn đo ở chế độ xả 20 giờ; xả nhanh thế này bình chỉ cho một phần dung lượng,
                nên tải {formatNumber(result.totalW)} W chạy khoảng <b>{formatDuration(result.runtimeHours)}</b>
                {' '}(chia thẳng Wh cho W sẽ ra {formatDuration(result.linearHours)} — quá lạc quan).
              </p>
            ) : (
              <p>Điền đủ điện áp, dung lượng bình, số bình, số dãy và hiệu suất ở bước 3 để ước tính thời gian chạy.</p>
            )}
            {goalLine && <p>{goalLine}</p>}
          </div>
        )}

        <Collapse
          ghost
          items={[{
            key: 'how',
            label: 'Xem công thức',
            children: (
              <ol className="ups-formula">
                <li>VA của thiết bị = W ÷ hệ số công suất (mức cộng thêm hiện dưới ô Loại thiết bị).</li>
                <li>
                  Mốc chọn máy = lớn nhất của: tổng VA · tổng W ÷ hệ số của UPS · đỉnh khởi động motor ÷ {formatNumber(OVERLOAD_RATIO, 1)}.
                  Cộng % chừa thêm rồi làm tròn lên cỡ máy có bán.
                </li>
                <li>Đỉnh khởi động = tổng VA + nhóm motor lớn nhất × (hệ số khởi động − 1).</li>
                <li>Dòng mỗi dãy I = W ÷ (điện áp dãy × hiệu suất × số dãy).</li>
                <li>Giờ chạy (Peukert) = 20 × (Ah × % còn lại ÷ (I × 20))^k; k = 1,2 bình AGM · 1,15 GEL · 1,05 Lithium.</li>
                <li>Kết quả là ước tính ở 25 °C. Nên thử thực tế bằng cách cắt điện lưới khi nghiệm thu.</li>
              </ol>
            ),
          }]}
        />
      </div>
    </div>
  )
}
