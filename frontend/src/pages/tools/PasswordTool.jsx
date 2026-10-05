import { useMemo, useState } from 'react'
import {
  Alert,
  Button,
  Checkbox,
  Collapse,
  InputNumber,
  Slider,
  Space,
  message,
} from 'antd'
import { CopyOutlined, FilePdfOutlined, ReloadOutlined } from '@ant-design/icons'
import { useAuthStore } from '../../store/authStore'
import { readToolDraft } from '../../utils/toolDraft'
import { openToolReport } from './exportToolReport'
import { useSaveToolDraft } from './useToolDraft'
import { generatePassword } from './passwordMath'

function flag(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

function readPasswordInitial() {
  const raw = readToolDraft(useAuthStore.getState().user?.id, 'password')
  if (!raw || typeof raw !== 'object') return null
  const length = Math.round(Number(raw.length))
  return {
    length: Number.isInteger(length) ? Math.min(5000, Math.max(4, length)) : 10,
    lower: flag(raw.lower, true),
    upper: flag(raw.upper, true),
    number: flag(raw.number, true),
    symbol: flag(raw.symbol, true),
    excludeAmbiguous: flag(raw.excludeAmbiguous, true),
    excludeBrackets: flag(raw.excludeBrackets, true),
    unique: flag(raw.unique, false),
  }
}

const DEFAULTS = {
  length: 10,
  lower: true,
  upper: true,
  number: true,
  symbol: true,
  excludeAmbiguous: true,
  excludeBrackets: true,
  unique: false,
}

async function copyPassword(password) {
  try {
    await navigator.clipboard.writeText(password)
    message.success('Đã chép mật khẩu')
  } catch {
    message.error('Trình duyệt không cho chép. Hãy chọn mật khẩu và chép tay.')
  }
}

export default function PasswordTool() {
  const preparedBy = useAuthStore((state) => state.user?.full_name || state.user?.username || '')
  const [initial] = useState(readPasswordInitial)
  const [length, setLength] = useState(initial?.length ?? DEFAULTS.length)
  const [lower, setLower] = useState(initial?.lower ?? DEFAULTS.lower)
  const [upper, setUpper] = useState(initial?.upper ?? DEFAULTS.upper)
  const [number, setNumber] = useState(initial?.number ?? DEFAULTS.number)
  const [symbol, setSymbol] = useState(initial?.symbol ?? DEFAULTS.symbol)
  const [excludeAmbiguous, setExcludeAmbiguous] = useState(initial?.excludeAmbiguous ?? DEFAULTS.excludeAmbiguous)
  const [excludeBrackets, setExcludeBrackets] = useState(initial?.excludeBrackets ?? DEFAULTS.excludeBrackets)
  const [unique, setUnique] = useState(initial?.unique ?? DEFAULTS.unique)
  const [spin, setSpin] = useState(0)

  useSaveToolDraft('password', {
    length, lower, upper, number, symbol, excludeAmbiguous, excludeBrackets, unique,
  })

  const result = useMemo(() => generatePassword({
    length, lower, upper, number, symbol, excludeAmbiguous, excludeBrackets, unique,
  }), [length, lower, upper, number, symbol, excludeAmbiguous, excludeBrackets, unique, spin])

  const setPasswordLength = (value) => {
    if (value == null || value === '') return
    const next = Math.round(Number(value))
    if (!Number.isFinite(next)) return
    setLength(Math.min(5000, Math.max(4, next)))
  }

  const exportPdf = () => {
    if (!result.ok) return
    const printed = openToolReport({
      title: 'Mật khẩu ngẫu nhiên',
      preparedBy,
      sections: [
        {
          type: 'pairs',
          heading: 'Mật khẩu',
          rows: [
            { label: 'Mật khẩu', value: result.password },
            { label: 'Độ mạnh', value: result.strength.label },
            { label: 'Entropy', value: `${result.bits} bit` },
            { label: 'Độ dài', value: `${length} ký tự` },
            { label: 'Bộ ký tự', value: `${result.poolSize} ký tự` },
          ],
        },
        {
          type: 'note',
          text: 'Mật khẩu được tạo trên trình duyệt và không gửi lên máy chủ. Hãy lưu ở nơi chỉ mình bạn mở được.',
        },
      ],
    })
    if (!printed.ok) message.error(printed.error)
    else message.success('Đang mở cửa sổ in PDF...')
  }

  return (
    <div className="tool-layout">
      <div className="tool-form">
        <p className="tool-hint">
          Mật khẩu được tạo ngay trên trình duyệt, không gửi lên máy chủ.
        </p>
        <label className="tool-field">
          <span>Độ dài mật khẩu</span>
          <div className="password-length">
            <Slider
              min={4}
              max={100}
              value={Math.min(100, length)}
              onChange={setPasswordLength}
              tooltip={{ formatter: (value) => (length > 100 ? length : value) }}
            />
            <InputNumber min={4} max={5000} precision={0} value={length} onChange={setPasswordLength} />
          </div>
          <p className="tool-help">Thanh trượt từ 4 đến 100. Ô số cho phép đến 5.000 ký tự.</p>
        </label>
        <div className="password-options">
          <Checkbox checked={lower} onChange={(event) => setLower(event.target.checked)}>Chữ thường (a-z)</Checkbox>
          <Checkbox checked={upper} onChange={(event) => setUpper(event.target.checked)}>Chữ hoa (A-Z)</Checkbox>
          <Checkbox checked={number} onChange={(event) => setNumber(event.target.checked)}>Chữ số (0-9)</Checkbox>
          <Checkbox checked={symbol} onChange={(event) => setSymbol(event.target.checked)}>
            {"Ký tự đặc biệt (!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~)"}
          </Checkbox>
          <Checkbox checked={excludeAmbiguous} onChange={(event) => setExcludeAmbiguous(event.target.checked)}>
            {"Bỏ ký tự dễ nhầm (i I l 1 L | o 0 O ` ' - _ \" : ; . ,)"}
          </Checkbox>
          <Checkbox checked={excludeBrackets} onChange={(event) => setExcludeBrackets(event.target.checked)}>
            {'Bỏ dấu ngoặc (< > ( ) [ ] { })'}
          </Checkbox>
          <Checkbox checked={unique} onChange={(event) => setUnique(event.target.checked)}>Không lặp ký tự</Checkbox>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => setSpin((value) => value + 1)}>
          Tạo lại
        </Button>
      </div>

      <div className="tool-result">
        <div className="tool-result-bar">
          <div>
            <div className="tool-kicker">Mật khẩu</div>
            {result.ok ? (
              <div className={length > 40 ? 'password-value long' : 'password-value'}>{result.password}</div>
            ) : (
              <div className="tool-hero-value">Chưa có mật khẩu</div>
            )}
          </div>
          <Space wrap>
            <Button icon={<CopyOutlined />} disabled={!result.ok} onClick={() => copyPassword(result.password)}>
              Chép
            </Button>
            <Button type="primary" icon={<FilePdfOutlined />} disabled={!result.ok} onClick={exportPdf}>
              Xuất PDF
            </Button>
          </Space>
        </div>

        {!result.ok && <Alert type="warning" showIcon message={result.error} />}

        {result.ok && (
          <>
            <div className="strength-row">
              <span>Độ mạnh</span>
              <b style={{ color: result.strength.color }}>{result.strength.label}</b>
              <div className="strength-meter" aria-hidden="true">
                {Array.from({ length: 5 }, (_, index) => (
                  <i
                    key={index}
                    style={{ background: index < result.strength.level ? result.strength.color : '#eeeeee' }}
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
            </div>
          </>
        )}

        <Collapse
          ghost
          items={[{
            key: 'how',
            label: 'Độ mạnh được tính thế nào',
            children: (
              <ol className="ups-formula">
                <li>Entropy là ước lượng số lần đoán trung bình. Càng nhiều bit càng khó dò.</li>
                <li>Khi ký tự được lặp: entropy ≈ độ dài × log2(số ký tự trong bộ đang chọn).</li>
                <li>Khi không lặp: mỗi ký tự sau làm bộ còn lại nhỏ đi một, entropy là tổng log2 của các bước đó.</li>
                <li>Dưới 36 bit là rất yếu, dưới 48 bit là yếu, dưới 60 bit là khá, dưới 120 bit là mạnh, từ 120 bit là rất mạnh.</li>
              </ol>
            ),
          }]}
        />
      </div>
    </div>
  )
}
