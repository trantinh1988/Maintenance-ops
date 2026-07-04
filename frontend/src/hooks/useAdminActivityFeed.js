import { useEffect, useRef } from 'react'
import { message } from 'antd'
import api from '../utils/api'
import { isAdminRole } from '../utils/permissions'
import formatAdminActivityMessage from '../utils/adminActivityMessages'
import { setVisibleInterval } from '../utils/visibilityPoll'

const SESSION_KEY = 'mo_admin_feed_last_id'
const POLL_MS = 10000

let messageConfigured = false

function ensureMessageConfig() {
  if (messageConfigured) return
  messageConfigured = true
  message.config({
    top: 24,
    maxCount: 3,
    duration: 4,
  })
}

function readLastId() {
  try {
    const v = Number(sessionStorage.getItem(SESSION_KEY))
    return Number.isFinite(v) && v >= 0 ? v : 0
  } catch {
    return 0
  }
}

function writeLastId(id) {
  try {
    sessionStorage.setItem(SESSION_KEY, String(id))
  } catch {
    // ignore
  }
}

/**
 * Poll admin activity feed and show top toast for events by other users.
 * Only active for role admin; no-op for everyone else.
 */
export default function useAdminActivityFeed(user) {
  const lastIdRef = useRef(readLastId())
  const fetchingRef = useRef(false)
  const bootstrappedRef = useRef(lastIdRef.current > 0)

  useEffect(() => {
    if (!isAdminRole(user)) return undefined

    ensureMessageConfig()

    const bootstrap = async () => {
      if (bootstrappedRef.current) return
      try {
        const res = await api.get('/admin-activity-feed/', {
          params: { bootstrap: 1 },
          timeout: 10000,
        })
        const latestId = Number(res.data?.latest_id) || 0
        lastIdRef.current = latestId
        writeLastId(latestId)
        bootstrappedRef.current = true
      } catch {
        bootstrappedRef.current = true
      }
    }

    const poll = async () => {
      if (fetchingRef.current) return
      if (!bootstrappedRef.current) {
        await bootstrap()
        return
      }
      fetchingRef.current = true
      try {
        const res = await api.get('/admin-activity-feed/', {
          params: { after_id: lastIdRef.current, limit: 20 },
          timeout: 10000,
        })
        const results = res.data?.results || []
        if (!results.length) return

        const adminId = user?.id
        for (const event of results) {
          if (event.id > lastIdRef.current) {
            lastIdRef.current = event.id
          }
          if (event.actor_id != null && adminId != null && event.actor_id === adminId) {
            continue
          }
          const text = formatAdminActivityMessage(event)
          if (text) {
            message.info(text)
          }
        }
        writeLastId(lastIdRef.current)
      } catch {
        // silent — next poll retries
      } finally {
        fetchingRef.current = false
      }
    }

    bootstrap().then(() => {
      poll()
    })

    const clearPoll = setVisibleInterval(poll, POLL_MS)
    return () => clearPoll()
  }, [user?.id])
}
