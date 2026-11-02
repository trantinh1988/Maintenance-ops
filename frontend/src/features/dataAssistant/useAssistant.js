import { useCallback, useEffect, useRef, useState } from 'react'
import api, { getResponseObject } from '../../utils/api'
import { POLL_INTERVAL_MS, POLL_TIMEOUT_MS } from './assistantModel'

const apiError = (err, fallback) => err?.response?.data?.detail || fallback

/**
 * Trạng thái Trợ lý tra cứu. Lịch sử hội thoại nằm ở máy chủ (cache 24 giờ): trình duyệt chỉ gửi câu hỏi mới.
 * Câu hỏi chạy nền ở máy chủ → hỏi tiến trình mỗi giây (`step` = "Đang tra Sự cố…").
 */
export default function useAssistant({ enabled }) {
  const [status, setStatus] = useState(null)
  const [messages, setMessages] = useState([])
  const [conversationId, setConversationId] = useState('')
  const [pending, setPending] = useState(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const loadedRef = useRef(false)
  const pollRef = useRef(null)
  const mountedRef = useRef(true)

  useEffect(() => () => {
    mountedRef.current = false
    clearTimeout(pollRef.current)
  }, [])

  const refreshStatus = useCallback(async () => {
    try {
      const data = getResponseObject(await api.get('/assistant/status/'))
      if (mountedRef.current) setStatus(data)
      return data
    } catch (err) {
      if (mountedRef.current) setLoadError(apiError(err, 'Không tải được Trợ lý tra cứu'))
      return null
    }
  }, [])

  const load = useCallback(async () => {
    if (!enabled || loadedRef.current) return
    loadedRef.current = true
    setLoading(true)
    setLoadError('')
    try {
      const [, conv] = await Promise.all([
        refreshStatus(),
        api.get('/assistant/conversation/').then(getResponseObject),
      ])
      if (!mountedRef.current) return
      setConversationId(conv?.conversation_id || '')
      setMessages(conv?.messages || [])
    } catch (err) {
      loadedRef.current = false
      if (mountedRef.current) setLoadError(apiError(err, 'Không tải được hội thoại'))
    } finally {
      if (mountedRef.current) setLoading(false)
    }
  }, [enabled, refreshStatus])

  const poll = useCallback((jobId, startedAt) => {
    clearTimeout(pollRef.current)
    pollRef.current = setTimeout(async () => {
      if (!mountedRef.current) return
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        setPending(null)
        setMessages((list) => [...list, { role: 'assistant', error: 'Trợ lý không phản hồi kịp. Thử lại sau ít phút.' }])
        return
      }
      try {
        const job = getResponseObject(await api.get(`/assistant/jobs/${jobId}/`))
        if (!mountedRef.current) return
        if (job.state === 'running') {
          setPending((current) => (current ? { ...current, step: job.step || current.step } : current))
          poll(jobId, startedAt)
          return
        }
        setPending(null)
        if (job.message) setMessages((list) => [...list, job.message])
        refreshStatus()
      } catch (err) {
        if (!mountedRef.current) return
        if (err?.response?.status === 404) {
          setPending(null)
          setMessages((list) => [...list, { role: 'assistant', error: 'Mất kết nối với câu hỏi đang chạy. Hỏi lại nhé.' }])
          return
        }
        poll(jobId, startedAt)
      }
    }, POLL_INTERVAL_MS)
  }, [refreshStatus])

  const ask = useCallback(async (text) => {
    const question = String(text || '').trim()
    if (!question || pending) return false
    setMessages((list) => [...list, { role: 'user', text: question, at: new Date().toISOString() }])
    setPending({ question, step: 'Đang gửi câu hỏi…' })
    try {
      const data = getResponseObject(await api.post('/assistant/ask/', {
        message: question,
        conversation_id: conversationId || undefined,
      }))
      setConversationId(data.conversation_id)
      setPending({ question, step: 'Đang phân tích câu hỏi…', jobId: data.job_id })
      poll(data.job_id, Date.now())
      return true
    } catch (err) {
      setPending(null)
      setMessages((list) => [...list, { role: 'assistant', error: apiError(err, 'Không gửi được câu hỏi') }])
      return false
    }
  }, [conversationId, pending, poll])

  const cancel = useCallback(async () => {
    if (!pending?.jobId) return
    try {
      await api.post(`/assistant/jobs/${pending.jobId}/cancel/`)
      setPending((current) => (current ? { ...current, step: 'Đang dừng…' } : current))
    } catch {
      // Câu hỏi có thể đã xong — lần hỏi tiến trình kế tiếp sẽ trả kết quả.
    }
  }, [pending])

  const reset = useCallback(async () => {
    if (pending) return
    const id = conversationId
    setMessages([])
    setConversationId('')
    if (id) {
      try {
        await api.delete(`/assistant/conversation/?id=${id}`)
      } catch {
        // Xóa phía máy chủ lỗi thì hội thoại cũ tự hết hạn sau 24 giờ.
      }
    }
  }, [conversationId, pending])

  return { status, messages, pending, loading, loadError, load, ask, cancel, reset }
}
