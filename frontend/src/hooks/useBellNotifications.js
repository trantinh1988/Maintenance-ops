import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import api, { getResponseData } from '../utils/api'
import {
  computeBackoffUntilMs,
  shouldSkipFetchDueToBackoff,
} from '../utils/incidentRepairQuery'
import { setVisibleInterval } from '../utils/visibilityPoll'
import { isWarehouseKeeperRole } from '../utils/permissions'
import { countUnreadBellJobs } from '../utils/bellMessages'

const FEED_POLL_MS = 15000
const MATERIALS_POLL_MS = 60 * 1000
// Chuông gom theo phiếu nên lấy đủ sự kiện để còn nhiều dòng (backend tối đa 50).
const RECENT_LIMIT = 50
const POLL_LIMIT = 20
const MAX_ITEMS = 50
const LEGACY_SESSION_KEYS = ['mo_bell_feed_last_id', 'mo_bell_feed_seen_id']

// Mốc "đã xem" theo người dùng: giữ qua F5 và phiên mới, máy dùng chung không lẫn người.
const seenKey = (userId) => `mo_bell_seen:${userId}`

function readSeen(userId) {
  try {
    const raw = localStorage.getItem(seenKey(userId))
    if (raw == null) return null
    const v = Number(raw)
    return Number.isFinite(v) && v >= 0 ? v : null
  } catch {
    return null
  }
}

function writeSeen(userId, id) {
  try {
    localStorage.setItem(seenKey(userId), String(id))
  } catch {
    // ignore
  }
}

// Ảnh hiện trường gộp ở backend: dòng mới (photo_count lớn hơn) thay dòng cũ đã bị xóa.
const photoKey = (r) =>
  r?.event_type === 'work_photo_uploaded'
    ? `${r.actor_id}:${r.entity_type}:${r.entity_id}:${r.metadata?.work_date || ''}`
    : null
const photoCountOf = (r) => Number(r?.metadata?.photo_count) || 1

export function mergeBellRows(prev, rows) {
  const known = new Set(prev.map((r) => r.id))
  const fresh = rows.filter((r) => !known.has(r.id))
  const superseded = new Map()
  fresh.forEach((r) => {
    const key = photoKey(r)
    if (key) superseded.set(key, Math.max(superseded.get(key) || 0, photoCountOf(r)))
  })
  const kept = prev.filter((r) => {
    const key = photoKey(r)
    return !key || !superseded.has(key) || photoCountOf(r) >= superseded.get(key)
  })
  return [...kept, ...fresh].slice(-MAX_ITEMS)
}

function maxId(rows, start = 0) {
  return rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), start)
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
 * Chuông: nạp sự kiện gần nhất khi mở app (`/bell-feed/?recent=1`), sau đó poll `after_id`.
 * Chưa đọc = id > mốc đã xem. Thủ kho chỉ có công cụ - dụng cụ quá hạn trả (không đọc /bell-feed/).
 */
