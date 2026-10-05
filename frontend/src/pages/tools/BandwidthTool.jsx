import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  InputNumber,
  Segmented,
  message,
} from 'antd'
import { FilePdfOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft, sanitizeBandwidthDraft } from '../../utils/toolDraft'
import {
  BYTE_UNITS,
  DATA_UNITS,
  RATE_UNITS,
  VIEW_PERIODS,
  calcConvert,
  calcDownload,
  calcHosting,
  calcWebsite,
  formatQuantity,
} from './bandwidthMath'
import { openToolReport } from './exportToolReport'
import { useSaveToolDraft } from './useToolDraft'

const MODE_HINT = {
  convert: 'Đổi một lượng dữ liệu sang bit, byte và các bội số thập phân. 1 KB = 1.000 byte, 1 byte = 8 bit.',
  download: 'Ước lượng thời gian tải lên hoặc tải xuống từ dung lượng tệp và tốc độ đường truyền.',
  website: 'Ước lượng băng thông website từ lượt xem, dung lượng trang và hệ số dự phòng. Một tháng tính 30,4375 ngày.',
  hosting: 'Đổi lượng dùng trong tháng sang tốc độ đường truyền, hoặc ngược lại. Nhập một trong hai ô.',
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
  const [mode, setMode] = useState(initial?.mode ?? 'convert')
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
  })

  const result = useMemo(() => {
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
  ])

  const blank = (mode === 'convert' && amount == null)
    || (mode === 'download' && fileSize == null && rate == null)
    || (mode === 'website' && views == null && pageSize == null && factor == null)
    || (mode === 'hosting' && usage == null && hostRate == null)

  const clearForm = () => {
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
    if (result.kind === 'download') {
      return [
        { label: 'Dung lượng tệp', value: result.file },
        { label: 'Băng thông', value: result.rate },
        { label: 'Thời gian', value: result.duration },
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
      convert: 'Đổi đơn vị dữ liệu',
      download: 'Thời gian tải',
      website: 'Băng thông website',
      hosting: 'Băng thông hosting',
    }[result.kind]
    const printed = openToolReport({
      title: 'Báo cáo tính băng thông',
      preparedBy,
      sections: [{ type: 'pairs', heading, rows: factRows() }],
    })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  let hero = 'Chưa có kết quả'
  let sub = ''
  if (result.ok && result.kind === 'convert') {
    hero = result.entered
    sub = 'Quy đổi sang các đơn vị còn lại'
  } else if (result.ok && result.kind === 'download') {
    hero = result.duration
    sub = `${result.file} qua ${result.rate}`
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
        <Segmented
          block
          value={mode}
          onChange={setMode}
          options={[
            { label: 'Đổi đơn vị', value: 'convert' },
            { label: 'Thời gian tải', value: 'download' },
            { label: 'Website', value: 'website' },
            { label: 'Hosting', value: 'hosting' },
          ]}
        />
        <p className="tool-hint">{MODE_HINT[mode]}</p>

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

        <Button type="link" className="tool-add" onClick={clearForm}>Xóa</Button>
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
      </div>
    </div>
  )
}
