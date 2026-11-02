/** Chuẩn hóa dữ liệu cho drawer Nhận trả / Chuyển từ dòng thiết bị (cây kho) hoặc dòng phiếu (đang mượn, lịch sử). */

export const movementToReturnItem = (m) => ({
  movement_id: m.id,
  asset_code: m.asset_code,
  asset_name: m.asset_name,
  borrower: m.borrower,
  borrower_name: m.borrower_name,
  expected_return_at: m.expected_return_at,
  is_overdue: m.is_overdue,
})

export const assetToReturnItem = (a) => ({
  movement_id: a.current_movement,
  asset_code: a.asset_code,
  asset_name: a.name,
  borrower: a.current_holder,
  borrower_name: a.current_holder_name,
  expected_return_at: a.expected_return_at,
  is_overdue: a.is_overdue,
})

/** TransferModal đọc dữ liệu dạng thiết bị (current_movement, current_holder…). */
export const movementToTransferAsset = (m) => ({
  id: m.asset,
  name: m.asset_name,
  asset_code: m.asset_code,
  current_movement: m.id,
  current_holder: m.borrower,
  current_holder_name: m.borrower_name,
  checkout_at: m.checkout_at,
  location_locked: m.location_locked,
})

export const movementPlace = (m) => m.building_name || m.project_name || m.purpose_label || '—'

/** Gom phiếu đang mở theo người mượn: nhóm có quá hạn lên trước, rồi nhiều thiết bị hơn. */
export function groupLoansByBorrower(loans) {
  const map = new Map()
  loans.forEach((m) => {
    const key = m.borrower ?? 'none'
    if (!map.has(key)) {
      map.set(key, { key: String(key), borrower: m.borrower, borrower_name: m.borrower_name || '—', items: [] })
    }
    map.get(key).items.push(m)
  })
  const groups = [...map.values()].map((g) => {
    const items = [...g.items].sort((a, b) => {
      if (a.is_overdue !== b.is_overdue) return a.is_overdue ? -1 : 1
      return String(a.expected_return_at || '9').localeCompare(String(b.expected_return_at || '9'))
    })
    const dues = items.map((i) => i.expected_return_at).filter(Boolean).sort()
    return {
      ...g,
      items,
      overdue_count: items.filter((i) => i.is_overdue).length,
      next_due: dues[0] || null,
    }
  })
  return groups.sort((a, b) => {
    if (!!b.overdue_count !== !!a.overdue_count) return b.overdue_count ? 1 : -1
    if (b.items.length !== a.items.length) return b.items.length - a.items.length
    return a.borrower_name.localeCompare(b.borrower_name, 'vi')
  })
}