export default function useBellNotifications(user) {
  const userId = user?.id
  const isWarehouse = isWarehouseKeeperRole(user)

  const [events, setEvents] = useState([])
  const [seenId, setSeenId] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [materialsOverdueCount, setMaterialsOverdueCount] = useState(0)
  const [materialsOverdueItems, setMaterialsOverdueItems] = useState([])
  const [materialsLoaded, setMaterialsLoaded] = useState(false)

  const cursorRef = useRef(0)
  const seenRef = useRef(0)
  const loadedRef = useRef(false)
  const feedFetchingRef = useRef(false)
  const materialsFetchingRef = useRef(false)
  const backoffUntilRef = useRef(0)
  const soundArmedRef = useRef(false)

  useEffect(() => {
    try {
      LEGACY_SESSION_KEYS.forEach((key) => sessionStorage.removeItem(key))
    } catch {
      // ignore
    }
    const arm = () => {
      soundArmedRef.current = true
    }
    window.addEventListener('pointerdown', arm, { once: true })
    return () => window.removeEventListener('pointerdown', arm)
  }, [])

  useEffect(() => {
    if (!userId) return undefined

    setEvents([])
    setLoaded(false)
    cursorRef.current = 0
    loadedRef.current = false

    const updateSeen = (id) => {
      seenRef.current = id
      setSeenId(id)
      writeSeen(userId, id)
    }

    const loadRecent = async () => {
      const res = await api.get('/bell-feed/', {
        params: { recent: 1, limit: RECENT_LIMIT },
        timeout: 10000,
      })
      const rows = Array.isArray(res.data?.results) ? res.data.results : []
      const cursor = Number(res.data?.cursor_id) || maxId(rows)
      cursorRef.current = cursor
      const stored = readSeen(userId)
      // Lần đầu dùng chuông trên máy này: coi như đã xem hết, không đổ dồn số cũ.
      if (stored == null) updateSeen(cursor)
      else {
        seenRef.current = stored
        setSeenId(stored)
      }
      setEvents(rows)
      loadedRef.current = true
      setLoaded(true)
    }

    const pollFeed = async () => {
      // Thủ kho: chuông chỉ có Công cụ - Dụng cụ — không đọc sự kiện công việc.
      if (isWarehouse) return
      if (feedFetchingRef.current) return
      if (shouldSkipFetchDueToBackoff(backoffUntilRef.current)) return
      feedFetchingRef.current = true
      try {
        if (!loadedRef.current) {
          await loadRecent()
          return
        }
        const res = await api.get('/bell-feed/', {
          params: { after_id: cursorRef.current, limit: POLL_LIMIT },
          timeout: 10000,
        })
        const rows = Array.isArray(res.data?.results) ? res.data.results : []
        const rowMax = maxId(rows, cursorRef.current)
        const serverCursor = Number(res.data?.cursor_id) || 0
        cursorRef.current = rows.length < POLL_LIMIT && serverCursor > rowMax ? serverCursor : rowMax
        if (rows.length === 0) return

        setEvents((prev) => mergeBellRows(prev, rows))
        if (rows.some((r) => Number(r.id) > seenRef.current)) tryBeep(soundArmedRef)
      } catch (err) {
        const backoff = computeBackoffUntilMs(err)
        if (backoff) backoffUntilRef.current = backoff
      } finally {
        feedFetchingRef.current = false
      }
    }

    const pollMaterials = async () => {
      if (!isWarehouse) return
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
        setMaterialsLoaded(true)
      } catch (err) {
        const backoff = computeBackoffUntilMs(err)
        if (backoff) backoffUntilRef.current = backoff
      } finally {
        materialsFetchingRef.current = false
      }
    }

    const initialDelay = setTimeout(() => {
      pollFeed()
      pollMaterials()
    }, isWarehouse ? 800 : 1500)

    const clearFeedPoll = isWarehouse ? () => {} : setVisibleInterval(pollFeed, FEED_POLL_MS)
    const clearMaterialsPoll = isWarehouse
      ? setVisibleInterval(pollMaterials, MATERIALS_POLL_MS)
      : () => {}

    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      pollFeed()
      pollMaterials()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      clearTimeout(initialDelay)
      clearFeedPoll()
      clearMaterialsPoll()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [userId, isWarehouse])

  // Đếm theo dòng chuông (cùng phiếu + cùng ngày = một dòng), không theo từng sự kiện.
  const unreadCount = useMemo(() => countUnreadBellJobs(events, seenId), [events, seenId])

  const markAllSeen = useCallback(() => {
    soundArmedRef.current = true
    if (!userId) return
    const next = Math.max(seenRef.current, cursorRef.current, maxId(events))
    if (next === seenRef.current) return
    seenRef.current = next
    setSeenId(next)
    writeSeen(userId, next)
  }, [events, userId])

  return {
    events,
    loaded,
    seenId,
    unreadCount,
    materialsOverdueCount,
    materialsOverdueItems,
    materialsLoaded,
    isWarehouse,
    markAllSeen,
    badgeCount: unreadCount + (isWarehouse ? materialsOverdueCount : 0),
  }
}
