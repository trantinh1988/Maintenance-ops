import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Collapse,
  InputNumber,
  Segmented,
  message,
} from 'antd'
import { CopyOutlined, FilePdfOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { copyTextToClipboard } from '../resources/copySystemConfig'
import { readToolDraft } from '../../utils/toolDraft'
import { openToolReport } from './exportToolReport'
import { useSaveToolDraft } from './useToolDraft'
import { amountInWords, calcVat, formatVnd } from './taxMath'

const RATE_PRESETS = [0, 5, 8, 10]

function formatTaxAmount(value) {
  if (value == null || value === '') return ''
  const digits = String(value).replace(/\D/g, '')
  if (!digits) return ''
  return new Intl.NumberFormat('vi-VN').format(Number(digits))
}

function parseTaxAmount(value) {
  return String(value || '').replace(/\D/g, '')
}

function nullableNumber(value) {
  if (value == null || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function readTaxInitial() {
  const raw = readToolDraft(useAuthStore.getState().user?.id, 'tax')
  if (!raw || typeof raw !== 'object') return null
  const rate = nullableNumber(raw.rate)
  return {
    mode: raw.mode === 'forward' ? 'forward' : 'reverse',
    amount: nullableNumber(raw.amount),
    rate,
    customRate: rate != null && !RATE_PRESETS.includes(rate),
  }
}

async function copyText(text, label) {
  try {
    await copyTextToClipboard(text)
    message.success(`Đã chép ${label}`)
  } catch {
    message.error('Trình duyệt không cho chép. Hãy chọn số và chép tay.')
  }
}

export default function TaxTool() {
  const preparedBy = useAuthStore((state) => state.user?.full_name || state.user?.username || '')
  const [initial] = useState(readTaxInitial)
  const [mode, setMode] = useState(initial?.mode ?? 'reverse')
  const [amount, setAmount] = useState(initial?.amount ?? null)
  const [rate, setRate] = useState(initial?.rate ?? 10)
  const [customRate, setCustomRate] = useState(initial?.customRate ?? false)

  useSaveToolDraft('tax', { mode, amount, rate })

  const blank = amount == null
  const result = useMemo(
    () => (blank ? { ok: false, empty: true } : calcVat({ amount, ratePercent: rate, mode })),
    [blank, amount, rate, mode],
  )

  const rateChoice = customRate || !RATE_PRESETS.includes(rate) ? 'custom' : rate

  const exportPdf = () => {
    if (!result.ok) return
    const printed = openToolReport({
      title: 'Báo cáo tính thuế VAT',
      preparedBy,
      sections: [
        {
          type: 'pairs',
          heading: 'Kết quả',
          rows: [
            { label: 'Cách tính', value: mode === 'forward' ? 'Thuế xuôi — số nhập là giá chưa thuế' : 'Thuế ngược — số nhập đã gồm VAT' },
            { label: 'Số tiền nhập', value: formatVnd(amount) },
            { label: 'Thuế suất VAT', value: `${rate}%` },
            { label: 'Giá trước thuế', value: formatVnd(result.before) },
            { label: 'Thuế VAT', value: formatVnd(result.vat) },
            { label: 'Giá sau thuế', value: formatVnd(result.after) },
          ],
        },
        { type: 'note', text: `Giá trước thuế: ${amountInWords(result.before)}` },
        { type: 'note', text: `Thuế VAT: ${amountInWords(result.vat)}` },
        { type: 'note', text: `Giá sau thuế: ${amountInWords(result.after)}` },
        {
          type: 'note',
          text: mode === 'forward'
            ? 'Thuế VAT = giá chưa thuế × thuế suất. Giá sau thuế = giá chưa thuế + thuế VAT.'
            : 'Giá trước thuế = số đã gồm VAT ÷ (1 + thuế suất). Thuế VAT = số đã gồm VAT − giá trước thuế.',
        },
      ],
    })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  const hero = !result.ok
    ? 'Chưa có kết quả'
    : formatVnd(mode === 'forward' ? result.after : result.before)
  const heroLabel = mode === 'forward' ? 'Giá sau thuế' : 'Giá trước thuế'

  return (
    <div className="tool-layout">
      <div className="tool-form">
        <Segmented
          block
          value={mode}
          onChange={setMode}
          options={[
            { label: 'Thuế ngược', value: 'reverse' },
            { label: 'Thuế xuôi', value: 'forward' },
          ]}
        />
        <p className="tool-hint">
          {mode === 'reverse'
            ? 'Nhập số đã gồm VAT để tách giá trước thuế và tiền thuế.'
            : 'Nhập giá chưa thuế để tính tiền VAT và số phải thu.'}
        </p>
        <label className="tool-field">
          <span>{mode === 'reverse' ? 'Số tiền đã có VAT (đ)' : 'Giá chưa có VAT (đ)'}</span>
          <InputNumber
            min={0}
            precision={0}
            className="tax-amount"
            value={amount}
            placeholder="Ví dụ: 11.000.000"
            formatter={formatTaxAmount}
            parser={parseTaxAmount}
            onChange={(value) => setAmount(value == null || value === '' ? null : Math.round(Number(value)))}
          />
        </label>
        <label className="tool-field">
          <span>Thuế suất VAT</span>
          <Segmented
            block
            value={rateChoice}
            onChange={(value) => {
              if (value === 'custom') {
                setCustomRate(true)
                return
              }
              setCustomRate(false)
              setRate(value)
            }}
            options={[
              ...RATE_PRESETS.map((item) => ({ label: `${item}%`, value: item })),
              { label: 'Khác', value: 'custom' },
            ]}
          />
          {rateChoice === 'custom' && (
            <InputNumber
              min={0}
              max={100}
              step={0.1}
              value={rate}
              addonAfter="%"
              onChange={(value) => setRate(value == null ? null : Number(value))}
            />
          )}
          <p className="tool-help">
            10% là mức thông thường. 8% là mức giảm 2% theo Nghị quyết 204/2025/QH15, áp dụng từ 01/07/2025
            đến 31/12/2026 cho phần lớn hàng hóa, dịch vụ (trừ viễn thông, CNTT, ngân hàng, bất động sản…).
            5% một số hàng thiết yếu. 0% hàng xuất khẩu. Kiểm tra lại mức thuế trên hóa đơn của nhà cung cấp.
          </p>
        </label>
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">{heroLabel}</div>
            <div className="tool-hero-value">{hero}</div>
            {result.ok && <div className="tool-sub">{amountInWords(mode === 'forward' ? result.after : result.before)}</div>}
          </div>
          <Button type="primary" icon={<FilePdfOutlined />} disabled={!result.ok} onClick={exportPdf}>
            Xuất PDF
          </Button>
        </div>

        {blank && <Alert type="info" showIcon message="Nhập số tiền để tính thuế VAT." />}
        {!blank && !result.ok && <Alert type="warning" showIcon message={result.error} />}

        {result.ok && (
          <div className="tool-stats">
            {[
              ['Giá trước thuế', result.before],
              ['Thuế VAT', result.vat],
              ['Giá sau thuế', result.after],
            ].map(([label, value]) => (
              <div className="tool-stat tax-stat" key={label}>
                <em>{label}</em>
                <b>{formatVnd(value)}</b>
                <span className="tax-words">{amountInWords(value)}</span>
                <Button
                  type="link"
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => copyText(String(Math.round(value)), label.toLowerCase())}
                >
                  Chép số
                </Button>
              </div>
            ))}
          </div>
        )}

        {result.ok && (
          <div className="ups-explain">
            <h3>Vì sao ra số này</h3>
            <ol>
              {mode === 'reverse' ? (
                <>
                  <li>Số đã gồm VAT: <b>{formatVnd(result.after)}</b>, thuế suất <b>{rate}%</b>.</li>
                  <li>
                    Giá trước thuế = {formatVnd(result.after)} ÷ (1 + {rate / 100}) = <b>{formatVnd(result.before)}</b>.
                  </li>
                  <li>Thuế VAT = {formatVnd(result.after)} − {formatVnd(result.before)} = <b>{formatVnd(result.vat)}</b>.</li>
                </>
              ) : (
                <>
                  <li>Giá chưa thuế: <b>{formatVnd(result.before)}</b>, thuế suất <b>{rate}%</b>.</li>
                  <li>Thuế VAT = {formatVnd(result.before)} × {rate}% = <b>{formatVnd(result.vat)}</b>.</li>
                  <li>Giá sau thuế = {formatVnd(result.before)} + {formatVnd(result.vat)} = <b>{formatVnd(result.after)}</b>.</li>
                </>
              )}
            </ol>
          </div>
        )}

        <Collapse
          ghost
          items={[{
            key: 'how',
            label: 'Xem công thức',
            children: (
              <ol className="ups-formula">
                <li>Thuế ngược: giá trước thuế = số đã có VAT ÷ (1 + thuế suất). Thuế VAT = số đã có VAT − giá trước thuế.</li>
                <li>Thuế xuôi: thuế VAT = giá chưa thuế × thuế suất. Giá sau thuế = giá chưa thuế + thuế VAT.</li>
                <li>Kết quả làm tròn về đồng. Giá trước thuế cộng thuế VAT luôn bằng giá sau thuế.</li>
              </ol>
            ),
          }]}
        />
      </div>
    </div>
  )
}
