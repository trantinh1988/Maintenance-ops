import { useEffect, useRef, useState } from 'react'
import api, { getResponseData } from '../utils/api'
import {
  computeBackoffUntilMs,
  shouldSkipFetchDueToBackoff,
} from '../utils/incidentRepairQuery'
import { setVisibleInterval } from '../utils/visibilityPoll'
import { isWarehouseKeeperRole } from '../utils/permissions'

const SESSION_LAST_ID = 'mo_bell_feed_last_id'
const SESSION_SEEN_ID = 'mo_bell_feed_seen_id'
const FEED_POLL_MS = 15000
const MATERIALS_POLL_MS = 60 * 1000
const MAX_ITEMS = 30

function readId(key) {
  try {
    const v = Number(sessionStorage.getItem(key))
    return Number.isFinite(v) && v >= 0 ? v : 0
  } catch {
    return 0
  }
}

function writeId(key, id) {
  try {
    sessionStorage.setItem(key, String(id))
  } catch {
    // ignore
  }
}

function tryBeep(soundArmedRef) {
  if (!soundArmedRef.current) return
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext
    if (!AudioContext) return
    const ctx = new AudioContext()
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.value = 880
    gain.gain.value = 0.25
    oscillator.connect(gain)
    gain.connect(ctx.destination)
    oscillator.start()
    oscillator.stop(ctx.currentTime + 0.22)
    oscillator.onended = () => {
      try {
        ctx.close()
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Lightweight realtime bell: poll /bell-feed/ (+ warehouse materials overdue).
 */
export default function useBellNotifications(user) {
  const [events, setEvents] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [materialsOverdueCount, setMaterialsOverdueCount] = useState(0)
  const [materialsOverdueItems, setMaterialsOverdueItems] = useState([])

  const lastIdRef = useRef(readId(SESSION_LAST_ID))
  const seenIdRef = useRef(readId(SESSION_SEEN_ID))
  const bootstrappedRef = useRef(lastIdRef.current > 0)
  const feedFetchingRef = useRef(false)
  const materialsFetchingRef = useRef(false)
  const backoffUntilRef = useRef(0)
  const soundArmedRef = useRef(false)
  const unreadCountRef = useRef(0)

  const isWarehouse = isWarehouseKeeperRole(user)

  useEffect(() => {
    unreadCountRef.current = unreadCount
  }, [unreadCount])

  useEffect(() => {
    const arm = () => {
      soundArmedRef.current = true
    }
    window.addEventListener('pointerdown', arm, { once: true })
    return () => window.removeEventListener('pointerdown', arm)
  }, [])

  useEffect(() => {
    if (!user) return undefined

    const bootstrap = async () => {
      if (bootstrappedRef.current) return
      try {
        const res = await api.get('/bell-feed/', {
          params: { bootstrap: 1 },
          timeout: 10000,
        })
        const latestId = Number(res.data?.latest_id) || 0
        lastIdRef.current = latestId
        if (seenIdRef.current <= 0) {
          seenIdRef.current = latestId
          writeId(SESSION_SEEN_ID, latestId)
        }
        writeId(SESSION_LAST_ID, latestId)
        bootstrappedRef.current = true
      } catch {
        bootstrappedRef.current = true
      }
    }

    const pollFeed = async () => {
      if (feedFetchingRef.current) return
      if (shouldSkipFetchDueToBackoff(backoffUntilRef.current)) return
      if (!bootstrappedRef.current) {
        await bootstrap()
        return
      }
      feedFetchingRef.current = true
      try {
        const res = await api.get('/bell-feed/', {
          params: { after_id: lastIdRef.current, limit: 20 },
          timeout: 10000,
        })
        const rows = Array.isArray(res.data?.results) ? res.data.results : []
        const maxRowId = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), lastIdRef.current)
        const serverCursor = Number(res.data?.cursor_id) || 0
        const nextId = rows.length < 20 && serverCursor > maxRowId ? serverCursor : maxRowId
        if (nextId > lastIdRef.current) {
          lastIdRef.current = nextId
          writeId(SESSION_LAST_ID, nextId)
        }
        if (rows.length === 0) return

        setEvents((prev) => {
          const merged = [...prev, ...rows]
          return merged.slice(-MAX_ITEMS)
        })

        const newUnread = rows.filter((r) => Number(r.id) > seenIdRef.current).length
        if (newUnread > 0) {
          const next = unreadCountRef.current + newUnread
          setUnreadCount(next)
          tryBeep(soundArmedRef)
        }
      } catch (err) {
        const backoff = computeBackoffUntilMs(err)
        if (backoff) backoffUntilRef.current = backoff
      } finally {
        feedFetchingRef.current = false
      }
    }

    const pollMaterials = async () => {
      if (!isWarehouseKeeperRole(user)) return
      if (materialsFetchingRef.current) return
      if (shouldSkipFetchDueToBackoff(backoffUntilRef.current)) return
      materialsFetchingRef.current = true
      try {
        const res = await api.get('/equipment-movements/overdue/', {
          params: { page_size: 20 },
          timeout: 20000,
        })
        const data = getResponseData(res)
        const rows = Array.isArray(data) ? data : data?.results || []
        const count = typeof res.data?.count === 'number' ? res.data.count : rows.length
        setMaterialsOverdueItems(rows.slice(0, 5))
        setMaterialsOverdueCount(count)
      } catch (err) {
        const backoff = computeBackoffUntilMs(err)
        if (backoff) backoffUntilRef.current = backoff
      } finally {
        materialsFetchingRef.current = false
      }
    }

    const initialDelay = setTimeout(() => {
      pollFeed()
      if (isWarehouseKeeperRole(user)) pollMaterials()
    }, isWarehouseKeeperRole(user) ? 800 : 1500)

    const clearFeedPoll = setVisibleInterval(pollFeed, FEED_POLL_MS)
    const clearMaterialsPoll = isWarehouseKeeperRole(user)
      ? setVisibleInterval(pollMaterials, MATERIALS_POLL_MS)
      : () => {}

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      pollFeed()
      if (isWarehouseKeeperRole(user)) pollMaterials()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearTimeout(initialDelay)
      clearFeedPoll()
      clearMaterialsPoll()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [user?.id, user?.role])

  const markSeen = () => {
    const maxFromEvents = events.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0)
    const nextSeen = Math.max(seenIdRef.current, lastIdRef.current, maxFromEvents)
    seenIdRef.current = nextSeen
    writeId(SESSION_SEEN_ID, nextSeen)
    setUnreadCount(0)
    soundArmedRef.current = true
  }

  return {
    events,
    unreadCount,
    materialsOverdueCount,
    materialsOverdueItems,
    isWarehouse,
    markSeen,
    badgeCount: unreadCount + (isWarehouse ? materialsOverdueCount : 0),
  }
}
