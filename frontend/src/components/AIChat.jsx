import { useState, useRef, useEffect } from 'react'
import { Button, Input, Card, Avatar, Spin, message } from 'antd'
import { RobotOutlined, SendOutlined, CloseOutlined, MessageOutlined } from '@ant-design/icons'
import api from '../utils/api'
import './AIChat.css'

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

  // Debug: Log component mount
  useEffect(() => {
    console.log('✅ AIChat component mounted and ready')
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
    setInputValue('')
    setLoading(true)

    try {
      const response = await api.post('/ai/chat/', {
        message: userMessage.content
      })

      const assistantMessage = {
        role: 'assistant',
        content: response.data.answer || 'Xin lỗi, tôi không thể trả lời câu hỏi này.',
        timestamp: new Date().toISOString()
      }

      setMessages(prev => [...prev, assistantMessage])
    } catch (error) {
      console.error('AI Chat error:', error)
      const errorMessage = {
        role: 'assistant',
        content: error?.response?.data?.error 
          ? `Lỗi: ${error.response.data.error}` 
          : 'Xin lỗi, đã xảy ra lỗi khi kết nối đến dịch vụ AI. Vui lòng thử lại sau.',
        timestamp: new Date().toISOString()
      }
      setMessages(prev => [...prev, errorMessage])
      message.error('Không thể kết nối đến dịch vụ AI')
    } finally {
      setLoading(false)
    }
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
