/** Pure helpers for the buildings category → zone → building tree. */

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

export const flattenBuildingsFromTree = (nodes) => {
  const buildings = []
  const walk = (list) => {
    ;(list || []).forEach((node) => {
      if (node.building_type === 'building') buildings.push(node)
      if (node.children) walk(node.children)
    })
  }
  walk(nodes)
  return buildings.slice().sort((a, b) => (a.id || 0) - (b.id || 0))
}

export const getCategories = (buildingsTree) => {
  const categories = []
  const collect = (nodes) => {
    ;(nodes || []).forEach((node) => {
      if (node.building_type === 'category') categories.push(node)
      if (node.children) collect(node.children)
    })
  }
  collect(buildingsTree)
  return categories
}

export const getZones = (buildingsTree) => {
  const zones = []
  const collect = (nodes) => {
    ;(nodes || []).forEach((node) => {
      if (node.building_type === 'zone') zones.push(node)
      if (node.children) collect(node.children)
    })
  }
  collect(buildingsTree)
  return zones
}

export const getZonesByCategory = (buildingsTree, categoryId) => {
  const findCategory = (nodes) => {
    for (const node of nodes || []) {
      if (node.id === categoryId && node.building_type === 'category') return node
      if (node.children) {
        const found = findCategory(node.children)
        if (found) return found
      }
    }
    return null
  }
  return findCategory(buildingsTree)?.children || []
}

export const getBuildingsByZone = (buildingsTree, zoneId) => {
  const findZone = (nodes) => {
    for (const node of nodes || []) {
      if (node.id === zoneId && node.building_type === 'zone') return node
      if (node.children) {
        const found = findZone(node.children)
        if (found) return found
      }
    }
    return null
  }
  return findZone(buildingsTree)?.children || []
}

export const getCategoryAndZoneForBuilding = (buildingsTree, buildingId) => {
  if (!buildingId || !buildingsTree?.length) return null
  const walk = (nodes, parentCategory = null) => {
    for (const node of nodes || []) {
      let currentCategory = parentCategory
      if (node.building_type === 'category') currentCategory = node.id
      if (node.building_type === 'zone' && node.children) {
        if (node.children.some((child) => child.id === buildingId)) {
          return { categoryId: currentCategory, zoneId: node.id }
        }
      }
      if (node.children) {
        const found = walk(node.children, currentCategory)
        if (found) return found
      }
    }
    return null
  }
  return walk(buildingsTree)
}

export const getZoneForBuilding = (buildingsTree, buildingId) =>
  getCategoryAndZoneForBuilding(buildingsTree, buildingId)?.zoneId ?? null

export const getBuildingsByCategory = (buildingsTree, categoryId) => {
  const zones = getZonesByCategory(buildingsTree, categoryId)
  const buildings = []
  zones.forEach((zone) => {
    if (zone.children) buildings.push(...zone.children)
  })
  return buildings
}
