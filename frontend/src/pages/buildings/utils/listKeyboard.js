/**
 * Arrow / Home / End keyboard navigation for vertical selection lists.
 * Returns the next item id to select, or null if the key was not handled.
 */
export const getNextListItemId = (event, { items, selectedId, getId = (item) => item.id }) => {
  if (!items?.length) return null

  const key = event.key
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return null

  event.preventDefault()

  const ids = items.map(getId)
  const currentIndex = ids.findIndex((id) => id === selectedId)

  if (key === 'Home') return ids[0]
  if (key === 'End') return ids[ids.length - 1]

  if (key === 'ArrowDown') {
    if (currentIndex < 0) return ids[0]
    return ids[Math.min(currentIndex + 1, ids.length - 1)]
  }

  if (key === 'ArrowUp') {
    if (currentIndex < 0) return ids[ids.length - 1]
    return ids[Math.max(currentIndex - 1, 0)]
  }

  return null
}
