import { Popover } from 'antd'
import { QuestionCircleOutlined } from '@ant-design/icons'

/**
 * Dấu «?» cạnh tiêu đề — bấm (điện thoại) / rê chuột (máy tính) để xem phần mô tả.
 * Dùng khi muốn ẩn dòng giải thích cho gọn (người dùng chốt 2026-12-04: mô tả ẩn sau «?»).
 * Bấm vào dấu không kích hoạt thẻ / dòng chứa nó (dừng lan sự kiện).
 */
export default function HintIcon({ text, title, className = '' }) {
  if (!text) return null
  const stop = (e) => e.stopPropagation()
  return (
    <Popover
      content={<div className="ui-hint-pop">{text}</div>}
      title={title}
      trigger={['click', 'hover']}
      placement="bottom"
    >
      <span
        className={`ui-hint-icon ${className}`.trim()}
        role="button"
        tabIndex={0}
        aria-label="Xem mô tả"
        onClick={stop}
        onKeyDown={stop}
      >
        <QuestionCircleOutlined />
      </span>
    </Popover>
  )
}
