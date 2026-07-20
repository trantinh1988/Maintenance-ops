/**
 * Gom tới hạn / quá hạn thành 1 dòng.
 * Rule: cùng tên công trình + cùng ngày (+ cùng đợt nếu có).
 * Hệ thống gộp: "Cổng từ + PCCC".
 */
function normalizeDate(val) {
  if (val == null || val === '') return ''
  return String(val).trim().slice(0, 10)
}

function normalizeName(val) {
  return String(val || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

function collectSystems(item) {
  const set = new Set()
  if (Array.isArray(item?.system_type_names)) {
    item.system_type_names.forEach((s) => {
      const t = String(s || '').trim()
      if (t) set.add(t)
    })
  }
  const raw = String(item?.system_type_name || '').trim()
  if (raw) {
    raw.split(/\s*\+\s*/).forEach((s) => {
      const t = s.trim()
      if (t) set.add(t)
    })
  }
  return [...set]
}

function toDot(val) {
  const n = Number(val)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/**
 * @param {Array} items
 * @param {{ daysKey?: 'daysUntil'|'daysOverdue', prefer?: 'min'|'max' }} opts
 */
export function mergeAlertItems(items, { daysKey = 'daysUntil', prefer = 'min' } = {}) {
  // Pass 1: gom theo tên + đợt + ngày
  const byTriple = new Map()

  ;(Array.isArray(items) ? items : []).forEach((item) => {
    if (!item) return
    const nameKey = normalizeName(item.building_name)
    const dateKey = normalizeDate(item.dueDate || item.ngay_du_kien)
    const dotKey = toDot(item.so_thu_tu_dot)
    if (!nameKey || !dateKey) return

    const key = `${nameKey}|${dotKey}|${dateKey}`
    const systems = collectSystems(item)
    const existing = byTriple.get(key)

    if (!existing) {
      byTriple.set(key, {
        ...item,
        dueDate: dateKey,
        so_thu_tu_dot: dotKey || item.so_thu_tu_dot,
        _systems: systems,
        _dots: dotKey ? [dotKey] : [],
      })
      return
    }

    systems.forEach((s) => {
      if (s && !existing._systems.includes(s)) existing._systems.push(s)
    })
    if (dotKey && !existing._dots.includes(dotKey)) existing._dots.push(dotKey)

    const nextVal = Number(item[daysKey]) || 0
    const prevVal = Number(existing[daysKey]) || 0
    if (prefer === 'max' ? nextVal > prevVal : nextVal < prevVal) {
      existing[daysKey] = nextVal
      if (item.ngay_du_kien) existing.ngay_du_kien = item.ngay_du_kien
    }
  })

  // Pass 2: nếu vẫn trùng tên + ngày (đợt lệch giữa hệ thống) → gom tiếp
  const byNameDate = new Map()
  byTriple.forEach((row) => {
    const nameKey = normalizeName(row.building_name)
    const dateKey = normalizeDate(row.dueDate || row.ngay_du_kien)
    const key = `${nameKey}|${dateKey}`
    const existing = byNameDate.get(key)
    if (!existing) {
      byNameDate.set(key, row)
      return
    }

    ;(row._systems || []).forEach((s) => {
      if (s && !existing._systems.includes(s)) existing._systems.push(s)
    })
    ;(row._dots || []).forEach((d) => {
      if (d && !existing._dots.includes(d)) existing._dots.push(d)
    })

    const nextVal = Number(row[daysKey]) || 0
    const prevVal = Number(existing[daysKey]) || 0
    if (prefer === 'max' ? nextVal > prevVal : nextVal < prevVal) {
      existing[daysKey] = nextVal
    }
    // Giữ đợt nhỏ nhất để hiển thị
    const dots = existing._dots.filter(Boolean).sort((a, b) => a - b)
    existing._dots = dots
    if (dots.length) existing.so_thu_tu_dot = dots[0]
  })

  return [...byNameDate.values()].map((row) => {
    const systems = row._systems || []
    const dots = (row._dots || []).filter(Boolean).sort((a, b) => a - b)
    delete row._systems
    delete row._dots
    return {
      ...row,
      so_thu_tu_dot: dots[0] || row.so_thu_tu_dot,
      so_thu_tu_dot_list: dots,
      system_type_names: systems,
      system_type_name: systems.length ? systems.join(' + ') : (row.system_type_name || ''),
    }
  })
}
