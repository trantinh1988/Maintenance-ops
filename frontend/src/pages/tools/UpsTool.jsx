import { useEffect, useMemo, useRef, useState } from 'react'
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
import { calcUps, formatDuration, formatNumber } from './upsMath'

function readUpsInitial() {
  return sanitizeUpsDraft(readToolDraft(useAuthStore.getState().user?.id, 'ups'))
}

function nextRowId(rows) {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

const EMPTY_LOAD = { id: 1, name: '', qty: null, watts: null, pf: null, kind: '' }

const DEVICE_GROUPS = [
  {
    label: 'Đúng bằng số Watt',
    types: [
      { value: 'camera', pf: 1, label: 'Camera', note: 'UPS chịu đúng bằng số Watt trên adapter hoặc nhãn.' },
      { value: 'light', pf: 1, label: 'Đèn', note: 'UPS chịu đúng bằng số Watt trên nhãn đèn.' },
    ],
  },
  {
    label: 'Tủ điện tử — thêm khoảng 11%',
    types: [
      { value: 'network', pf: 0.9, label: 'Switch, thiết bị mạng', note: 'UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'nvr', pf: 0.9, label: 'Đầu ghi, màn hình', note: 'UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'fire', pf: 0.9, label: 'Báo cháy', note: 'Tủ báo cháy và module. UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'alarm', pf: 0.9, label: 'Báo động, chống đột nhập', note: 'Trung tâm báo động. UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'access', pf: 0.9, label: 'Kiểm soát ra vào', note: 'Bộ điều khiển và đầu đọc. UPS phải chịu thêm khoảng 11% so với số Watt.' },
      { value: 'audio', pf: 0.9, label: 'Âm thanh', note: 'Lấy công suất tiêu thụ của ampli, không lấy công suất loa. UPS phải chịu thêm khoảng 11%.' },
      { value: 'eas', pf: 0.9, label: 'Cổng từ', note: 'Cổng từ, cổng dò kim loại. UPS phải chịu thêm khoảng 11% so với số Watt.' },
    ],
  },
  {
    label: 'Máy tính và motor — thêm 25%',
    types: [
      { value: 'server', pf: 0.8, label: 'Máy chủ, máy tính', note: 'UPS phải chịu thêm 25% so với số Watt.' },
      { value: 'door', pf: 0.8, label: 'Cổng, cửa tự động', note: 'Motor lúc mở cửa kéo dòng cao hơn số Watt trên nhãn. UPS phải chịu thêm 25%.' },
      { value: 'barrier', pf: 0.8, label: 'Barrier, barie', note: 'Motor barie. UPS phải chịu thêm 25% so với số Watt trên nhãn.' },
      { value: 'parking', pf: 0.8, label: 'Bãi xe', note: 'Máy giữ xe, barie bãi xe. UPS phải chịu thêm 25% so với số Watt.' },
      { value: 'pump', pf: 0.8, label: 'PCCC, bơm', note: 'Motor bơm lúc khởi động kéo dòng mạnh. UPS phải chịu thêm 25%, và nên chừa thêm ở bước 2.' },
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
  { value: 0.9, label: 'Máy 1 kVA nuôi khoảng 900 W' },
  { value: 0.8, label: 'Máy 1 kVA nuôi khoảng 800 W' },
]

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
  const holdRuntime = useRef(initial?.runtimeMinutes != null)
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
  })

  const result = useMemo(() => calcUps({
    loads,
    marginPercent,
    upsKva,
    upsPowerFactor,
    runtimeMinutes,
    battery: { cellVoltage, cellAmpHours, seriesCount, parallelCount, efficiencyPercent },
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
  ])

  const updateLoad = (id, patch) => {
    setLoads((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const estimatedMinutes = result.ok && result.runtimeHours != null
    ? Math.max(1, Math.round(result.runtimeHours * 60))
    : null

  useEffect(() => {
    if (estimatedMinutes == null) return
    if (holdRuntime.current) {
      holdRuntime.current = false
      return
    }
    setRuntimeMinutes(estimatedMinutes)
  }, [estimatedMinutes])

  const exportPdf = () => {
    if (!result.ok) return
    const summary = [
      { label: 'Thiết bị tiêu thụ', value: `${formatNumber(result.totalW)} W` },
      { label: 'UPS phải chịu', value: `${formatNumber(result.totalVA, 1)} VA` },
      { label: 'Chừa thêm', value: `${formatNumber(result.margin)}%` },
      {
        label: result.existingKva != null ? 'Tải chỉ cần máy từ' : 'Nên chọn UPS từ',
        value: `${formatNumber(result.recommendedKVA, 2)} kVA`,
      },
    ]
    if (result.existingKva != null) {
      summary.unshift(
        { label: 'UPS đang lắp', value: `${formatNumber(result.existingKva, 2)} kVA` },
      )
      summary.push(
        { label: 'Công suất thực', value: `${formatNumber(result.wattLimit, 0)} W và ${formatNumber(result.vaLimit, 0)} VA` },
        { label: 'Mức đang dùng', value: `${formatNumber(result.loadPercent, 1)}% (${formatNumber(result.totalW)} W)` },
        { label: 'Nhận xét', value: result.verdict?.label || '—' },
      )
    }
    if (result.runtimeHours != null) {
      summary.push({ label: 'Chạy khi mất điện', value: formatDuration(result.runtimeHours) })
    }
    if (result.requiredAh != null) {
      summary.push({
        label: `Mỗi bình cần để chạy ${formatNumber(result.minutes)} phút`,
        value: `${formatNumber(result.requiredAh, 1)} Ah`,
      })
    }

    const batteryRows = [
      { label: 'Điện áp mỗi bình', value: cellVoltage ? `${formatNumber(cellVoltage)} V` : '—' },
      { label: 'Dung lượng mỗi bình', value: cellAmpHours ? `${formatNumber(cellAmpHours)} Ah` : '—' },
      { label: 'Số bình nối tiếp trong một dãy', value: seriesCount ? formatNumber(seriesCount) : '—' },
      { label: 'Điện áp một dãy', value: result.bankVoltage ? `${formatNumber(result.bankVoltage)} V` : '—' },
      { label: 'Số dãy giống nhau', value: parallelCount ? formatNumber(parallelCount) : '—' },
      { label: 'Hiệu suất khi chạy ắc quy', value: efficiencyPercent == null ? '—' : `${formatNumber(efficiencyPercent)}%` },
    ]

    const printed = openToolReport({
      title: 'Báo cáo công suất UPS',
      preparedBy,
      sections: [
        { type: 'pairs', heading: 'Kết quả', rows: summary },
        result.verdict ? { type: 'note', text: result.verdict.detail } : null,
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
          text: 'Mỗi hệ thống có mức UPS phải chịu thêm riêng, ghi cạnh loại thiết bị. Cộng mức đó vào số Watt để ra VA. Sau đó cộng phần trăm chừa thêm để ra cỡ máy nên chọn. Nếu UPS nuôi ít Watt hơn số kVA trên nhãn, lấy mức cao hơn. Giờ chạy = (điện áp một dãy × Ah mỗi bình × số dãy × hiệu suất) / tổng Watt. Nối tiếp cộng điện áp, không cộng Ah.',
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
    if (!result.ok || result.requiredAh == null || estimatedMinutes == null) return null
    if (Math.abs(result.minutes - estimatedMinutes) <= 1) return null
    const need = `${formatNumber(result.requiredAh, 1)} Ah`
    const goal = `${formatNumber(result.minutes)} phút`
    if (!(cellAmpHours > 0)) {
      return `Để chạy đủ ${goal}, mỗi bình cần khoảng ${need}.`
    }
    if (cellAmpHours + 0.05 >= result.requiredAh) {
      return `Để chạy đủ ${goal}, mỗi bình chỉ cần khoảng ${need}. Bình ${formatNumber(cellAmpHours)} Ah đang đáp ứng.`
    }
    return `Để chạy đủ ${goal}, mỗi bình cần khoảng ${need}. Bình ${formatNumber(cellAmpHours)} Ah chưa đủ — hãy dùng bình lớn hơn hoặc thêm một dãy giống hệt.`
  })()

  return (
    <div className="tool-layout ups-layout">
      <div className="tool-form">
        <section className="tool-step">
          <h3>1. Thiết bị UPS đang nuôi</h3>
          <p className="tool-hint">
            Lấy số Watt trên nhãn từng thiết bị, rồi chọn đúng hệ: camera, báo cháy, cổng cửa, âm thanh, barrier...
            Dòng chữ dưới ô loại thiết bị cho biết UPS phải chịu thêm bao nhiêu.
          </p>
          <div className="load-list">
            {loads.map((row) => {
              const kind = typeOf(row)
              const va = (() => {
                const qty = Number(row.qty)
                const watts = Number(row.watts)
                const pf = Number(row.pf)
                if (!(qty > 0) || !(watts > 0) || !(pf > 0) || pf > 1) return null
                return (qty * watts) / pf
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
                    {kind && kind !== 'custom' && (
                      <p className="tool-help">{DEVICE_TYPES.find((item) => item.value === kind)?.note}</p>
                    )}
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
                      <p className="tool-help">0% là lấy đúng số Watt. Không thấy hệ phù hợp thì nhập phần trăm UPS phải chịu thêm.</p>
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
                          {' '}— {upliftPhrase(row.pf)}.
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
              Xem trên nhãn: nếu máy 3 kVA chỉ ghi khoảng 2.400 W thì chọn 800 W mỗi kVA.
              Không thấy số Watt thì chọn 1.000 W mỗi kVA.
            </p>
          </label>
        </section>

        <section className="tool-step">
          <h3>3. Ắc quy — chạy bao lâu khi mất điện</h3>
          <p className="tool-hint">
            Nhìn số in trên bình. Bình phổ biến là 12 V. Nối tiếp để đủ điện áp UPS
            (4 bình 12 V thành 48 V). Có một hàng bình thì số dãy là 1.
          </p>
          <div className="tool-pair">
            <label className="tool-field">
              <span>Điện áp mỗi bình (V)</span>
              <InputNumber min={1} value={cellVoltage} onChange={setCellVoltage} />
            </label>
            <label className="tool-field">
              <span>Dung lượng mỗi bình (Ah)</span>
              <InputNumber min={1} value={cellAmpHours} onChange={setCellAmpHours} />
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
              <p className="tool-help">Thêm một dãy giống hệt thì thời gian chạy tăng gần gấp đôi.</p>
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
                onChange={setEfficiencyPercent}
              />
              <p className="tool-help">Phần năng lượng bình thành điện 220 V. Phần còn lại mất nhiệt. Không rõ thì để 90.</p>
            </label>
            <label className="tool-field">
              <span>Thời gian backup (phút)</span>
              <InputNumber
                min={1}
                precision={0}
                value={runtimeMinutes}
                onChange={(value) => setRuntimeMinutes(value == null ? null : Number(value))}
              />
              <p className="tool-help">
                {result.ok && result.batteryReady
                  ? `Theo tải và ắc quy hiện tại: ${formatDuration(result.runtimeHours)}. Đổi thiết bị, điện áp, Ah, số bình, số dãy hoặc hiệu suất thì số phút này cập nhật theo. Sửa tay nếu muốn tính bình cho một mục tiêu khác.`
                  : 'Điền thiết bị và ắc quy để có thời gian backup.'}
                {' '}Đổi kVA của UPS không đổi số phút này.
              </p>
            </label>
          </div>
        </section>
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">
              {result.ok && result.existingKva != null ? 'UPS đang lắp' : 'Nên chọn UPS từ'}
            </div>
            <div className="tool-hero-value">
              {!result.ok && 'Chưa có kết quả'}
              {result.ok && result.existingKva != null && `${formatNumber(result.existingKva, 2)} kVA`}
              {result.ok && result.existingKva == null && `${formatNumber(result.recommendedKVA, 2)} kVA`}
            </div>
            {result.ok && result.existingKva != null && (
              <div className="tool-sub">
                Đang dùng {formatNumber(result.loadPercent, 1)}% công suất thực
                ({formatNumber(result.totalW)} W / {formatNumber(result.wattLimit, 0)} W).
                Tải này chỉ cần máy từ {formatNumber(result.recommendedKVA, 2)} kVA.
              </div>
            )}
            {result.ok && result.existingKva == null && (
              <div className="tool-sub">
                Đã chừa thêm {formatNumber(result.margin)}%. Tải thực tế là {formatNumber(result.totalW)} W,
                tương đương {formatNumber(result.totalVA, 1)} VA.
                Điền kVA máy đang lắp nếu muốn so với UPS hiện có.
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
            message={result.verdict.label}
            description={result.verdict.detail}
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
            <div className="tool-stat">
              <em>{result.existingKva != null ? 'Tải chỉ cần từ' : 'Nên chọn từ'}</em>
              <b>{formatNumber(result.recommendedKVA, 2)} kVA</b>
            </div>
            <div className="tool-stat">
              <em>Mất điện chạy được</em>
              <b>{result.batteryReady ? formatDuration(result.runtimeHours) : 'Điền bước 3'}</b>
            </div>
            {result.existingKva != null && (
              <>
                <div className="tool-stat">
                  <em>Công suất thực</em>
                  <b>{formatNumber(result.wattLimit, 0)} W</b>
                </div>
                <div className="tool-stat">
                  <em>Đang dùng</em>
                  <b>{formatNumber(result.loadPercent, 1)}%</b>
                </div>
              </>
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
              <li>
                {result.sizingBy === 'watt'
                  ? `UPS loại này nuôi ít Watt hơn số kVA ghi ngoài máy, nên phải nâng mốc lên ${formatNumber(result.wattLimitedVA, 0)} VA trước khi chừa thêm.`
                  : `Số Watt hiện tại vẫn nằm trong khả năng của UPS. Mốc để chọn máy là ${formatNumber(result.totalVA, 1)} VA.`}
              </li>
              <li>
                Cộng {formatNumber(result.margin)}% chừa thêm, tải này chỉ cần máy từ{' '}
                <b>{formatNumber(result.recommendedKVA, 2)} kVA</b>.
                {result.existingKva != null && (
                  <> Máy đang lắp là {formatNumber(result.existingKva, 2)} kVA, số này không bị thay bằng cỡ tối thiểu.</>
                )}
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
                {formatNumber(seriesCount)} bình {formatNumber(cellVoltage)} V nối tiếp thành một dãy {formatNumber(result.bankVoltage)} V,
                mỗi bình {formatNumber(cellAmpHours)} Ah, {formatNumber(parallelCount)} dãy,
                hiệu suất {formatNumber(efficiencyPercent)}%.
                Năng lượng dùng được khoảng <b>{formatNumber(result.usableWh, 0)} Wh</b>,
                nên tải {formatNumber(result.totalW)} W chạy khoảng <b>{formatDuration(result.runtimeHours)}</b>.
              </p>
            ) : (
              <p>Điền đủ điện áp, dung lượng bình và số bình ở bước 3 để ước tính thời gian chạy.</p>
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
                <li>Mỗi hệ có mức cộng thêm riêng, hiện dưới ô Loại thiết bị. Cộng mức đó vào số Watt để ra VA ghi trên UPS.</li>
                <li>Cỡ nên chọn = số VA đó, cộng thêm phần trăm chừa. Nếu UPS nuôi ít Watt hơn số kVA trên nhãn, lấy mức cao hơn rồi mới cộng phần chừa.</li>
                <li>Nối tiếp bình thì cộng điện áp, dung lượng Ah giữ nguyên. Thêm một dãy giống hệt thì nhân Ah.</li>
                <li>Giờ chạy ≈ (điện áp một dãy × Ah mỗi bình × số dãy × hiệu suất) / tổng Watt.</li>
              </ol>
            ),
          }]}
        />
      </div>
    </div>
  )
}
