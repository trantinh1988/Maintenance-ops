import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Input,
  InputNumber,
  Segmented,
  Select,
  Table,
  message,
} from 'antd'
import {
  CloudDownloadOutlined,
  CloudServerOutlined,
  DeleteOutlined,
  FilePdfOutlined,
  GlobalOutlined,
  PlusOutlined,
  SwapOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft, sanitizeBandwidthDraft } from '../../utils/toolDraft'
import {
  BYTE_UNITS,
  CAMERA_CODECS,
  CAMERA_RESOLUTIONS,
  DATA_UNITS,
  DISK_SIZES_TB,
  RATE_UNITS,
  STORAGE_RESERVE,
  VIEW_PERIODS,
  calcCamera,
  calcConvert,
  calcDownload,
  calcHosting,
  calcWebsite,
  formatQuantity,
  peakBitrate,
  suggestedBitrate,
} from './bandwidthMath'
import { openToolReport } from './exportToolReport'
import { useSaveToolDraft } from './useToolDraft'

const MODE_HINT = {
  camera: 'Tính băng thông camera về đầu ghi và dung lượng ổ cứng để lưu đủ số ngày. Bitrate gợi ý theo độ phân giải và chuẩn nén, sửa được theo cấu hình thực tế.',
  convert: 'Đổi một lượng dữ liệu giữa bit, byte, hệ thập phân (KB = 1.000 B) và nhị phân (KiB = 1.024 B — Windows, đầu ghi dùng hệ này).',
  download: 'Ước lượng thời gian tải lên hoặc tải xuống từ dung lượng tệp và tốc độ đường truyền.',
  website: 'Ước lượng băng thông website từ lượt xem, dung lượng trang và hệ số dự phòng. Một tháng tính 30,4375 ngày.',
  hosting: 'Đổi lượng dùng trong tháng sang tốc độ đường truyền, hoặc ngược lại. Nhập một trong hai ô.',
}

const MODES = [
  { value: 'camera', label: 'Camera', icon: <VideoCameraOutlined /> },
  { value: 'convert', label: 'Đổi đơn vị', icon: <SwapOutlined /> },
  { value: 'download', label: 'Thời gian tải', icon: <CloudDownloadOutlined /> },
  { value: 'website', label: 'Website', icon: <GlobalOutlined /> },
  { value: 'hosting', label: 'Hosting', icon: <CloudServerOutlined /> },
]

const DEFAULT_CAMERA_GROUP = { id: 1, name: '', count: null, resolution: '2mp', codec: 'h265', bitrate: null }

function nextRowId(rows) {
  return rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1
}

function readInitial() {
  return sanitizeBandwidthDraft(readToolDraft(useAuthStore.getState().user?.id, 'bandwidth'))
}

function AmountField({ label, value, onChange, placeholder, addon }) {
  return (
    <label className="tool-field">
      <span>{label}</span>
      <div className="bandwidth-amount">
        <InputNumber
          className="bandwidth-number"
          min={0}
          value={value}
          placeholder={placeholder}
          onChange={(next) => onChange(next == null ? null : Number(next))}
        />
        {addon}
      </div>
    </label>
  )
}

function UnitSelect({ value, onChange, options }) {
  return (
    <select
      className="bandwidth-unit"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((item) => (
        <option key={item.value} value={item.value}>{item.label}</option>
      ))}
    </select>
  )
}

function FactList({ rows }) {
  return (
    <div className="subnet-facts">
      {rows.map((row) => (
        <div className="subnet-fact" key={row.label}>
          <em>{row.label}</em>
          <b>{row.value}</b>
        </div>
      ))}
    </div>
  )
}

