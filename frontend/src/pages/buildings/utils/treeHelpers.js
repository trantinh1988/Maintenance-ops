/** Sắp xếp đệ quy các node trong tree theo ID tăng dần. */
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

/** Duyệt cây đệ quy, thu thập tất cả node thành mảng phẳng. */
export const flattenTreeNodes = (nodes) => {
  const result = []
  const walk = (list) => {
    list.forEach(({ children, ...nodeData }) => {
      result.push(nodeData)
      if (children?.length) walk(children)
    })
  }
  walk(nodes)
  return result
}

/**
 * Công trình thuộc cây Danh mục → Khu vực.
 * Bản ghi tạo tạm khi ghi sự cố (không nằm dưới danh mục) trả về false.
 */
export const isCatalogBuilding = (building, byId) => {
  if (!building || building.building_type !== 'building' || !byId) return false
  const parentKey = building.parent ?? building.parent_id
  if (parentKey == null || parentKey === '') return false

  const seen = new Set()
  let currentId = parentKey
  while (currentId != null && currentId !== '' && !seen.has(String(currentId))) {
    seen.add(String(currentId))
    const parent = byId.get(String(currentId))
    if (!parent) return false
    if (parent.building_type === 'building') return false
    if (parent.building_type === 'category') return true
    currentId = parent.parent ?? parent.parent_id
  }
  return false
}

/** Đếm công trình (building_type === 'building') trong subtree. */
export const countBuildingsInSubtree = (node) => {
  if (!node || !Array.isArray(node.children) || node.children.length === 0) return 0
  let count = 0
  for (const child of node.children) {
    if (!child) continue
    if (child.building_type === 'building') {
      count += 1
    } else if (Array.isArray(child.children) && child.children.length > 0) {
      count += countBuildingsInSubtree(child)
    }
  }
  return count
}

export const getCategoriesFromTree = (buildingsTree) => {
  if (!buildingsTree || !Array.isArray(buildingsTree)) return []
  return buildingsTree.filter((node) => node.building_type === 'category')
}

export const getZonesByCategoryFromTree = (buildingsTree, categoryId) => {
  if (!buildingsTree || !Array.isArray(buildingsTree) || !categoryId) return []
  const category = buildingsTree.find(
    (node) => String(node.id) === String(categoryId) && node.building_type === 'category'
  )
  if (!category || !category.children) return []
  return category.children.filter((node) => node.building_type === 'zone')
}

export const getBuildingsByZoneFromTree = (buildingsTree, zoneId) => {
  if (!buildingsTree || !Array.isArray(buildingsTree) || !zoneId) return []

  const findZone = (nodes) => {
    for (const node of nodes) {
      if (node.id === zoneId && node.building_type === 'zone') {
        return node
      }
      if (node.children) {
        const found = findZone(node.children)
        if (found) return found
      }
    }
    return null
  }

  const zone = findZone(buildingsTree)
  if (!zone || !zone.children) return []
  return zone.children.filter((node) => node.building_type === 'building')
}

export const filterBuildingsList = (buildings, buildingsTree, filters, getBuildingsByZone) => {
  let filtered = [...buildings]

  if (filters.category) {
    const category = buildingsTree.find(
      (node) => node.id === filters.category && node.building_type === 'category'
    )
    if (category) {
      const getAllBuildingIds = (nodes) => {
        let ids = []
        for (const node of nodes) {
          if (node.building_type === 'building') {
            ids.push(node.id)
          }
          if (node.children) {
            ids = ids.concat(getAllBuildingIds(node.children))
          }
        }
        return ids
      }
      const categoryBuildingIds = getAllBuildingIds(category.children || [])
      filtered = filtered.filter((b) => categoryBuildingIds.includes(b.id))
    }
  }

  if (filters.zone) {
    const zoneBuildingIds = getBuildingsByZone(filters.zone).map((b) => b.id)
    filtered = filtered.filter((b) => zoneBuildingIds.includes(b.id))
  }

  if (filters.building) {
    filtered = filtered.filter((b) => b.id === filters.building)
  }

  return filtered
}

export const filterBuildingsTree = (buildingsTree, filters) => {
  if (!buildingsTree || !Array.isArray(buildingsTree)) return buildingsTree

  if (!filters.category && !filters.zone && !filters.building) {
    return buildingsTree
  }

  if (filters.category) {
    const category = buildingsTree.find(
      (node) => node.id === filters.category && node.building_type === 'category'
    )
    if (category) {
      if (filters.zone) {
        const zone = category.children?.find(
          (node) => node.id === filters.zone && node.building_type === 'zone'
        )
        if (zone) {
          if (filters.building) {
            const building = zone.children?.find(
              (node) => node.id === filters.building && node.building_type === 'building'
            )
            if (building) {
              return [
                {
                  ...category,
                  children: [
                    {
                      ...zone,
                      children: [building],
                    },
                  ],
                },
              ]
            }
            return []
          }
          return [
            {
              ...category,
              children: [zone],
            },
          ]
        }
        return []
      }
      return [category]
    }
    return []
  }

  return buildingsTree
}
