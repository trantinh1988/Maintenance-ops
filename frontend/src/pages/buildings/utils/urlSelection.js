const EMPTY_FILTERS = { category: null, zone: null, building: null }

const toId = (value) => {
  if (value == null || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export const hasUrlSelection = (searchParams) =>
  searchParams.has('category') ||
  searchParams.has('zone') ||
  searchParams.has('building') ||
  searchParams.has('detail')

export const parseBuildingsSearchParams = (searchParams) => {
  const filters = {
    category: toId(searchParams.get('category')),
    zone: toId(searchParams.get('zone')),
    building: toId(searchParams.get('building')),
  }

  // Cascade: invalid parent clears children in URL parse as well
  if (filters.category == null) {
    filters.zone = null
    filters.building = null
  } else if (filters.zone == null) {
    filters.building = null
  }

  const detailFlag =
    searchParams.get('detail') === '1' || searchParams.get('detail') === 'true'

  return {
    filters,
    detailOpen: Boolean(detailFlag && filters.building != null),
  }
}

export const buildBuildingsSearchParams = ({ filters, detailOpen }) => {
  const params = new URLSearchParams()
  const f = filters || EMPTY_FILTERS

  if (f.category != null) params.set('category', String(f.category))
  if (f.zone != null) params.set('zone', String(f.zone))
  if (f.building != null) params.set('building', String(f.building))
  if (detailOpen && f.building != null) params.set('detail', '1')

  return params
}

export const filtersEqual = (a, b) =>
  (a?.category ?? null) === (b?.category ?? null) &&
  (a?.zone ?? null) === (b?.zone ?? null) &&
  (a?.building ?? null) === (b?.building ?? null)

export const BUILDINGS_LIST_PATH = '/buildings/list'

/** Location object for returning to Split-View with selection intact. */
export const buildBuildingsListLocation = ({ filters, detailOpen }) => {
  const query = buildBuildingsSearchParams({ filters, detailOpen }).toString()
  return {
    pathname: BUILDINGS_LIST_PATH,
    search: query ? `?${query}` : '',
  }
}

/** React Router location.state payload when opening Dashboard from the list. */
export const buildFromBuildingsNavState = ({ filters, detailOpen }) => ({
  fromBuildings: buildBuildingsListLocation({ filters, detailOpen }),
})

export const resolveBuildingsReturnLocation = (locationState, fallbackSelection) => {
  const from = locationState?.fromBuildings
  if (from?.pathname) {
    return {
      pathname: from.pathname,
      search: from.search || '',
    }
  }

  if (fallbackSelection?.filters) {
    return buildBuildingsListLocation({
      filters: fallbackSelection.filters,
      detailOpen: Boolean(fallbackSelection.detailOpen),
    })
  }

  return { pathname: BUILDINGS_LIST_PATH, search: '' }
}
