/**
 * Tính VAT xuôi và VAT ngược.
 * Ngược: số đã gồm thuế → giá trước thuế = số tiền / (1 + thuế suất).
 * Xuôi: giá chưa thuế → thuế = giá × thuế suất, giá sau thuế = giá + thuế.
 * Làm tròn về đồng và giữ trước thuế + thuế = sau thuế.
 */

const DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín']
const SCALES = ['', 'nghìn', 'triệu', 'tỷ', 'nghìn tỷ', 'triệu tỷ']

export function formatVnd(value) {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${new Intl.NumberFormat('vi-VN').format(Math.round(value))} đ`
}

function readBlock(block, forceHundred) {
  const hundreds = Math.floor(block / 100)
  const tens = Math.floor((block % 100) / 10)
  const ones = block % 10
  const parts = []
  if (hundreds > 0 || forceHundred) parts.push(`${DIGITS[hundreds]} trăm`)
  if (tens > 1) {
    parts.push(`${DIGITS[tens]} mươi`)
    if (ones === 1) parts.push('mốt')
    else if (ones === 4) parts.push('tư')
    else if (ones === 5) parts.push('lăm')
    else if (ones > 0) parts.push(DIGITS[ones])
  } else if (tens === 1) {
    parts.push('mười')
    if (ones === 5) parts.push('lăm')
    else if (ones > 0) parts.push(DIGITS[ones])
  } else if (ones > 0) {
    if (hundreds > 0 || forceHundred) parts.push('linh')
    parts.push(DIGITS[ones])
  }
  return parts.join(' ')
}

/** Đọc số tiền nguyên đồng. Ví dụ 11000000 → "Mười một triệu đồng chẵn". */
export function amountInWords(value) {
  const amount = Math.round(Number(value))
  if (!Number.isFinite(amount) || amount < 0) return ''
  if (amount === 0) return 'Không đồng'
  const blocks = []
  let rest = amount
  while (rest > 0) {
    blocks.push(rest % 1000)
    rest = Math.floor(rest / 1000)
  }
  if (blocks.length > SCALES.length) return ''
  const parts = []
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    if (blocks[index] === 0) continue
    const text = readBlock(blocks[index], index < blocks.length - 1 && blocks[index] < 100)
    parts.push(`${text} ${SCALES[index]}`.trim())
  }
  const sentence = parts.join(' ').replace(/\s+/g, ' ')
  const capped = sentence.charAt(0).toUpperCase() + sentence.slice(1)
  return `${capped} đồng${amount % 1000 === 0 ? ' chẵn' : ''}`
}

export function calcVat({ amount, ratePercent, mode }) {
  const money = Number(amount)
  if (ratePercent == null || ratePercent === '') {
    return { ok: false, error: 'Nhập thuế suất VAT.' }
  }
  const rate = Number(ratePercent)
  if (!Number.isFinite(money) || money < 0 || !Number.isInteger(money)) {
    return { ok: false, error: 'Nhập số tiền nguyên, từ 0 đồng trở lên.' }
  }
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
    return { ok: false, error: 'Thuế suất VAT phải từ 0% đến 100%.' }
  }
  const ratio = rate / 100
  let before
  let vat
  let after
  if (mode === 'forward') {
    before = money
    vat = Math.round(before * ratio)
    after = before + vat
  } else {
    after = money
    before = Math.round(after / (1 + ratio))
    vat = after - before
  }
  return {
    ok: true,
    mode: mode === 'forward' ? 'forward' : 'reverse',
    rate,
    before,
    vat,
    after,
  }
}
