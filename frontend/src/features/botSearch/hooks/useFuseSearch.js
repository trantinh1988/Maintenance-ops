/**
 * Hybrid search:
 * 1) Fuse.js local (case-insensitive, không dấu, xếp hạng IR)
 * 2) Live API bổ sung dữ liệu cũ — merge + re-rank
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import api from '../../../utils/api'
import { canAccessPath } from '../../../utils/permissions'
import {
  DEBOUNCE_MS,
  LIVE_DEBOUNCE_MS,
  MAX_RESULTS,
  SEARCH_LIVE_API,
  TYPE_TO_PATH,
} from '../constants'
import {
  createFuse,
  parseSearchQuery,
  relevanceScore,
  searchLocal,
} from '../lib/fuseSearch'

function stripFuseFields(item) {
  const {
    _titleNorm, _keywordsNorm, _statusNorm, _typeNorm, _blobNorm, ...clean
  } = item
  return clean
}

function filterByPermission(items, user) {
  const out = []
  for (const item of items) {
    const pathHint = TYPE_TO_PATH[item.type]
    if (pathHint && user && !canAccessPath(user, pathHint)) continue
    out.push(item)
  }
  return out
}

/** Gộp local + remote, xếp hạng lại theo cùng công thức relevance. */
function mergeAndRank(local, remote, query, limit) {
  const parsed = parseSearchQuery(query)
  const map = new Map()

  for (const item of local || []) {
    if (item?.id) map.set(item.id, item)
  }
  for (const item of remote || []) {
    if (item?.id && !map.has(item.id)) map.set(item.id, item)
  }

  const scored = Array.from(map.values()).map((item) => ({
    item,
    score: relevanceScore(item, parsed, null, null),
  }))
  scored.sort((a, b) => b.score - a.score || (a.item.title || '').localeCompare(b.item.title || '', 'vi'))
  return scored.slice(0, limit).map((s) => stripFuseFields(s.item))
}

/**
 * @param {object[]} items
 * @param {string} query
 * @param {object|null} user
 * @param {boolean} enabled — modal đang mở
 */
export function useFuseSearch(items, query, user, enabled = true) {
  const [debounced, setDebounced] = useState('')
  const [liveResults, setLiveResults] = useState([])
  const [liveLoading, setLiveLoading] = useState(false)
  const liveSeq = useRef(0)

  useEffect(() => {
    // Chuẩn hóa nhẹ: trim — so khớp không phân biệt hoa thường ở tầng search
    const t = setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [query])

  const fuse = useMemo(() => createFuse(items), [items])

  const localResults = useMemo(() => {
    if (!debounced) return []
    const hits = searchLocal(fuse, debounced, MAX_RESULTS * 2)
    return filterByPermission(hits.map(stripFuseFields), user).slice(0, MAX_RESULTS)
  }, [fuse, debounced, user])

  useEffect(() => {
    if (!enabled || !debounced || debounced.length < 2) {
      setLiveResults([])
      setLiveLoading(false)
      return undefined
    }

    const seq = ++liveSeq.current
    const t = setTimeout(async () => {
      setLiveLoading(true)
      try {
        const { data } = await api.get(SEARCH_LIVE_API, {
          params: { q: debounced, limit: MAX_RESULTS },
          timeout: 20000,
          skipConcurrencyQueue: true,
        })
        if (liveSeq.current !== seq) return
        const remote = filterByPermission(data?.results || [], user)
        setLiveResults(remote)
      } catch (err) {
        if (liveSeq.current === seq) {
          console.warn('[BotSearch] live search failed:', err?.message || err)
          setLiveResults([])
        }
      } finally {
        if (liveSeq.current === seq) setLiveLoading(false)
      }
    }, LIVE_DEBOUNCE_MS)

    return () => {
      clearTimeout(t)
    }
  }, [debounced, enabled, user])

  const results = useMemo(
    () => (debounced ? mergeAndRank(localResults, liveResults, debounced, MAX_RESULTS) : []),
    [localResults, liveResults, debounced],
  )

  return {
    results,
    debouncedQuery: debounced,
    liveLoading,
    localCount: localResults.length,
  }
}
