import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Drawer, Input, Popconfirm, Spin, Tooltip, Typography } from 'antd'
import { ArrowRightOutlined, PlusOutlined, SafetyCertificateOutlined, SendOutlined, StopOutlined, UserOutlined } from '@ant-design/icons'
import AnswerText from './AnswerText'
import AssistantIcon from './AssistantIcon'
import ResultTable from './ResultTable'
import useAssistant from './useAssistant'
import { modelLabel } from './assistantModel'
import './dataAssistant.css'

const { Text } = Typography

function BotAvatar() {
  return (
    <span className="assistant-avatar assistant-avatar-bot" aria-hidden="true">
      <AssistantIcon />
    </span>
  )
}

function Message({ message, question, onNavigate }) {
  if (message.role === 'user') {
    return (
      <div className="assistant-row assistant-row-user">
        <div className="assistant-msg assistant-msg-user">{message.text}</div>
        <span className="assistant-avatar assistant-avatar-user" aria-hidden="true"><UserOutlined /></span>
      </div>
    )
  }
  return (
    <div className="assistant-row assistant-row-bot">
      <BotAvatar />
      <div className="assistant-msg assistant-msg-bot">
        {message.error ? (
          <Alert type={message.status === 'limited' ? 'warning' : 'error'} showIcon message={message.error} />
        ) : (
          <AnswerText text={message.text} />
        )}
        {(message.tables || []).map((table) => (
          <ResultTable key={table.result_id} table={table} question={question} onNavigate={onNavigate} />
        ))}
        {message.model && <span className="assistant-msg-meta">{modelLabel(message.model)}</span>}
      </div>
    </div>
  )
}

/**
 * Trợ lý tra cứu — drawer bên phải mở từ nút trên header. Chỉ xem / thống kê dữ liệu
 * (máy chủ chặn mọi thao tác ghi), trả lời theo quyền xem của người đang đăng nhập.
 */
