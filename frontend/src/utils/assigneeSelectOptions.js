/**
 * Ghép option Select cho NV đã chọn nhưng không còn trong pool active
 * (ví dụ đã nghỉ việc) — tránh mất tên trên form edit.
 *
 * @param {Array<{id:number, full_name?:string, username?:string}>} activeUsers
 * @param {number[]|string[]} selectedIds
 * @param {Record<number|string, string>|Map|Array<{user_id?:number,id?:number,user_name?:string,full_name?:string,name?:string}>} [nameHints]
 * @returns {Array<{value:number, label:string, disabled?:boolean}>}
 */
export function mergeAssigneeSelectOptions(activeUsers = [], selectedIds = [], nameHints = {}) {
  const options = (activeUsers || [])
    .filter((u) => u && u.id != null)
    .map((u) => ({
      value: Number(u.id),
      // Kèm mã NV: hồ sơ nhân viên luôn có mã — nhìn là biết đúng hồ sơ (không nhầm với tài khoản đăng nhập)
      label: `${u.full_name || u.username || `User #${u.id}`}${u.employee_code ? ` [${u.employee_code}]` : ''}`,
    }))

  const have = new Set(options.map((o) => o.value))
  const hintMap = normalizeNameHints(nameHints)

  const ids = Array.isArray(selectedIds) ? selectedIds : []
  ids.forEach((raw) => {
    if (raw == null || raw === '') return
    const id = Number(raw)
    if (!Number.isFinite(id) || have.has(id)) return
    const hint = hintMap.get(id)
    const label = hint ? `${hint} (Đã nghỉ)` : `NV #${id} (Đã nghỉ)`
    options.push({ value: id, label })
    have.add(id)
  })

  return options
}

function normalizeNameHints(nameHints) {
  const map = new Map()
  if (!nameHints) return map
  if (nameHints instanceof Map) {
    nameHints.forEach((v, k) => {
      const id = Number(k)
      if (Number.isFinite(id) && v) map.set(id, String(v))
    })
    return map
  }
  if (Array.isArray(nameHints)) {
    nameHints.forEach((item, idx) => {
      if (typeof item === 'string') {
        // paired with selectedIds by caller — skip unstructured
        return
      }
      if (!item || typeof item !== 'object') return
      const id = Number(item.user_id ?? item.id ?? item.value)
      const name = item.user_name || item.full_name || item.name || item.label
      if (Number.isFinite(id) && name) map.set(id, String(name))
    })
    return map
  }
  if (typeof nameHints === 'object') {
    Object.entries(nameHints).forEach(([k, v]) => {
      const id = Number(k)
      if (Number.isFinite(id) && v) map.set(id, String(v))
    })
  }
  return map
}

/**
 * Gợi ý tên từ assigned_to_ids + assigned_to_names (Repair).
 */
export function nameHintsFromIdsAndNames(ids = [], names = []) {
  const map = {}
  ;(ids || []).forEach((id, i) => {
    if (id == null) return
    const name = names?.[i]
    if (name) map[Number(id)] = typeof name === 'string' ? name : name?.full_name || ''
  })
  return map
}
