const STORAGE_KEY = 'buildings-split-selection-v1'

const EMPTY_FILTERS = { category: null, zone: null, building: null }

export const loadSelection = () => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return {
      filters: {
        category: parsed?.filters?.category ?? null,
        zone: parsed?.filters?.zone ?? null,
        building: parsed?.filters?.building ?? null,
      },
      detailOpen: Boolean(parsed?.detailOpen),
    }
  } catch {
    return null
  }
}

export const saveSelection = ({ filters, detailOpen }) => {
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        filters: filters || EMPTY_FILTERS,
        detailOpen: Boolean(detailOpen),
      })
    )
  } catch {
    // ignore quota / private mode
  }
}

/** Drop stale ids after tree reload so UI never points at missing nodes. */
export const sanitizeFiltersAgainstTree = (filters, buildingsTree) => {
  const next = {
    category: filters?.category ?? null,
    zone: filters?.zone ?? null,
    building: filters?.building ?? null,
  }

  if (!Array.isArray(buildingsTree) || buildingsTree.length === 0) {
    return { ...EMPTY_FILTERS }
  }

  const category = buildingsTree.find(
    (n) => n.id === next.category && n.building_type === 'category'
  )
  if (!category) {
    return { ...EMPTY_FILTERS }
  }

  if (next.zone != null) {
    const zone = category.children?.find(
      (n) => n.id === next.zone && n.building_type === 'zone'
    )
    if (!zone) {
      return { category: next.category, zone: null, building: null }
    }

    if (next.building != null) {
      const building = zone.children?.find(
        (n) => n.id === next.building && n.building_type === 'building'
      )
      if (!building) {
        return { category: next.category, zone: next.zone, building: null }
      }
    }
  } else {
    next.building = null
  }

  return next
}

const normalizeName = (name) =>
  String(name || '')
    .toLowerCase()
    .normalize('NFC')
    .trim()

const findNodeByNameHints = (nodes, hints) => {
  if (!Array.isArray(nodes) || !nodes.length) return null
  const normalizedHints = hints.map(normalizeName).filter(Boolean)

  for (const hint of normalizedHints) {
    const exact = nodes.find((n) => normalizeName(n.name) === hint)
    if (exact) return exact
  }
  for (const hint of normalizedHints) {
    const partial = nodes.find((n) => normalizeName(n.name).includes(hint))
    if (partial) return partial
  }
  return null
}

/**
 * Preferred landing selection when page opens with no valid category/zone.
 * Prefer: Siêu thị Coopmart → KV Hồ Chí Minh; fallback first category / first zone.
 */
export const resolveDefaultSelection = (buildingsTree) => {
  if (!Array.isArray(buildingsTree) || buildingsTree.length === 0) {
    return { ...EMPTY_FILTERS }
  }

  const categories = buildingsTree.filter((n) => n.building_type === 'category')
  if (!categories.length) return { ...EMPTY_FILTERS }

  const category =
    findNodeByNameHints(categories, [
      'siêu thị coopmart',
      'sieu thi coopmart',
      'coopmart',
    ]) || categories[0]

  const zones = (category.children || []).filter((n) => n.building_type === 'zone')
  const zone =
    findNodeByNameHints(zones, [
      'kv hồ chí minh',
      'kv ho chi minh',
      'hồ chí minh',
      'ho chi minh',
    ]) || zones[0] || null

  return {
    category: category.id,
    zone: zone?.id ?? null,
    building: null,
  }
}
