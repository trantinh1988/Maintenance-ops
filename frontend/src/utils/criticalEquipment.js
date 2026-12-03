/**
 * Thiết bị quan trọng cần serial (lộ trình F3) — mirror backend `services/critical_equipment.py`
 * (đổi từ khóa thì sửa cả hai). Chỉ gợi ý nhập serial, không bắt buộc.
 */
import { foldText } from '../components/filters/filterBarModel'

export const CRITICAL_KEYWORDS = [
  'dau ghi', 'nvr', 'dvr', 'xvr',
  'tu bao chay', 'tu trung tam bao chay', 'trung tam bao chay', 'fire alarm panel',
  'motor cong', 'mo to cong', 'motor cua', 'dong co cong',
  'barrier', 'ba ri e', 'barie',
]

const fold = (s) => foldText(s).replace(/-/g, ' ').split(/\s+/).filter(Boolean).join(' ')

export function isCriticalEquipment(name) {
  const text = fold(name)
  return Boolean(text) && CRITICAL_KEYWORDS.some((k) => text.includes(k))
}

/** Nhãn một thiết bị trong danh mục cho ô chọn: «Tên · model · SN …» */
export function equipmentLabel(eq) {
  if (!eq) return ''
  return [eq.name, eq.model, eq.serial_number ? `SN ${eq.serial_number}` : null].filter(Boolean).join(' · ')
}
