/** Bootstrap + poll search index into IndexedDB (non-blocking). */
import { useEffect, useRef, useState } from 'react'
import api from '../../../utils/api'
import { setVisibleInterval } from '../../../utils/visibilityPoll'
import {
  POLL_INTERVAL_MS,
  SEARCH_INDEX_API,
} from '../constants'
import {
  clearSearchCache,
  loadSearchCache,
  mergeIndexItems,
  saveSearchCache,
} from '../lib/idbStore'

function scheduleIdle(fn) {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    return window.requestIdleCallback(() => fn(), { timeout: 2500 })
  }
  return setTimeout(fn, 0)
}

function cancelIdle(handle) {
  if (typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
    try {
      window.cancelIdleCallback(handle)
      return
    } catch {
      /* fall through */
    }
  }
  clearTimeout(handle)
}

async function fetchIndex(since) {
  const params = since ? { since } : undefined
  const { data } = await api.get(SEARCH_INDEX_API, {
    params,
    timeout: 45000,
    skipConcurrencyQueue: true,
  })
  return data
}

/**
 * @param {boolean} enabled
 * @returns {{ items: object[], ready: boolean, syncing: boolean }}
 */
export function useSearchIndex(enabled) {
  const [items, setItems] = useState([])
  const [ready, setReady] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const itemsRef = useRef([])
  const serverTimeRef = useRef(null)
  const syncingRef = useRef(false)

  useEffect(() => {
    itemsRef.current = items
  }, [items])

  useEffect(() => {
    if (!enabled) {
      setItems([])
      setReady(false)
      serverTimeRef.current = null
      clearSearchCache()
      return undefined
    }

    let cancelled = false

    const applyPayload = async (payload, baseItems) => {
      const mode = payload?.mode || 'full'
      let next
      if (mode === 'delta') {
        next = mergeIndexItems(baseItems, payload.upserts || [], payload.deletes || [])
      } else {
        next = Array.isArray(payload?.upserts) ? payload.upserts : []
      }
      const serverTime = payload?.server_time || null
      serverTimeRef.current = serverTime
      if (!cancelled) {
        setItems(next)
        setReady(true)
      }
      await saveSearchCache({ items: next, serverTime })
      return next
    }

    const sync = async ({ forceFull = false } = {}) => {
      if (syncingRef.current) return
      syncingRef.current = true
      if (!cancelled) setSyncing(true)
      try {
        const since = forceFull ? null : serverTimeRef.current
        const payload = await fetchIndex(since)
        if (cancelled) return
        await applyPayload(payload, itemsRef.current)
      } catch (err) {
        console.warn('[BotSearch] sync failed:', err?.message || err)
        if (!cancelled && itemsRef.current.length === 0) {
          setReady(true)
        }
      } finally {
        syncingRef.current = false
        if (!cancelled) setSyncing(false)
      }
    }

    const idleHandle = scheduleIdle(async () => {
      if (cancelled) return
      const cached = await loadSearchCache()
      if (cancelled) return

      // Schema cũ (thiếu type mới) → bỏ cache, bắt buộc full sync
      if (cached.stale) {
        await clearSearchCache()
        itemsRef.current = []
        serverTimeRef.current = null
        if (!cancelled) {
          setItems([])
          setReady(false)
        }
        await sync({ forceFull: true })
        return
      }

      if (cached.items.length) {
        itemsRef.current = cached.items
        serverTimeRef.current = cached.serverTime
        setItems(cached.items)
        setReady(true)
      }
      await sync({ forceFull: !cached.serverTime })
    })

    const clearPoll = setVisibleInterval(() => {
      sync({ forceFull: false })
    }, POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      cancelIdle(idleHandle)
      clearPoll()
    }
  }, [enabled])

  return { items, ready, syncing }
}
