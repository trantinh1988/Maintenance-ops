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
  diversifyScheduleByTab,
  looksLikePersonQuery,
  narrowByQueryIntent,
  searchLocal,
  sortByDateDesc,
  sortScheduleNearToday,
} from '../lib/fuseSearch'

function stripFuseFields(item) {
  const {
    _titleNorm, _keywordsNorm, _statusNorm, _typeNorm, _blobNorm, ...clean
  } = item
  return clean
}

const ALLOWED_FAB_TYPES = new Set([
  'Dự án',
  'Hạng mục nhỏ',
  'Sự cố',
  'Sửa chữa',
  'Lịch công tác',
  'Lịch sử bảo trì',
])

function filterByPermission(items, user) {
  const out = []
  for (const item of items) {
    if (!ALLOWED_FAB_TYPES.has(item.type)) continue
    const pathHint = TYPE_TO_PATH[item.type]
    if (pathHint && user && !canAccessPath(user, pathHint)) continue
    out.push(item)
  }
  return out
}

/** Gộp local + remote; thu hẹp theo ý định; sắp xếp ngày gần hôm nay. */
function mergeAndRank(local, remote, query, limit) {
  const map = new Map()

  for (const item of local || []) {
    if (item?.id) map.set(item.id, item)
  }
  for (const item of remote || []) {
    if (item?.id) map.set(item.id, item) // live ưu tiên ghi đè
  }

  let pooled = narrowByQueryIntent(Array.from(map.values()), query)

  // Lịch công tác: bỏ bản gộp cũ `:emp`; dedupe dự án theo (user, project)
  pooled = pooled.filter((i) => !(i.type === 'Lịch công tác' && String(i.id || '').includes(':emp')))

  const seenProj = new Set()
  const deduped = []
  for (const item of pooled) {
    if (item.type === 'Lịch công tác' && item.tab === 'project' && item.project_id != null) {
      const key = `p:${item.user_id || ''}:${item.project_id}`
      if (seenProj.has(key)) continue
      seenProj.add(key)
    }
    // Cùng task + loại → giữ 1
    if (item.type === 'Lịch công tác' && item.task_id != null && item.tab) {
      const tkey = `t:${item.tab}:${item.task_id}:${item.user_id || ''}`
      if (seenProj.has(tkey)) continue
      seenProj.add(tkey)
    }
    deduped.push(item)
  }
  pooled = deduped

  if (looksLikePersonQuery(query)) {
    pooled = diversifyScheduleByTab(sortScheduleNearToday(pooled), limit)
  } else {
    pooled = sortByDateDesc(pooled).slice(0, limit)
  }
  return pooled.map((s) => stripFuseFields(s))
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
    return narrowByQueryIntent(
      filterByPermission(hits.map(stripFuseFields), user),
      debounced,
    ).slice(0, MAX_RESULTS)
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
        const remote = narrowByQueryIntent(
          filterByPermission(data?.results || [], user),
          debounced,
        )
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
