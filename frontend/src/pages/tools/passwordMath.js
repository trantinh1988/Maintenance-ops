/**
 * Tạo mật khẩu ngẫu nhiên trên trình duyệt.
 * Mỗi nhóm ký tự được chọn có ít nhất một ký tự trong kết quả.
 * Entropy = log2(số khả năng). Không lặp thì tính hoán vị, có lặp thì độ dài × log2(kích thước bộ ký tự).
 */

const LOWER = 'abcdefghijklmnopqrstuvwxyz'
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const DIGITS = '0123456789'
const SYMBOLS = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~'
// Ký tự đặc biệt mà hầu hết camera / đầu ghi / router đều nhận và dễ gõ trên điện thoại.
export const BASIC_SYMBOLS = '!@#$%&*?=+'
// Giả định máy GPU chuyên dụng thử 100 tỷ mật khẩu mỗi giây.
const GUESSES_PER_SECOND = 1e11

const AMBIGUOUS = new Set(['i', 'I', 'l', '1', 'L', '|', 'o', '0', 'O', '`', "'", '-', '_', '"', ':', ';', '.', ','])
const BRACKETS = new Set(['<', '>', '(', ')', '[', ']', '{', '}'])

function randomIndex(size) {
  const max = 0x100000000
  const limit = max - (max % size)
  const buffer = new Uint32Array(1)
  let value = 0
  do {
    crypto.getRandomValues(buffer)
    value = buffer[0]
  } while (value >= limit)
  return value % size
}

function pickChar(source) {
  return source[randomIndex(source.length)]
}

function removeOnce(source, char) {
  const index = source.indexOf(char)
  if (index < 0) return source
  return source.slice(0, index) + source.slice(index + 1)
}

export function charsetOf(source, { excludeAmbiguous, excludeBrackets }) {
  return [...source].filter((char) => {
    if (excludeAmbiguous && AMBIGUOUS.has(char)) return false
    if (excludeBrackets && BRACKETS.has(char)) return false
    return true
  }).join('')
}

export function strengthOf(bits) {
  if (bits < 36) return { level: 1, key: 'very-weak', label: 'Rất yếu' }
  if (bits < 48) return { level: 2, key: 'weak', label: 'Yếu' }
  if (bits < 60) return { level: 3, key: 'good', label: 'Khá' }
  if (bits < 80) return { level: 4, key: 'strong', label: 'Mạnh' }
  return { level: 5, key: 'very-strong', label: 'Rất mạnh' }
}

function entropyBits(poolSize, length, unique) {
  if (unique) {
    let bits = 0
    let remaining = poolSize
    for (let index = 0; index < length; index += 1) {
      bits += Math.log(remaining) / Math.LN2
      remaining -= 1
    }
    return Math.round(bits * 10) / 10
  }
  return Math.round((length * Math.log(poolSize) / Math.LN2) * 10) / 10
}

/** Thời gian thử hết mọi khả năng, dạng chữ. */
export function crackTimeLabel(bits) {
  const seconds = 2 ** bits / GUESSES_PER_SECOND
  if (!Number.isFinite(seconds) || seconds > 1e9 * 31557600) return 'hơn 1 tỷ năm'
  if (seconds < 1) return 'dưới 1 giây'
  const units = [
    [31557600, 'năm'],
    [86400, 'ngày'],
    [3600, 'giờ'],
    [60, 'phút'],
    [1, 'giây'],
  ]
  const [size, label] = units.find(([unitSeconds]) => seconds >= unitSeconds)
  const value = seconds / size
  const text = value >= 1e6
    ? new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
    : new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 }).format(value)
  return `khoảng ${text} ${label}`
}

export function generatePassword({
  length,
  lower,
  upper,
  number,
  symbol,
  basicSymbols = false,
  excludeAmbiguous,
  excludeBrackets,
  unique,
}) {
  const size = Math.round(Number(length))
  if (!Number.isInteger(size) || size < 4 || size > 5000) {
    return { ok: false, error: 'Độ dài mật khẩu từ 4 đến 5.000 ký tự.' }
  }
  const filters = { excludeAmbiguous, excludeBrackets }
  const sets = []
  if (lower) sets.push(charsetOf(LOWER, filters))
  if (upper) sets.push(charsetOf(UPPER, filters))
  if (number) sets.push(charsetOf(DIGITS, filters))
  if (symbol) sets.push(charsetOf(basicSymbols ? BASIC_SYMBOLS : SYMBOLS, filters))
  if (!sets.length || sets.some((set) => !set.length)) {
    return { ok: false, error: 'Chọn ít nhất một nhóm ký tự còn dùng được.' }
  }

  const poolSize = sets.reduce((sum, set) => sum + set.length, 0)
  if (unique && poolSize < size) {
    return { ok: false, error: 'Không đủ ký tự để tạo mật khẩu dài và không lặp.' }
  }

  let pool = ''
  let built = ''
  sets.forEach((set) => {
    let available = set
    const char = pickChar(available)
    built += char
    if (unique) available = removeOnce(available, char)
    pool += available
  })

  for (let index = built.length; index < size; index += 1) {
    const char = pickChar(pool)
    built += char
    if (unique) pool = removeOnce(pool, char)
  }

  let rest = built
  let password = ''
  while (rest.length) {
    const index = randomIndex(rest.length)
    password += rest[index]
    rest = removeOnce(rest, rest[index])
  }

  const bits = entropyBits(poolSize, size, unique)
  return {
    ok: true,
    password,
    bits,
    poolSize,
    strength: strengthOf(bits),
    crackTime: crackTimeLabel(bits),
  }
}

/** Tạo `count` mật khẩu cùng thiết lập (1–20). */
export function generatePasswords(options, count = 1) {
  const total = Math.min(20, Math.max(1, Math.round(Number(count)) || 1))
  const first = generatePassword(options)
  if (!first.ok) return first
  const passwords = [first.password]
  while (passwords.length < total) passwords.push(generatePassword(options).password)
  return { ...first, passwords }
}
