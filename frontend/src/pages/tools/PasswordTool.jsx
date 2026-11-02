import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Collapse,
  InputNumber,
  Segmented,
  Slider,
  Space,
  message,
} from 'antd'
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons'
import { TONE } from '../../theme'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft } from '../../utils/toolDraft'
import { copyTextToClipboard } from '../resources/copySystemConfig'
import { useSaveToolDraft } from './useToolDraft'
import { BASIC_SYMBOLS, generatePasswords } from './passwordMath'

// Mẫu nhanh theo nơi dùng mật khẩu.
const PRESETS = [
  {
    key: 'account',
    label: 'Tài khoản',
    hint: 'Email, phần mềm, tài khoản quản trị: 16 ký tự, đủ 4 nhóm.',
    values: { length: 16, lower: true, upper: true, number: true, symbol: true, basicSymbols: false },
  },
  {
    key: 'device',
    label: 'Thiết bị',
    hint: 'Camera, đầu ghi, switch, router: 12 ký tự, ký tự đặc biệt cơ bản — nhiều thiết bị không nhận ký tự lạ hoặc giới hạn 16 ký tự.',
    values: { length: 12, lower: true, upper: true, number: true, symbol: true, basicSymbols: true },
  },
  {
    key: 'wifi',
    label: 'Wi-Fi',
    hint: 'Mật khẩu Wi-Fi WPA2/WPA3: 20 ký tự, không ký tự đặc biệt để khách dễ gõ trên điện thoại.',
    values: { length: 20, lower: true, upper: true, number: true, symbol: false, basicSymbols: false },
  },
]

const TONE_BY_LEVEL = { 1: 'danger', 2: 'warning', 3: 'info', 4: 'success', 5: 'success' }

