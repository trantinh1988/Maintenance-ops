import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { loadSelection, saveSelection } from '../utils/selectionStorage'
import {
  buildBuildingsSearchParams,
  filtersEqual,
  hasUrlSelection,
  parseBuildingsSearchParams,
} from '../utils/urlSelection'

const EMPTY_FILTERS = { category: null, zone: null, building: null }

/**
 * Bidirectional sync: URL search params ↔ selection state ↔ sessionStorage.
 * URL wins on first load when present; otherwise sessionStorage; else empty.
 */
const useBuildingsSelectionSync = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const writingUrlRef = useRef(false)
  const searchParamsRef = useRef(searchParams)
  const initialRef = useRef(null)

  searchParamsRef.current = searchParams

  if (!initialRef.current) {
    if (hasUrlSelection(searchParams)) {
      initialRef.current = parseBuildingsSearchParams(searchParams)
    } else {
      const saved = loadSelection()
      initialRef.current = saved || { filters: EMPTY_FILTERS, detailOpen: false }
    }
  }

  const [filters, setFilters] = useState(initialRef.current.filters)
  const [detailOpen, setDetailOpen] = useState(
    Boolean(initialRef.current.detailOpen && initialRef.current.filters.building)
  )

  // State → URL + sessionStorage
  useEffect(() => {
    saveSelection({ filters, detailOpen })

    const next = buildBuildingsSearchParams({ filters, detailOpen })
    const nextStr = next.toString()
    if (nextStr === searchParamsRef.current.toString()) return

    writingUrlRef.current = true
    setSearchParams(next, { replace: true })
  }, [filters, detailOpen, setSearchParams])

  // URL → State (browser back/forward or shared link)
  useEffect(() => {
    if (writingUrlRef.current) {
      writingUrlRef.current = false
      return
    }

    const parsed = hasUrlSelection(searchParams)
      ? parseBuildingsSearchParams(searchParams)
      : { filters: EMPTY_FILTERS, detailOpen: false }

    setFilters((prev) => (filtersEqual(prev, parsed.filters) ? prev : parsed.filters))
    setDetailOpen((prev) => {
      const next = Boolean(parsed.detailOpen && parsed.filters.building)
      return prev === next ? prev : next
    })
  }, [searchParams])

  return { filters, setFilters, detailOpen, setDetailOpen }
}

export default useBuildingsSelectionSync