export default function BandwidthTool() {
  const preparedBy = useAuthStore((state) => state.user?.full_name || state.user?.username || '')
  const [initial] = useState(readInitial)
  const [mode, setMode] = useState(initial?.mode ?? 'camera')
  const [camGroups, setCamGroups] = useState(initial?.camera?.groups ?? [DEFAULT_CAMERA_GROUP])
  const [camDays, setCamDays] = useState(initial?.camera?.days ?? 30)
  const [camHours, setCamHours] = useState(initial?.camera?.hoursPerDay ?? 24)
  const [camMotion, setCamMotion] = useState(initial?.camera?.motionPercent ?? 100)
  const [camDisk, setCamDisk] = useState(initial?.camera?.diskTb ?? 4)
  const [amount, setAmount] = useState(initial?.amount ?? null)
  const [amountUnit, setAmountUnit] = useState(initial?.amountUnit ?? 'MB')
  const [fileSize, setFileSize] = useState(initial?.fileSize ?? null)
  const [fileUnit, setFileUnit] = useState(initial?.fileUnit ?? 'MB')
  const [rate, setRate] = useState(initial?.rate ?? null)
  const [rateUnit, setRateUnit] = useState(initial?.rateUnit ?? 'mb')
  const [views, setViews] = useState(initial?.views ?? null)
  const [viewPeriod, setViewPeriod] = useState(initial?.viewPeriod ?? 'day')
  const [pageSize, setPageSize] = useState(initial?.pageSize ?? null)
  const [pageUnit, setPageUnit] = useState(initial?.pageUnit ?? 'KB')
  const [factor, setFactor] = useState(initial?.factor ?? null)
  const [usage, setUsage] = useState(initial?.usage ?? null)
  const [usageUnit, setUsageUnit] = useState(initial?.usageUnit ?? 'GB')
  const [hostRate, setHostRate] = useState(initial?.hostRate ?? null)
  const [hostRateUnit, setHostRateUnit] = useState(initial?.hostRateUnit ?? 'mb')
  const [hostingSource, setHostingSource] = useState(initial?.hostingSource ?? 'usage')

  useSaveToolDraft('bandwidth', {
    mode, amount, amountUnit, fileSize, fileUnit, rate, rateUnit,
    views, viewPeriod, pageSize, pageUnit, factor,
    usage, usageUnit, hostRate, hostRateUnit, hostingSource,
    camera: { groups: camGroups, days: camDays, hoursPerDay: camHours, motionPercent: camMotion, diskTb: camDisk },
  })

  const result = useMemo(() => {
    if (mode === 'camera') {
      return calcCamera({
        groups: camGroups, days: camDays, hoursPerDay: camHours, motionPercent: camMotion, diskTb: camDisk,
      })
    }
    if (mode === 'convert') return calcConvert(amount, amountUnit)
    if (mode === 'download') return calcDownload(fileSize, fileUnit, rate, rateUnit)
    if (mode === 'website') return calcWebsite(views, viewPeriod, pageSize, pageUnit, factor)
    const source = hostingSource === 'rate' || (usage == null && hostRate != null) ? 'rate' : 'usage'
    if (usage == null && hostRate == null) {
      return { ok: false, error: 'Nhập lượng dùng trong tháng hoặc băng thông.' }
    }
    return calcHosting({ usage, usageUnit, rate: hostRate, rateUnit: hostRateUnit, source })
  }, [
    mode, amount, amountUnit, fileSize, fileUnit, rate, rateUnit,
    views, viewPeriod, pageSize, pageUnit, factor,
    usage, usageUnit, hostRate, hostRateUnit, hostingSource,
    camGroups, camDays, camHours, camMotion, camDisk,
  ])

  const updateGroup = (id, patch) => {
    setCamGroups((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  const blank = (mode === 'camera' && camGroups.every((row) => row.count == null))
    || (mode === 'convert' && amount == null)
    || (mode === 'download' && fileSize == null && rate == null)
    || (mode === 'website' && views == null && pageSize == null && factor == null)
    || (mode === 'hosting' && usage == null && hostRate == null)

  const clearForm = () => {
    if (mode === 'camera') setCamGroups([DEFAULT_CAMERA_GROUP])
    if (mode === 'convert') setAmount(null)
    if (mode === 'download') {
      setFileSize(null)
      setRate(null)
    }
    if (mode === 'website') {
      setViews(null)
      setPageSize(null)
      setFactor(null)
    }
    if (mode === 'hosting') {
      setUsage(null)
      setHostRate(null)
      setHostingSource('usage')
    }
  }

  const factRows = () => {
    if (!result.ok) return []
    if (result.kind === 'convert') {
      return result.rows.map((row) => ({
        label: row.label,
        value: formatQuantity(row.value),
      }))
    }
    if (result.kind === 'camera') {
      return [
        { label: 'Số camera', value: formatQuantity(result.cameraCount) },
        ...(result.hasSmart
          ? [
            { label: 'Băng thông đỉnh về đầu ghi (tính mạng)', value: `${formatQuantity(Math.round(result.totalMbps * 10) / 10)} Mbps` },
            { label: 'Bitrate trung bình (tính ổ cứng)', value: `${formatQuantity(Math.round(result.avgMbps * 10) / 10)} Mbps` },
          ]
          : [{ label: 'Băng thông ghi về đầu ghi', value: `${formatQuantity(Math.round(result.totalMbps * 10) / 10)} Mbps` }]),
        { label: 'Đường uplink switch → đầu ghi', value: result.uplink },
        { label: 'Dữ liệu mỗi ngày', value: `${formatQuantity(Math.round(result.perDayGb))} GB` },
        { label: `Lưu ${formatQuantity(result.days)} ngày`, value: `${formatQuantity(Math.round(result.storageTb * 100) / 100)} TB` },
        { label: `Cần ổ cứng (+${STORAGE_RESERVE * 100}% dự phòng)`, value: `${formatQuantity(Math.round(result.neededTb * 100) / 100)} TB` },
        {
          label: 'Số ổ cứng',
          value: result.diskCount != null ? `${formatQuantity(result.diskCount)} ổ ${formatQuantity(result.diskTb)} TB` : '—',
        },
      ]
    }
    if (result.kind === 'download') {
      return [
        { label: 'Dung lượng tệp', value: result.file },
        { label: 'Băng thông', value: result.rate },
        { label: 'Thời gian lý thuyết', value: result.duration },
        { label: 'Thời gian thực tế (≈ 90% tốc độ)', value: result.realDuration },
      ]
    }
    if (result.kind === 'website') {
      const rows = [
        { label: 'Lượt xem', value: result.views },
        { label: 'Dung lượng trang', value: result.page },
        { label: 'Hệ số dự phòng', value: formatQuantity(result.factor) },
        {
          label: result.showReserved ? 'Băng thông thực tế' : 'Băng thông cần',
          value: `${formatQuantity(result.actual.mbit)} Mbit/s`,
        },
        {
          label: result.showReserved ? 'Lượng dùng thực tế' : 'Lượng dùng mỗi tháng',
          value: `${formatQuantity(result.actual.gbMonth)} GB/tháng`,
        },
      ]
      if (result.showReserved) {
        rows.push(
          { label: 'Băng thông sau dự phòng', value: `${formatQuantity(result.reserved.mbit)} Mbit/s` },
          { label: 'Lượng dùng sau dự phòng', value: `${formatQuantity(result.reserved.gbMonth)} GB/tháng` },
        )
      }
      return rows
    }
    return [{ label: 'Kết quả', value: result.headline }]
  }

  const exportPdf = () => {
    if (!result.ok) return
    const heading = {
      camera: 'Băng thông và lưu trữ camera',
      convert: 'Đổi đơn vị dữ liệu',
      download: 'Thời gian tải',
      website: 'Băng thông website',
      hosting: 'Băng thông hosting',
    }[result.kind]
    const printed = openToolReport({
      title: 'Báo cáo tính băng thông',
      preparedBy,
      sections: [
        { type: 'pairs', heading, rows: factRows() },
        ...(result.kind === 'camera'
          ? [{
            type: 'table',
            heading: 'Các nhóm camera',
            columns: [
              { key: 'name', label: 'Nhóm' },
              { key: 'count', label: 'Số camera' },
              { key: 'resolution', label: 'Độ phân giải' },
              { key: 'codec', label: 'Chuẩn nén' },
              { key: 'bitrate', label: 'Mbps TB / camera' },
              { key: 'peak', label: 'Mbps đỉnh / camera' },
              { key: 'mbps', label: 'Tổng Mbps TB' },
            ],
            rows: result.rows.map((row) => ({
              ...row,
              count: formatQuantity(row.count),
              bitrate: formatQuantity(row.bitrate),
              peak: formatQuantity(row.peak),
              mbps: formatQuantity(row.mbps),
            })),
          }, {
            type: 'note',
            text: `Ghi ${formatQuantity(result.hours)} giờ/ngày, ${formatQuantity(result.motion)}% thời gian có ghi. Ổ cứng tính theo bitrate trung bình, mạng tính theo bitrate đỉnh.${result.hasSmart ? ' H.265+ chỉ tiết kiệm nhiều khi cảnh ít chuyển động; cảnh đông người, đường phố thì bitrate gần bằng H.265.' : ''} Nên xem bitrate thực trên đầu ghi sau vài ngày chạy để chỉnh lại.`,
          }]
          : []),
      ],
    })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  let hero = 'Chưa có kết quả'
  let sub = ''
  if (result.ok && result.kind === 'camera') {
    hero = result.diskCount != null
      ? `${formatQuantity(result.diskCount)} ổ ${formatQuantity(result.diskTb)} TB`
      : `${formatQuantity(Math.round(result.neededTb * 100) / 100)} TB`
    sub = `${formatQuantity(result.cameraCount)} camera · ${formatQuantity(Math.round(result.totalMbps * 10) / 10)} Mbps · cần ${formatQuantity(Math.round(result.neededTb * 100) / 100)} TB cho ${formatQuantity(result.days)} ngày`
  } else if (result.ok && result.kind === 'convert') {
    hero = result.entered
    sub = 'Quy đổi sang các đơn vị còn lại'
  } else if (result.ok && result.kind === 'download') {
    hero = result.realDuration
    sub = `${result.file} qua ${result.rate} — lý thuyết ${result.duration}`
  } else if (result.ok && result.kind === 'website') {
    const shown = result.showReserved ? result.reserved : result.actual
    hero = `${formatQuantity(shown.mbit)} Mbit/s`
    sub = `${formatQuantity(shown.gbMonth)} GB mỗi tháng`
  } else if (result.ok && result.kind === 'hosting') {
    hero = result.headline
    sub = result.detail
  }

  return (
    <div className="tool-layout">
      <div className="tool-form">
        {/* 5 chế độ không vừa một dòng trong cột 400px → lưới nút tự xuống dòng, luôn đủ chữ. */}
        <div className="tool-mode-grid" role="radiogroup" aria-label="Chế độ tính">
          {MODES.map((item) => (
            <Button
              key={item.value}
              role="radio"
              aria-checked={mode === item.value}
              type={mode === item.value ? 'primary' : 'default'}
              icon={item.icon}
              onClick={() => setMode(item.value)}
            >
              {item.label}
            </Button>
          ))}
        </div>
        <p className="tool-hint">{MODE_HINT[mode]}</p>

        {mode === 'camera' && (
          <>
            <div className="load-list">
              {camGroups.map((row) => (
                <div className="load-card" key={row.id}>
                  <div className="load-card-top">
                    <Input
                      value={row.name}
                      placeholder="Tên nhóm, ví dụ Camera hành lang"
                      onChange={(event) => updateGroup(row.id, { name: event.target.value })}
                    />
                    <Button
                      type="text"
                      danger
                      icon={<DeleteOutlined />}
                      disabled={camGroups.length === 1}
                      onClick={() => setCamGroups((rows) => rows.filter((item) => item.id !== row.id))}
                      aria-label="Xóa nhóm"
                    />
                  </div>
                  <div className="tool-pair">
                    <label className="tool-field">
                      <span>Số camera</span>
                      <InputNumber
                        min={1}
                        precision={0}
                        value={row.count}
                        onChange={(value) => updateGroup(row.id, { count: value })}
                      />
                    </label>
                    <label className="tool-field">
                      <span>Độ phân giải</span>
                      <Select
                        value={row.resolution}
                        options={CAMERA_RESOLUTIONS.map((item) => ({ value: item.value, label: item.label }))}
                        onChange={(value) => updateGroup(row.id, { resolution: value, bitrate: null })}
                      />
                    </label>
                  </div>
                  <label className="tool-field">
                    <span>Chuẩn nén</span>
                    <Segmented
                      block
                      value={row.codec}
                      options={CAMERA_CODECS}
                      onChange={(value) => updateGroup(row.id, { codec: value, bitrate: null })}
                    />
                  </label>
                  <label className="tool-field">
                    <span>{row.codec === 'h265plus' ? 'Bitrate trung bình (Mbps)' : 'Bitrate mỗi camera (Mbps)'}</span>
                    <InputNumber
                      min={0.1}
                      step={0.5}
                      value={row.bitrate ?? suggestedBitrate(row.resolution, row.codec)}
                      onChange={(value) => updateGroup(row.id, { bitrate: value })}
                    />
                    {row.codec === 'h265plus' && (
                      <p className="tool-help">
                        Đỉnh khi có chuyển động ≈ {formatQuantity(peakBitrate(
                          row.resolution,
                          row.codec,
                          Number(row.bitrate ?? suggestedBitrate(row.resolution, row.codec)) || 0,
                        ))} Mbps — dùng để tính mạng.
                      </p>
                    )}
                  </label>
                </div>
              ))}
              <Button
                className="tool-add"
                type="link"
                icon={<PlusOutlined />}
                onClick={() => setCamGroups((rows) => [...rows, { ...DEFAULT_CAMERA_GROUP, id: nextRowId(rows) }])}
              >
                Thêm nhóm camera
              </Button>
            </div>
            <div className="tool-pair">
              <label className="tool-field">
                <span>Số ngày cần lưu</span>
                <InputNumber min={1} precision={0} value={camDays} onChange={setCamDays} />
              </label>
              <label className="tool-field">
                <span>Ổ cứng định dùng</span>
                <Select
                  value={camDisk}
                  options={DISK_SIZES_TB.map((size) => ({ value: size, label: `${size} TB` }))}
                  onChange={setCamDisk}
                />
              </label>
            </div>
            <div className="tool-pair">
              <label className="tool-field">
                <span>Giờ ghi mỗi ngày</span>
                <InputNumber min={1} max={24} precision={0} value={camHours} onChange={setCamHours} />
              </label>
              <label className="tool-field">
                <span>Thời gian có ghi (%)</span>
                <InputNumber min={1} max={100} precision={0} value={camMotion} onChange={setCamMotion} />
              </label>
            </div>
            <p className="tool-help">
              Ghi liên tục = 24 giờ, 100%. Ghi theo chuyển động thường chỉ 30–50% thời gian — nhưng nên tính 100% khi
              hợp đồng yêu cầu lưu đủ ngày.
            </p>
          </>
        )}

        {mode === 'convert' && (
          <AmountField
            label="Số lượng"
            value={amount}
            placeholder="Ví dụ: 500"
            onChange={setAmount}
            addon={<UnitSelect value={amountUnit} onChange={setAmountUnit} options={DATA_UNITS} />}
          />
        )}

        {mode === 'download' && (
          <>
            <AmountField
              label="Dung lượng tệp"
              value={fileSize}
              placeholder="Ví dụ: 500"
              onChange={setFileSize}
              addon={<UnitSelect value={fileUnit} onChange={setFileUnit} options={BYTE_UNITS} />}
            />
            <AmountField
              label="Băng thông"
              value={rate}
              placeholder="Ví dụ: 5"
              onChange={setRate}
              addon={<UnitSelect value={rateUnit} onChange={setRateUnit} options={RATE_UNITS} />}
            />
          </>
        )}

        {mode === 'website' && (
          <>
            <AmountField
              label="Lượt xem"
              value={views}
              placeholder="Ví dụ: 5000"
              onChange={setViews}
              addon={<UnitSelect value={viewPeriod} onChange={setViewPeriod} options={VIEW_PERIODS} />}
            />
            <AmountField
              label="Dung lượng trung bình mỗi trang"
              value={pageSize}
              placeholder="Ví dụ: 500"
              onChange={setPageSize}
              addon={<UnitSelect value={pageUnit} onChange={setPageUnit} options={BYTE_UNITS} />}
            />
            <label className="tool-field">
              <span>Hệ số dự phòng</span>
              <InputNumber
                min={0}
                value={factor}
                placeholder="Ví dụ: 2"
                onChange={(next) => setFactor(next == null ? null : Number(next))}
                style={{ width: '100%' }}
              />
            </label>
            <p className="tool-help">Hệ số 2 nghĩa là chừa gấp đôi lưu lượng thực, gồm bot và kết nối phát sinh.</p>
          </>
        )}

        {mode === 'hosting' && (
          <>
            <AmountField
              label="Lượng dùng mỗi tháng"
              value={usage}
              placeholder="Ví dụ: 1000"
              onChange={(next) => {
                setUsage(next)
                setHostingSource('usage')
              }}
              addon={<UnitSelect value={usageUnit} onChange={setUsageUnit} options={BYTE_UNITS} />}
            />
            <p className="tool-hint">tương đương</p>
            <AmountField
              label="Băng thông"
              value={hostRate}
              placeholder="Ví dụ: 100"
              onChange={(next) => {
                setHostRate(next)
                setHostingSource('rate')
              }}
              addon={<UnitSelect value={hostRateUnit} onChange={setHostRateUnit} options={RATE_UNITS} />}
            />
          </>
        )}

        <Button className="tool-clear" onClick={clearForm}>Xóa dữ liệu nhập</Button>
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">Kết quả</div>
            <div className="tool-hero-value">{hero}</div>
            {sub && <div className="tool-sub">{sub}</div>}
          </div>
          <Button type="primary" icon={<FilePdfOutlined />} disabled={!result.ok} onClick={exportPdf}>
            Xuất PDF
          </Button>
        </div>

        {blank && <Alert type="info" showIcon message="Nhập thông số để xem kết quả." />}
        {!blank && !result.ok && <Alert type="warning" showIcon message={result.error} />}
        {result.ok && <FactList rows={factRows()} />}
        {result.ok && result.kind === 'camera' && result.rows.length > 1 && (
          <Table
            size="small"
            rowKey="name"
            pagination={false}
            dataSource={result.rows}
            scroll={{ x: 520 }}
            columns={[
              { title: 'Nhóm', dataIndex: 'name' },
              { title: 'Camera', dataIndex: 'count', align: 'right', render: formatQuantity },
              { title: 'Chuẩn nén', dataIndex: 'codec' },
              { title: 'Mbps TB/cam', dataIndex: 'bitrate', align: 'right', render: formatQuantity },
              { title: 'Mbps đỉnh/cam', dataIndex: 'peak', align: 'right', render: formatQuantity },
              { title: 'Tổng Mbps TB', dataIndex: 'mbps', align: 'right', render: formatQuantity },
            ]}
          />
        )}
      </div>
    </div>
  )
}