function flag(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function readPasswordInitial() {
  const raw = readToolDraft(useAuthStore.getState().user?.id, 'password')
  if (!raw || typeof raw !== 'object') return null
  const length = Math.round(Number(raw.length))
  return {
    length: Number.isInteger(length) ? Math.min(5000, Math.max(4, length)) : 16,
    lower: flag(raw.lower, true),
    upper: flag(raw.upper, true),
    number: flag(raw.number, true),
    symbol: flag(raw.symbol, true),
    basicSymbols: flag(raw.basicSymbols, false),
    count: Math.min(20, Math.max(1, Math.round(Number(raw.count)) || 1)),
    excludeAmbiguous: flag(raw.excludeAmbiguous, true),
    excludeBrackets: flag(raw.excludeBrackets, true),
    unique: flag(raw.unique, false),
  }
}

const DEFAULTS = {
  length: 16,
  lower: true,
  upper: true,
  number: true,
  symbol: true,
  basicSymbols: false,
  count: 1,
  excludeAmbiguous: true,
  excludeBrackets: true,
  unique: false,
}

async function copyPassword(password, label = 'mật khẩu') {
  try {
    await copyTextToClipboard(password)
    message.success(`Đã chép ${label}`)
  } catch {
    message.error('Trình duyệt không cho chép. Hãy chọn mật khẩu và chép tay.')
  }
}

export default function PasswordTool() {
  const [initial] = useState(readPasswordInitial)
  const [length, setLength] = useState(initial?.length ?? DEFAULTS.length)
  const [lower, setLower] = useState(initial?.lower ?? DEFAULTS.lower)
  const [upper, setUpper] = useState(initial?.upper ?? DEFAULTS.upper)
  const [number, setNumber] = useState(initial?.number ?? DEFAULTS.number)
  const [symbol, setSymbol] = useState(initial?.symbol ?? DEFAULTS.symbol)
  const [basicSymbols, setBasicSymbols] = useState(initial?.basicSymbols ?? DEFAULTS.basicSymbols)
  const [count, setCount] = useState(initial?.count ?? DEFAULTS.count)
  const [excludeAmbiguous, setExcludeAmbiguous] = useState(initial?.excludeAmbiguous ?? DEFAULTS.excludeAmbiguous)
  const [excludeBrackets, setExcludeBrackets] = useState(initial?.excludeBrackets ?? DEFAULTS.excludeBrackets)
  const [unique, setUnique] = useState(initial?.unique ?? DEFAULTS.unique)
  const [spin, setSpin] = useState(0)

  useSaveToolDraft('password', {
    length, lower, upper, number, symbol, basicSymbols, excludeAmbiguous, excludeBrackets, unique, count,
  })

  const result = useMemo(() => generatePasswords({
    length, lower, upper, number, symbol, basicSymbols, excludeAmbiguous, excludeBrackets, unique,
  }, count), [length, lower, upper, number, symbol, basicSymbols, excludeAmbiguous, excludeBrackets, unique, count, spin])

  const presetKey = PRESETS.find((preset) => Object.entries(preset.values)
    .every(([key, value]) => ({ length, lower, upper, number, symbol, basicSymbols })[key] === value))?.key

  const applyPreset = (key) => {
    const preset = PRESETS.find((item) => item.key === key)
    if (!preset) return
    const { values } = preset
    setLength(values.length)
    setLower(values.lower)
    setUpper(values.upper)
    setNumber(values.number)
    setSymbol(values.symbol)
    setBasicSymbols(values.basicSymbols)
  }

  const setPasswordLength = (value) => {
    if (value == null || value === '') return
    const next = Math.round(Number(value))
    if (!Number.isFinite(next)) return
    setLength(Math.min(5000, Math.max(4, next)))
  }

  const strengthTone = result.ok ? TONE[TONE_BY_LEVEL[result.strength.level]] : TONE.neutral
  const first = result.ok ? result.passwords[0] : ''

  return (
    <div className="tool-layout">
      <div className="tool-form">
        <p className="tool-hint">
          Mật khẩu được tạo ngay trên trình duyệt bằng bộ sinh số ngẫu nhiên an toàn, không gửi lên máy chủ.
        </p>
        <label className="tool-field">
          <span>Dùng cho</span>
          <Segmented
            block
            value={presetKey ?? 'custom'}
            onChange={applyPreset}
            options={[
              ...PRESETS.map((preset) => ({ label: preset.label, value: preset.key })),
              { label: 'Tùy chỉnh', value: 'custom', disabled: true },
            ]}
          />
          {presetKey && <p className="tool-help">{PRESETS.find((preset) => preset.key === presetKey)?.hint}</p>}
        </label>
        <label className="tool-field">
          <span>Độ dài mật khẩu</span>
          <div className="password-length">
            <Slider
              min={4}
              max={64}
              value={Math.min(64, length)}
              onChange={setPasswordLength}
              tooltip={{ formatter: (value) => (length > 64 ? length : value) }}
            />
            <InputNumber min={4} max={5000} precision={0} value={length} onChange={setPasswordLength} />
          </div>
          <p className="tool-help">Nên từ 12 ký tự trở lên. Ô số cho phép đến 5.000 ký tự.</p>
        </label>
        <div className="password-options">
          <Checkbox checked={lower} onChange={(event) => setLower(event.target.checked)}>Chữ thường (a-z)</Checkbox>
          <Checkbox checked={upper} onChange={(event) => setUpper(event.target.checked)}>Chữ hoa (A-Z)</Checkbox>
          <Checkbox checked={number} onChange={(event) => setNumber(event.target.checked)}>Chữ số (0-9)</Checkbox>
          <Checkbox checked={symbol} onChange={(event) => setSymbol(event.target.checked)}>Ký tự đặc biệt</Checkbox>
          {symbol && (
            <Checkbox
              className="password-sub-option"
              checked={basicSymbols}
              onChange={(event) => setBasicSymbols(event.target.checked)}
            >
              {`Chỉ ký tự cơ bản (${BASIC_SYMBOLS.split('').join(' ')}) — dễ gõ, thiết bị nào cũng nhận`}
            </Checkbox>
          )}
          <Checkbox checked={excludeAmbiguous} onChange={(event) => setExcludeAmbiguous(event.target.checked)}>
            {"Bỏ ký tự dễ nhầm (i I l 1 L | o 0 O ` ' - _ \" : ; . ,)"}
          </Checkbox>
          <Checkbox checked={excludeBrackets} onChange={(event) => setExcludeBrackets(event.target.checked)}>
            {'Bỏ dấu ngoặc (< > ( ) [ ] { })'}
          </Checkbox>
          <Checkbox checked={unique} onChange={(event) => setUnique(event.target.checked)}>Không lặp ký tự</Checkbox>
        </div>
        <label className="tool-field">
          <span>Số mật khẩu cần tạo</span>
          <InputNumber
            min={1}
            max={20}
            precision={0}
            value={count}
            onChange={(value) => setCount(Math.min(20, Math.max(1, Math.round(Number(value)) || 1)))}
          />
          <p className="tool-help">Tạo nhiều mật khẩu một lần khi cấu hình nhiều thiết bị.</p>
        </label>
        <Button icon={<ReloadOutlined />} onClick={() => setSpin((value) => value + 1)}>
          Tạo lại
        </Button>
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">Mật khẩu</div>
            {result.ok ? (
              <div className={length > 40 ? 'password-value long' : 'password-value'}>{first}</div>
            ) : (
              <div className="tool-hero-value">Chưa có mật khẩu</div>
            )}
          </div>
          <Space wrap>
            <Button type="primary" icon={<CopyOutlined />} disabled={!result.ok} onClick={() => copyPassword(first)}>
              Chép
            </Button>
          </Space>
        </div>

        {!result.ok && <Alert type="warning" showIcon message={result.error} />}

        {result.ok && (
          <>
            <div className="strength-row">
              <span>Độ mạnh</span>
              <b style={{ color: strengthTone.color }}>{result.strength.label}</b>
              <div className="strength-meter" aria-hidden="true">
                {Array.from({ length: 5 }, (_, index) => (
                  <i
                    key={index}
                    style={{ background: index < result.strength.level ? strengthTone.color : TONE.neutral.bg }}
                  />
                ))}
              </div>
            </div>
            <div className="tool-stats">
              <div className="tool-stat">
                <em>Entropy</em>
                <b>{result.bits} bit</b>
              </div>
              <div className="tool-stat">
                <em>Độ dài</em>
                <b>{length}</b>
              </div>
              <div className="tool-stat">
                <em>Bộ ký tự</em>
                <b>{result.poolSize}</b>
              </div>
              <div className="tool-stat">
                <em>Dò hết bằng máy mạnh</em>
                <b>{result.crackTime}</b>
              </div>
            </div>
            {result.passwords.length > 1 && (
              <div className="password-batch">
                <div className="tool-section-title">
                  {result.passwords.length} mật khẩu
                  <Button
                    type="link"
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => copyPassword(result.passwords.join('\n'), `${result.passwords.length} mật khẩu`)}
                  >
                    Chép tất cả
                  </Button>
                </div>
                {result.passwords.map((password, index) => (
                  <div className="password-batch-row" key={`${index}-${password}`}>
                    <span className="password-batch-index">{index + 1}</span>
                    <code>{password}</code>
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      aria-label={`Chép mật khẩu ${index + 1}`}
                      onClick={() => copyPassword(password)}
                    />
                  </div>
                ))}
              </div>
            )}
            <Alert
              type="info"
              showIcon
              message="Lưu mật khẩu thiết bị vào trang Tài khoản thiết bị (được mã hóa), không gửi qua tin nhắn hay in ra giấy."
            />
          </>
        )}

        <Collapse
          ghost
          items={[{
            key: 'how',
            label: 'Độ mạnh được tính thế nào',
            children: (
              <ol className="ups-formula">
                <li>Entropy (bit) = log2(số mật khẩu có thể tạo ra với cùng thiết lập). Thêm 1 bit là gấp đôi số lần phải đoán.</li>
                <li>Khi ký tự được lặp: entropy ≈ độ dài × log2(số ký tự trong bộ đang chọn).</li>
                <li>Khi không lặp: mỗi ký tự sau làm bộ còn lại nhỏ đi một, entropy là tổng log2 của các bước đó.</li>
                <li>Thời gian dò hết giả định kẻ tấn công thử 100 tỷ mật khẩu mỗi giây (máy GPU chuyên dụng, hash yếu).</li>
                <li>Dưới 36 bit rất yếu, dưới 48 bit yếu, dưới 60 bit khá, dưới 80 bit mạnh, từ 80 bit rất mạnh.</li>
              </ol>
            ),
          }]}
        />
      </div>
    </div>
  )
}
