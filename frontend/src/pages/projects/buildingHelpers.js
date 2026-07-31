export const sortTreeByIdAsc = (nodes) => {
  if (!Array.isArray(nodes)) return []
  return nodes
    .slice()
    .sort((a, b) => (a.id || 0) - (b.id || 0))
    .map((node) => ({
      ...node,
      children: node.children ? sortTreeByIdAsc(node.children) : node.children,
    }))
}

export const collectCategories = (tree) => {
  const categories = []
  const walk = (nodes) => {
    if (!Array.isArray(nodes)) return
    nodes.forEach((node) => {
      if (node.building_type === 'category') categories.push(node)
      if (node.children) walk(node.children)
    })
  }
  walk(tree)
  return categories
}

export const collectZonesForCategory = (tree, categoryId) => {
  const zones = []
  const findCategory = (nodes) => {
    if (!Array.isArray(nodes)) return null
    for (const node of nodes) {
      if (node.id === categoryId && node.building_type === 'category') return node
      const found = findCategory(node.children)
      if (found) return found
    }
    return null
  }
  const category = findCategory(tree)
  if (!category?.children) return zones
  category.children.forEach((node) => {
    if (node.building_type === 'zone') zones.push(node)
  })
  return zones
}

export const collectBuildingsForZone = (tree, zoneId) => {
  const buildings = []
  const findZone = (nodes) => {
    if (!Array.isArray(nodes)) return null
    for (const node of nodes) {
      if (node.id === zoneId && node.building_type === 'zone') return node
      const found = findZone(node.children)
      if (found) return found
    }
    return null
  }
  const zone = findZone(tree)
  if (!zone?.children) return buildings
  zone.children.forEach((node) => {
    if (node.building_type === 'building') buildings.push(node)
  })
  return buildings
}

export const findBuildingPath = (tree, buildingId) => {
  let categoryId = null
  let zoneId = null
  const walk = (nodes, parentCategory, parentZone) => {
    if (!Array.isArray(nodes)) return false
    for (const node of nodes) {
      const cat = node.building_type === 'category' ? node.id : parentCategory
      const zone = node.building_type === 'zone' ? node.id : parentZone
      if (node.id === buildingId && node.building_type === 'building') {
        categoryId = cat
        zoneId = zone
        return true
      }
      if (walk(node.children, cat, zone)) return true
    }
    return false
  }
  walk(tree, null, null)
  return { categoryId, zoneId }
}

/** Danh sách phẳng tất cả công trình (building_type === 'building') từ cây. */
export const collectAllBuildings = (tree) => {
  const buildings = []
  const walk = (nodes) => {
    if (!Array.isArray(nodes)) return
    nodes.forEach((node) => {
      if (node.building_type === 'building') buildings.push(node)
      if (node.children) walk(node.children)
    })
  }
  walk(tree)
  return buildings.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'vi'))
}

export const resolveBuildingAddressByName = (buildings, buildingName) => {
  const key = String(buildingName || '').trim().toLowerCase()
  if (!key) return ''
  const match = (buildings || []).find(
    (b) => String(b?.name || '').trim().toLowerCase() === key,
  )
  return (match?.address && String(match.address).trim()) || ''
}

export const findBuildingByName = (buildings, buildingName) => {
  const key = String(buildingName || '').trim().toLowerCase()
  if (!key) return null
  return (
    (buildings || []).find((b) => String(b?.name || '').trim().toLowerCase() === key) || null
  )
}
