import { useState, useRef, useEffect } from 'react'
import { Button, Input, Card, Avatar, Spin, message } from 'antd'
import { RobotOutlined, SendOutlined, CloseOutlined, MessageOutlined } from '@ant-design/icons'
import api from '../utils/api'
import './AIChat.css'

// Configuration
const API_TIMEOUT = 90000 // 90 seconds
const MAX_RETRIES = 2
const RETRY_DELAY = 1000 // 1 second
const FALLBACK_MESSAGE = 'AI assistant is temporarily unavailable.'

const AIChat = () => {
  const [isOpen, setIsOpen] = useState(false)
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content: 'Xin chào! Tôi là trợ lý AI của hệ thống Maintenance-ops. Tôi có thể giúp bạn tra cứu thông tin về công trình, thiết bị, bảo trì, sự cố và các dữ liệu khác trong hệ thống. Bạn cần hỗ trợ gì?',
      timestamp: new Date().toISOString()
    }
  ])
  const [inputValue, setInputValue] = useState('')
  const [loading, setLoading] = useState(false)
  const messagesEndRef = useRef(null)
  const inputRef = useRef(null)
  const abortControllerRef = useRef(null)

  // Debug: Log component mount
  useEffect(() => {
    console.log('✅ AIChat component mounted and ready')
    
    // Cleanup on unmount - abort any pending requests
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
    }
  }, [])

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  useEffect(() => {
    scrollToBottom()
  }, [messages])

  useEffect(() => {
    if (isOpen && inputRef.current) {
      setTimeout(() => {
        inputRef.current?.focus()
      }, 100)
    }
  }, [isOpen])

  const handleSend = async () => {
    if (!inputValue.trim() || loading) return

    const userMessage = {
      role: 'user',
      content: inputValue.trim(),
      timestamp: new Date().toISOString()
    }

    setMessages(prev => [...prev, userMessage])
    const messageToSend = inputValue.trim()
    setInputValue('')
    setLoading(true)

    // Create abort controller for timeout
    abortControllerRef.current = new AbortController()
    const signal = abortControllerRef.current.signal

    // Retry logic
    let lastError = null
    let success = false

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        if (attempt > 0) {
          // Add retry delay
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY))
          console.log(`[AI Chat] Retry attempt ${attempt}/${MAX_RETRIES}`)
        }

        // Create timeout promise
        const timeoutPromise = new Promise((_, reject) => {
          setTimeout(() => {
            reject(new Error('Request timeout'))
          }, API_TIMEOUT)
        })

        // Race between API call and timeout
        const response = await Promise.race([
          api.post('/ai/chat/', {
            message: messageToSend
          }, {
            signal,
            timeout: API_TIMEOUT
          }),
          timeoutPromise
        ])

        // Response format: { "reply": "AI response text" } or { "answer": "..." } for backward compatibility
        const reply = response.data?.reply || response.data?.answer || response.data?.message || FALLBACK_MESSAGE
        
        const assistantMessage = {
          role: 'assistant',
          content: reply,
          timestamp: new Date().toISOString()
        }

        setMessages(prev => [...prev, assistantMessage])
        success = true
        break // Exit retry loop on success

      } catch (error) {
        lastError = error
        
        // Don't retry on abort (user cancelled or component unmounted)
        if (error.name === 'AbortError' || signal.aborted) {
          console.log('[AI Chat] Request aborted')
          return
        }

        // Don't retry on 400 (bad request)
        if (error.response?.status === 400) {
          console.error('[AI Chat] Bad request:', error.response.data)
          const errorReply = error.response?.data?.reply || error.response?.data?.answer || FALLBACK_MESSAGE
          const errorMessage = {
            role: 'assistant',
            content: errorReply,
            timestamp: new Date().toISOString()
          }
          setMessages(prev => [...prev, errorMessage])
          break
        }

        // Log error
        console.error(`[AI Chat] Error (attempt ${attempt + 1}/${MAX_RETRIES + 1}):`, error)

        // If last attempt, show error
        if (attempt === MAX_RETRIES) {
          // Handle error response - backend may return reply/answer even on error
          const errorReply = error.response?.data?.reply || error.response?.data?.answer
          const errorDetail = error.response?.data?.error
          
          const errorMessage = {
            role: 'assistant',
            content: errorReply || (errorDetail 
              ? `Lỗi: ${errorDetail}` 
              : FALLBACK_MESSAGE),
            timestamp: new Date().toISOString()
          }
          setMessages(prev => [...prev, errorMessage])
          
          if (!errorReply) {
            message.error('Không thể kết nối đến dịch vụ AI')
          }
        }
        // Otherwise, continue to retry
      }
    }

    setLoading(false)
    abortControllerRef.current = null
  }

  const handleKeyPress = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleClear = () => {
    setMessages([
      {
        role: 'assistant',
        content: 'Xin chào! Tôi là trợ lý AI của hệ thống Maintenance-ops. Tôi có thể giúp bạn tra cứu thông tin về công trình, thiết bị, bảo trì, sự cố và các dữ liệu khác trong hệ thống. Bạn cần hỗ trợ gì?',
        timestamp: new Date().toISOString()
      }
    ])
  }

  if (!isOpen) {
    return (
      <div 
        className="ai-chat-button"
        style={{
          position: 'fixed',
          bottom: 24,
          right: 24,
          zIndex: 9999,
        }}
      >
        <Button
          type="primary"
          shape="circle"
          size="large"
          icon={<MessageOutlined />}
          onClick={() => setIsOpen(true)}
          style={{
            width: 56,
            height: 56,
            background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
            border: 'none',
            boxShadow: '0 4px 12px rgba(102, 126, 234, 0.4)',
          }}
        />
      </div>
    )
  }

  return (
    <div 
      className="ai-chat-widget"
      style={{
        position: 'fixed',
        bottom: 24,
        right: 24,
        zIndex: 9999,
      }}
    >
      <Card
        className="ai-chat-card"
        title={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Avatar 
                icon={<RobotOutlined />} 
                style={{ background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)' }}
              />
              <span style={{ fontWeight: 600 }}>Trợ lý AI</span>
            </div>
            <Button
              type="text"
              icon={<CloseOutlined />}
              onClick={() => setIsOpen(false)}
              size="small"
            />
          </div>
        }
        style={{
          width: 400,
          height: 600,
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
        }}
        bodyStyle={{
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          height: '100%',
        }}
      >
        <div className="ai-chat-messages">
          {messages.map((msg, index) => (
            <div
              key={index}
              className={`ai-chat-message ${msg.role === 'user' ? 'user-message' : 'assistant-message'}`}
            >
              <div className="ai-chat-message-content">
                {msg.content}
              </div>
              <div className="ai-chat-message-time">
                {new Date(msg.timestamp).toLocaleTimeString('vi-VN', { 
                  hour: '2-digit', 
                  minute: '2-digit' 
                })}
              </div>
            </div>
          ))}
          {loading && (
            <div className="ai-chat-message assistant-message">
              <div className="ai-chat-message-content">
                <Spin size="small" /> Đang xử lý...
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
        
        <div className="ai-chat-input-container">
          <Input.TextArea
            ref={inputRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder="Nhập câu hỏi của bạn..."
            autoSize={{ minRows: 1, maxRows: 4 }}
            disabled={loading}
            style={{
              borderRadius: '8px 0 0 8px',
            }}
          />
          <Button
            type="primary"
            icon={<SendOutlined />}
            onClick={handleSend}
            loading={loading}
            disabled={!inputValue.trim()}
            style={{
              borderRadius: '0 8px 8px 0',
              background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
              border: 'none',
              height: 'auto',
            }}
          />
        </div>
        
        <div style={{ padding: '8px 16px', borderTop: '1px solid #f0f0f0' }}>
          <Button
            type="link"
            size="small"
            onClick={handleClear}
            style={{ padding: 0, fontSize: 12 }}
          >
            Xóa lịch sử
          </Button>
        </div>
      </Card>
    </div>
  )
}

export default AIChat
