/**
 * Luật mật khẩu tự đặt — khớp backend services/password_reset.py#strength_errors:
 * ít nhất 8 ký tự, có chữ thường, chữ hoa, chữ số, ký tự đặc biệt, không dấu cách.
 */
import { generatePassword } from '../pages/tools/passwordMath'

export const PASSWORD_MIN_LENGTH = 8

export const PASSWORD_RULES = [
  { key: 'length', label: `Ít nhất ${PASSWORD_MIN_LENGTH} ký tự`, test: (v) => v.length >= PASSWORD_MIN_LENGTH },
  { key: 'lower', label: 'Chữ thường (a–z)', test: (v) => /[a-z]/.test(v) },
  { key: 'upper', label: 'Chữ hoa (A–Z)', test: (v) => /[A-Z]/.test(v) },
  { key: 'digit', label: 'Chữ số (0–9)', test: (v) => /\d/.test(v) },
  { key: 'symbol', label: 'Ký tự đặc biệt (!@#$…)', test: (v) => /[^A-Za-z0-9\s]/.test(v) },
  { key: 'space', label: 'Không có dấu cách', test: (v) => !/\s/.test(v) },
]

export function passwordChecks(value) {
  const v = value || ''
  return PASSWORD_RULES.map((rule) => ({ ...rule, ok: rule.test(v) }))
}

export function passwordProblem(value) {
  const missing = passwordChecks(value).filter((c) => !c.ok)
  if (!missing.length) return ''
  return `Mật khẩu cần: ${missing.map((c) => c.label.toLowerCase()).join(', ')}`
}

/** Rule antd Form cho ô mật khẩu mới. */
export const strongPasswordRule = {
  validator: (_, value) => {
    if (!value) return Promise.resolve()
    const problem = passwordProblem(value)
    return problem ? Promise.reject(new Error(problem)) : Promise.resolve()
  },
}

/** Gợi ý mật khẩu: cùng bộ tạo của Công cụ kỹ thuật → tab Mật khẩu. */
export function suggestPassword(length = 12) {
  const result = generatePassword({
    length,
    lower: true,
    upper: true,
    number: true,
    symbol: true,
    basicSymbols: true,
    excludeAmbiguous: true,
    excludeBrackets: true,
    unique: false,
  })
  return result.ok ? result.password : ''
}