export default function AssistantDrawer({ open, onClose, isMobile, draftSeed }) {
  const { status, messages, pending, loading, loadError, load, ask, cancel, reset } = useAssistant({ enabled: true })
  const [draft, setDraft] = useState('')
  const listRef = useRef(null)

  // Ô tìm Ctrl+K → "Hỏi Trợ lý": chỉ điền sẵn câu hỏi, người dùng tự bấm gửi (không tốn lượt ngoài ý muốn)
  useEffect(() => {
    if (draftSeed?.text) setDraft(draftSeed.text)
  }, [draftSeed])

  useEffect(() => {
    if (open) load()
  }, [open, load])

  useEffect(() => {
    const node = listRef.current
    if (node) node.scrollTop = node.scrollHeight
  }, [messages, pending, open])

  const send = async (text) => {
    const value = (text ?? draft).trim()
    if (!value) return
    setDraft('')
    const ok = await ask(value)
    if (!ok && text == null) setDraft(value)
  }

  const onKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send()
    }
  }

  const notReady = status && (!status.enabled || !status.ready)
  const outOfQuestions = status && status.questions_left <= 0
  const closeOnMobile = isMobile ? onClose : undefined
  const questionFor = (index) => {
    for (let i = index - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'user') return messages[i].text
    }
    return ''
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={isMobile ? '100%' : 680}
      placement="right"
      rootClassName="assistant-drawer"
      title={(
        <div className="assistant-title">
          <span className="assistant-title-icon"><AssistantIcon /></span>
          <div className="assistant-title-text">
            <span className="assistant-title-name">Trợ lý tra cứu</span>
            <span className="assistant-title-sub">
              <SafetyCertificateOutlined /> Chỉ xem &amp; thống kê{status?.model ? ` · ${modelLabel(status.model)}` : ''}
            </span>
          </div>
        </div>
      )}
      extra={(
        <Popconfirm
          title="Bắt đầu cuộc trò chuyện mới?"
          description="Trợ lý sẽ không nhớ các câu hỏi trước."
          okText="Bắt đầu"
          cancelText="Hủy"
          onConfirm={reset}
          disabled={!messages.length || Boolean(pending)}
        >
          <Tooltip title="Cuộc trò chuyện mới">
            <Button
              className="assistant-new-btn"
              icon={<PlusOutlined />}
              disabled={!messages.length || Boolean(pending)}
              aria-label="Cuộc trò chuyện mới"
            >
              {isMobile ? null : 'Mới'}
            </Button>
          </Tooltip>
        </Popconfirm>
      )}
      styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
    >
      <div className="assistant-list" ref={listRef}>
        {loading && <div className="assistant-loading"><Spin /></div>}
        {loadError && <Alert type="error" showIcon message={loadError} />}
        {notReady && (
          <Alert
            type="warning"
            showIcon
            message={status.enabled ? 'Chưa cấu hình Gemini API key' : 'Trợ lý tra cứu đang tắt'}
            description="Quản trị viên bật và cấu hình ở Hệ thống → Cài đặt."
          />
        )}
        {!loading && !messages.length && !notReady && (
          <div className="assistant-empty">
            <div className="assistant-intro">
              <span className="assistant-intro-icon"><AssistantIcon /></span>
              <div>
                <div className="assistant-intro-title">Xin chào! Bạn muốn tra cứu gì?</div>
                <div className="assistant-intro-text">
                  Hỏi bằng tiếng Việt về lịch công tác, bảo trì, sự cố, sửa chữa, dự án, hạng mục nhỏ.
                  Trợ lý <b>chỉ xem và thống kê</b> — không thêm / sửa / xóa dữ liệu — và chỉ trả lời phần dữ liệu bạn có quyền xem.
                </div>
              </div>
            </div>
            {(status?.suggestions || []).length > 0 && (
              <>
                <div className="assistant-section-label">Gợi ý câu hỏi</div>
                <div className="assistant-suggestions">
                  {status.suggestions.map((question) => (
                    <button
                      key={question}
                      type="button"
                      className="assistant-suggestion"
                      onClick={() => send(question)}
                      disabled={Boolean(pending) || outOfQuestions}
                    >
                      <span>{question}</span>
                      <ArrowRightOutlined />
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        {messages.map((message, index) => (
          <Message key={index} message={message} question={questionFor(index)} onNavigate={closeOnMobile} />
        ))}
        {pending && (
          <div className="assistant-row assistant-row-bot">
            <BotAvatar />
            <div className="assistant-msg assistant-msg-bot assistant-pending">
              <Spin size="small" />
              <span className="assistant-pending-step">{pending.step}</span>
              {pending.jobId && (
                <Button size="small" icon={<StopOutlined />} onClick={cancel}>Dừng</Button>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="assistant-composer">
        <div className="assistant-composer-box">
          <Input.TextArea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Nhập câu hỏi, vd. Hôm nay có bao nhiêu công việc cần thực hiện?"
            autoSize={{ minRows: 1, maxRows: 5 }}
            maxLength={status?.max_chars || 1000}
            disabled={notReady || outOfQuestions}
            variant="borderless"
            aria-label="Câu hỏi cho trợ lý"
          />
          <Button
            type="primary"
            shape="circle"
            size="large"
            icon={<SendOutlined />}
            onClick={() => send()}
            loading={Boolean(pending)}
            disabled={!draft.trim() || notReady || outOfQuestions}
            aria-label="Gửi câu hỏi"
          />
        </div>
        {status && (
          <Text className="assistant-composer-hint">
            {outOfQuestions
              ? `Đã hết ${status.daily_limit} câu hỏi hôm nay.`
              : `Còn ${status.questions_left}/${status.daily_limit} câu hôm nay · Enter để gửi · Shift+Enter xuống dòng`}
          </Text>
        )}
      </div>
    </Drawer>
  )
}
